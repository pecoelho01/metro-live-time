import { EventEmitter } from "node:events";
import https from "node:https";
import { Readable } from "node:stream";
import { vi } from "vitest";

type ResponseListener = (response: Readable & { statusCode: number }) => void;

/**
 * Substitui o transporte HTTPS: cada pedido recebe, com estado 200, o corpo seguinte da fila devolvida.
 * Um pedido sem corpo na fila falha, por isso nenhum sai para a rede.
 */
export function mockHttpsTransport() {
  const bodies: string[] = [];
  function fakeRequest(_url: URL, _options: unknown, onResponse: ResponseListener) {
    function respond() {
      const body = bodies.shift();
      if (body === undefined) {
        request.emit("error", new Error("Pedido sem resposta simulada."));
        return;
      }
      onResponse(Object.assign(Readable.from([body]), { statusCode: 200 }));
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
