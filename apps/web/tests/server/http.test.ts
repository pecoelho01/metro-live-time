import http from "node:http";
import { afterEach, describe, expect, it } from "vitest";
import { fetchJson, requestJsonRecord, requestText } from "@/server/http";

let testServer: http.Server | null = null;

describe("pedidos HTTP externos", () => {
  afterEach(async () => {
    if (testServer) {
      await new Promise<void>((resolve, reject) => {
        testServer?.close((error) => error ? reject(error) : resolve());
      });
      testServer = null;
    }
  });

  it("impõe um timeout absoluto mesmo quando continuam a chegar dados", async () => {
    testServer = http.createServer((_request, response) => {
      response.writeHead(200, { "content-type": "text/plain" });
      const interval = setInterval(() => response.write("fragmento"), 10);
      response.on("close", () => clearInterval(interval));
    });
    await new Promise<void>((resolve) => {
      testServer?.listen(0, "127.0.0.1", resolve);
    });
    const address = testServer.address();
    if (!address || typeof address === "string") {
      throw new Error("O servidor de teste não abriu uma porta TCP.");
    }

    await expect(requestText(
      `http://127.0.0.1:${address.port}`,
      { timeout: 50 },
    )).rejects.toMatchObject({ status: 504 });
  });

  it.each([["HTML", "<html>Manutenção</html>"], ["um corpo vazio", ""]])(
    "recusa uma resposta 200 com %s sem incluir o texto recebido",
    async (_description, body) => {
      const url = await serve(200, body);

      const error = await fetchJson(url).catch((thrownError: unknown) => thrownError);

      const message = "A fonte externa devolveu uma resposta inválida.";
      // A igualdade exata prova que nem a mensagem nem o payload levam texto da resposta, mesmo vazia.
      expect(error).toBeInstanceOf(Error);
      expect(error).toHaveProperty("message", message);
      expect(error).toHaveProperty("status", 502);
      expect(error).toHaveProperty("payload", { error: "invalid_upstream_response", message });
    },
  );

  it("devolve o JSON de uma resposta válida", async () => {
    await expect(fetchJson(await serve(200, '{"resposta":[]}'))).resolves.toEqual({ resposta: [] });
  });

  it.each([["HTML", "<html>Erro</html>"], ["corpo vazio", ""]])(
    "transforma um erro HTTP com %s em 502 e guarda o estado do fornecedor",
    async (_description, body) => {
      await expect(fetchJson(await serve(503, body)))
        .rejects.toMatchObject({ status: 502, upstreamStatus: 503 });
    },
  );

  it("não usa o corpo JSON de um erro HTTP do fornecedor", async () => {
    const body = '{"description":"segredo","message":"segredo","error":"segredo"}';

    const error = await fetchJson(await serve(401, body)).catch((thrownError: unknown) => thrownError);

    expect(error).toHaveProperty("message", "A fonte externa respondeu com um erro.");
    expect(error).toHaveProperty("status", 502);
    expect(error).toHaveProperty("payload", undefined);
    expect(error).toHaveProperty("upstreamStatus", 401);
  });

  it("impõe o limite em bodies chunked sem Content-Length", async () => {
    const request = chunkedRequest(["{\"message\":\"", "olá\"}"]);

    await expect(requestJsonRecord(request, { maximumBytes: Buffer.byteLength('{"message":"olá"}') }))
      .resolves.toEqual({ message: "olá" });
  });

  it("impõe o limite quando Content-Length é inferior ao body real", async () => {
    const body = '{"message":"olá"}';
    const request = chunkedRequest([body], { "content-length": "1" });

    await expect(requestJsonRecord(request, { maximumBytes: Buffer.byteLength(body) - 1 }))
      .rejects.toMatchObject({ status: 413, payload: { error: "request_too_large" } });
  });

  it("rejeita quando um chunk posterior excede o limite e cancela o reader", async () => {
    let cancelled = false;
    const requestInit: RequestInit = {
      method: "POST",
      body: new ReadableStream<Uint8Array>({
        start(controller) {
          controller.enqueue(new TextEncoder().encode('{"value":"a"}'));
          controller.enqueue(new TextEncoder().encode("x"));
        },
        cancel() {
          cancelled = true;
        },
      }),
    };
    Object.assign(requestInit, { duplex: "half" });
    const request = new Request("http://localhost", requestInit);

    await expect(requestJsonRecord(request, { maximumBytes: 13 }))
      .rejects.toMatchObject({ status: 413, payload: { error: "request_too_large" } });
    expect(cancelled).toBe(true);
  });

  it("aceita o limite exacto contando bytes UTF-8", async () => {
    const body = '{"value":"€"}';

    await expect(requestJsonRecord(chunkedRequest([body]), {
      maximumBytes: Buffer.byteLength(body),
    })).resolves.toEqual({ value: "€" });
  });
});

async function serve(status: number, body: string): Promise<string> {
  testServer = http.createServer((_request, response) => {
    response.writeHead(status);
    response.end(body);
  });
  await new Promise<void>((resolve) => {
    testServer?.listen(0, "127.0.0.1", resolve);
  });
  const address = testServer.address();
  if (!address || typeof address === "string") {
    throw new Error("O servidor de teste não abriu uma porta TCP.");
  }

  return `http://127.0.0.1:${address.port}`;
}

function chunkedRequest(chunks: string[], headers?: HeadersInit): Request {
  const encoder = new TextEncoder();
  const requestInit: RequestInit = {
    method: "POST",
    headers,
    body: new ReadableStream<Uint8Array>({
      start(controller) {
        for (const chunk of chunks) controller.enqueue(encoder.encode(chunk));
        controller.close();
      },
    }),
  };
  Object.assign(requestInit, { duplex: "half" });
  return new Request("http://localhost", requestInit);
}
