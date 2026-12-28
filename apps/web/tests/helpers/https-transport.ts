import { EventEmitter } from "node:events";
import https from "node:https";
import { Readable } from "node:stream";
import { vi } from "vitest";

interface SimulatedResponse {
  status: number;
  body: string;
}

type ResponseListener = (response: Readable & { statusCode: number }) => void;

/**
 * Substitui o transporte HTTPS: cada pedido recebe a resposta seguinte da fila devolvida.
 * Um corpo em texto responde com estado 200; `{ status, body }` permite simular outro estado.
 * Um pedido sem resposta na fila falha, por isso nenhum sai para a rede.
 */
export function mockHttpsTransport() {
  const bodies: Array<string | SimulatedResponse> = [];
  function fakeRequest(_url: URL, _options: unknown, onResponse: ResponseListener) {
    function respond() {
      const queued = bodies.shift();
      if (queued === undefined) {
        request.emit("error", new Error("Pedido sem resposta simulada."));
        return;
      }
      const { status, body } = typeof queued === "string" ? { status: 200, body: queued } : queued;
      onResponse(Object.assign(Readable.from([body]), { statusCode: status }));
    }
    const request = Object.assign(new EventEmitter(), {
      write: () => true,
      destroy: () => {},
      end: () => setImmediate(respond),
    });
    return request;
  }
  const request = vi.spyOn(https, "request").mockImplementation(fakeRequest as unknown as typeof https.request);

  return { bodies, request };
}
