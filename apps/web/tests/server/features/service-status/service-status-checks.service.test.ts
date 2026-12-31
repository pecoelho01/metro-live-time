import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { maxDuration } from "@/app/api/service-status/check/route";
import { checkServices, measureServices } from "@/server/features/service-status/service-status-checks.service";
import { mockHttpsTransport } from "../../../helpers/https-transport";

const LINE_STATUS = JSON.stringify({ resposta: { azul: "Ok", amarela: "Ok", verde: "Ok", vermelha: "Ok" } });
const ELEVATORS = '<div class="accordionElev__title"><div>Areeiro</div></div>'
  + "<table><tbody><tr><td></td><td>1</td><td>Cais</td><td>Operacional</td></tr></tbody></table>";
const WAITING = JSON.stringify({ resposta: [] });

let transport: ReturnType<typeof mockHttpsTransport>;

/** Os tempos esperam pelo token, por isso o seu pedido é sempre o último a ser enviado. */
function queueResponses(lineStatus: Parameters<typeof transport.bodies.push>[0], elevators: string, waiting?: string) {
  transport.bodies.push(lineStatus, elevators, ...(waiting ? [waiting] : []));
}

function statusByService(measurements: Awaited<ReturnType<typeof measureServices>>) {
  return Object.fromEntries(measurements.map(({ serviceId, status }) => [serviceId, status]));
}

function requestedUrls() {
  return transport.request.mock.calls.map(([url]) => String(url));
}

/** Guarda o corpo escrito em cada pedido simulado, para o poder verificar. */
function spyOnRequestBodies() {
  const simulate = transport.request.getMockImplementation();
  const writtenBodies: string[] = [];
  transport.request.mockImplementation((...args) => {
    const request = simulate!(...args);
    vi.spyOn(request, "write").mockImplementation((body) => writtenBodies.push(String(body)) > 0);
    return request;
  });
  return writtenBodies;
}

/** O pedido dos tempos fica sem resposta até ser abortado pelo tempo limite. */
function hangWaitingRequest() {
  const simulate = transport.request.getMockImplementation();
  transport.request.mockImplementation((...args) => {
    const request = simulate!(...args);
    if (String(args[0]).includes("tempoEspera")) {
      request.end = () => request;
      request.destroy = (error) => {
        request.emit("error", error);
        return request;
      };
    }
    return request;
  });
}

describe("medições das fontes de dados", () => {
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ["Date"] });
    // Com o metro fechado, uma lista de tempos vazia é uma resposta correta.
    vi.setSystemTime(new Date("2026-01-15T03:00:00Z"));
    vi.stubEnv("METRO_API_TOKEN", "token-de-teste");
    transport = mockHttpsTransport();
  });

  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllEnvs();
    vi.useRealTimers();
  });

  it("faz pedidos novos em cada medição", async () => {
    queueResponses(LINE_STATUS, ELEVATORS, WAITING);
    await measureServices();
    queueResponses(LINE_STATUS, ELEVATORS, WAITING);
    const measurements = await measureServices();

    expect(transport.request).toHaveBeenCalledTimes(6);
    expect(statusByService(measurements)).toEqual({
      "waiting-times": "operational",
      "line-status": "operational",
      elevators: "operational",
    });
    expect(measurements.every(({ latencyMs }) => Number.isInteger(latencyMs) && latencyMs >= 0)).toBe(true);
  });

  it("não consulta a fonte alternativa quando o estado das linhas falha", async () => {
    queueResponses({ status: 500, body: "" }, ELEVATORS, WAITING);

    const measurements = await measureServices();

    expect(statusByService(measurements)).toEqual({
      "waiting-times": "operational",
      "line-status": "outage",
      elevators: "operational",
    });
    expect(requestedUrls().filter((url) => url.includes("estadoLinha"))).toEqual([]);
    expect(transport.request).toHaveBeenCalledTimes(3);
  });

  it("omite só os tempos de espera sem credenciais", async () => {
    vi.stubEnv("METRO_API_TOKEN", "");
    vi.stubEnv("METRO_CONSUMER_KEY", "");
    const consoleError = vi.spyOn(console, "error").mockImplementation(() => {});
    queueResponses(LINE_STATUS, ELEVATORS);

    const measurements = await measureServices();

    expect(measurements.map(({ serviceId }) => serviceId)).toEqual(["line-status", "elevators"]);
    expect(consoleError).toHaveBeenCalledOnce();
  });

  it("omite os tempos de espera quando as credenciais são recusadas", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    transport.bodies.push(LINE_STATUS, ELEVATORS, { status: 401, body: "" });

    const measurements = await measureServices();

    expect(measurements.map(({ serviceId }) => serviceId)).toEqual(["line-status", "elevators"]);
  });

  it("regista um HTTP 504 dos elevadores como erro HTTP", async () => {
    transport.bodies.push(LINE_STATUS, { status: 504, body: "" }, WAITING);

    const measurements = await measureServices();

    expect(measurements).toContainEqual(expect.objectContaining(
      { serviceId: "elevators", status: "outage", errorType: "http_error" },
    ));
  });

  it("trata um 401 e um 403 das fontes sem credenciais como falhas", async () => {
    transport.bodies.push({ status: 401, body: "" }, { status: 403, body: "" }, WAITING);

    const measurements = await measureServices();

    expect(measurements).toEqual([
      expect.objectContaining({ serviceId: "waiting-times", status: "operational" }),
      expect.objectContaining({ serviceId: "line-status", status: "outage", errorType: "http_error" }),
      expect.objectContaining({ serviceId: "elevators", status: "outage", errorType: "http_error" }),
    ]);
  });

  it("mede as outras fontes quando os tempos respondem 500", async () => {
    transport.bodies.push(LINE_STATUS, ELEVATORS, { status: 500, body: "" });

    const measurements = await measureServices();

    expect(statusByService(measurements)).toEqual({
      "waiting-times": "outage",
      "line-status": "operational",
      elevators: "operational",
    });
  });

  it("desiste dos tempos ao fim de 10 segundos", async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-01-15T03:00:00Z"));
    transport.bodies.push(LINE_STATUS, ELEVATORS);
    hangWaitingRequest();
    const onMeasured = vi.fn();
    const pendingMeasurements = measureServices().then(onMeasured);

    await vi.advanceTimersByTimeAsync(9_999);
    expect(onMeasured).not.toHaveBeenCalled();

    await vi.advanceTimersByTimeAsync(1);
    await pendingMeasurements;
    expect(onMeasured.mock.calls[0][0]).toContainEqual(expect.objectContaining(
      { serviceId: "waiting-times", status: "outage", errorType: "timeout" },
    ));
  });

  it("grava as três medições numa só escrita e devolve a contagem da base de dados", async () => {
    vi.stubEnv("SUPABASE_URL", "https://projeto.supabase.co");
    vi.stubEnv("SUPABASE_SECRET_KEY", "chave");
    // A contagem difere do número de medições, como quando o intervalo já tem uma delas.
    transport.bodies.push(LINE_STATUS, ELEVATORS, WAITING, "2");
    const writtenBodies = spyOnRequestBodies();

    await expect(checkServices()).resolves.toBe(2);

    const writes = requestedUrls().filter((url) => url.includes("supabase"));
    expect(writes).toEqual(["https://projeto.supabase.co/rest/v1/rpc/record_service_status_checks"]);
    const { measurements } = JSON.parse(writtenBodies.at(-1) ?? "");
    expect(measurements.map((measurement: { service_id: string }) => measurement.service_id))
      .toEqual(["waiting-times", "line-status", "elevators"]);
  });

  it("dá à rota tempo para medir e gravar", () => {
    expect(maxDuration).toBe(30);
  });
});
