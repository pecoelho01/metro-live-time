import { beforeEach, describe, expect, it, vi } from "vitest";
import { GET } from "@/app/api/station-exits/route";
import {
  fetchCatalogStationPage,
  fetchSubwayEntrances,
} from "@/server/features/station-exits/station-exits.gateway";
import { createHttpError } from "@/server/http";

vi.mock("@/server/features/station-exits/station-exits.gateway", () => ({
  fetchCatalogStationPage: vi.fn(),
  fetchSubwayEntrances: vi.fn(),
}));

const fetchCatalogStationPageMock = vi.mocked(fetchCatalogStationPage);
const fetchSubwayEntrancesMock = vi.mocked(fetchSubwayEntrances);

const catalogHtml = `
  <ul class="exit-list">
    <li class="exit lift"><a href="https://maps.example/?query=38.7001,-9.1002">Saída Norte</a></li>
  </ul>
`;
const openStreetMapResponse = {
  elements: [
    { id: 7, lat: 38.7, lon: -9.1, tags: { name: "Alameda", ref: "A" } },
    { id: 8, lat: 38.8, lon: -9.2, tags: { name: "Outra estação" } },
  ],
};

// As coordenadas são diferentes em cada teste porque a cache das saídas é partilhada.
function exitsRequest(parameters: Record<string, string>) {
  const url = new URL("https://metrolivetime.pt/api/station-exits");
  Object.entries(parameters).forEach(([name, value]) => url.searchParams.set(name, value));
  return new Request(url);
}

describe("Route Handler de saídas das estações", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    fetchSubwayEntrancesMock.mockResolvedValue(openStreetMapResponse);
  });

  it.each([
    ["sem parâmetros", {}],
    ["com código inválido", { name: "Alameda", code: "alameda", lat: "38.1", lon: "-9.1" }],
    ["com coordenadas inválidas", { name: "Alameda", code: "am", lat: "abc", lon: "-9.1" }],
  ])("rejeita pedidos %s", async (_label, parameters) => {
    const response = await GET(exitsRequest(parameters));

    expect(response.status).toBe(400);
    await expect(response.json()).resolves.toEqual({
      error: "invalid_request",
      message: "Estação ou coordenadas inválidas.",
    });
    expect(fetchCatalogStationPageMock).not.toHaveBeenCalled();
  });

  it("devolve as saídas do catálogo com cache público longo", async () => {
    fetchCatalogStationPageMock.mockResolvedValue({ status: 200, ok: true, text: catalogHtml });

    const response = await GET(exitsRequest(
      { name: "Alameda", code: "am", lat: "38.1111", lon: "-9.1111" },
    ));

    expect(response.status).toBe(200);
    expect(response.headers.get("Cache-Control")).toBe(
      "public, max-age=3600, s-maxage=86400, stale-while-revalidate=604800",
    );
    await expect(response.json()).resolves.toEqual([expect.objectContaining({
      label: "Saída Norte",
      latitude: 38.7001,
      longitude: -9.1002,
      elevator: true,
      source: "station-signage",
    })]);
    expect(fetchSubwayEntrancesMock).not.toHaveBeenCalled();
  });

  it.each([
    ["o catálogo está vazio", "38.2001", () => fetchCatalogStationPageMock.mockResolvedValue(
      { status: 200, ok: true, text: "<html></html>" },
    )],
    ["o catálogo responde com erro HTTP", "38.2002", () => fetchCatalogStationPageMock.mockResolvedValue(
      { status: 500, ok: false, text: "" },
    )],
    ["o pedido ao catálogo falha", "38.2003", () => fetchCatalogStationPageMock.mockRejectedValue(
      new Error("rede indisponível"),
    )],
  ])("usa o OpenStreetMap quando %s", async (_label, latitude, prepareCatalog) => {
    prepareCatalog();

    const response = await GET(exitsRequest(
      { name: "Alameda", code: "al", lat: latitude, lon: "-9.2222" },
    ));

    expect(response.status).toBe(200);
    expect(response.headers.get("Cache-Control")).toBe("no-store");
    await expect(response.json()).resolves.toEqual([expect.objectContaining({
      id: 7,
      ref: "A",
      source: "openstreetmap",
    })]);
    expect(fetchSubwayEntrancesMock).toHaveBeenCalledWith(Number(latitude), -9.2222);
  });

  it("reutiliza as saídas em cache para a mesma estação e coordenadas", async () => {
    fetchCatalogStationPageMock.mockResolvedValue({ status: 200, ok: true, text: catalogHtml });
    const parameters = { name: "Alameda", code: "am", lat: "38.3333", lon: "-9.3333" };

    const firstResponse = await GET(exitsRequest(parameters));
    const secondResponse = await GET(exitsRequest(parameters));

    expect(fetchCatalogStationPageMock).toHaveBeenCalledTimes(1);
    await expect(secondResponse.json()).resolves.toEqual(await firstResponse.json());
  });

  it("não guarda em cache uma lista vazia e volta a consultar as fontes", async () => {
    fetchCatalogStationPageMock.mockRejectedValueOnce(new Error("rede indisponível"));
    fetchCatalogStationPageMock.mockResolvedValueOnce({ status: 200, ok: true, text: catalogHtml });
    fetchSubwayEntrancesMock.mockResolvedValue({ elements: [] });
    const parameters = { name: "Alameda", code: "am", lat: "38.5555", lon: "-9.5555" };

    const emptyResponse = await GET(exitsRequest(parameters));
    const recoveredResponse = await GET(exitsRequest(parameters));

    expect(emptyResponse.status).toBe(200);
    expect(emptyResponse.headers.get("Cache-Control")).toBe("no-store");
    await expect(emptyResponse.json()).resolves.toEqual([]);
    expect(fetchCatalogStationPageMock).toHaveBeenCalledTimes(2);
    await expect(recoveredResponse.json()).resolves.toEqual([
      expect.objectContaining({ label: "Saída Norte", source: "station-signage" }),
    ]);
  });

  it("propaga o erro do OpenStreetMap sem cache quando o catálogo não tem saídas", async () => {
    fetchCatalogStationPageMock.mockResolvedValue({ status: 200, ok: true, text: "<html></html>" });
    fetchSubwayEntrancesMock.mockRejectedValue(createHttpError("OpenStreetMap indisponível.", 502));

    const response = await GET(exitsRequest(
      { name: "Alameda", code: "am", lat: "38.4444", lon: "-9.4444" },
    ));

    expect(response.status).toBe(502);
    expect(response.headers.get("Cache-Control")).toBe("no-store");
  });

  it.each([
    ["null", "38.6001", null],
    ["uma lista", "38.6002", []],
    ["um objeto sem elements", "38.6003", {}],
    ["elements que não é uma lista", "38.6004", { elements: {} }],
  ])("responde 502 sem guardar em cache quando o OpenStreetMap devolve %s", async (_label, lat, payload) => {
    fetchCatalogStationPageMock.mockRejectedValue(new Error("rede indisponível"));
    fetchSubwayEntrancesMock.mockResolvedValueOnce(payload);
    const parameters = { name: "Alameda", code: "am", lat, lon: "-9.6" };

    const invalidResponse = await GET(exitsRequest(parameters));
    const recoveredResponse = await GET(exitsRequest(parameters));

    expect(invalidResponse.status).toBe(502);
    expect(invalidResponse.headers.get("Cache-Control")).toBe("no-store");
    await expect(invalidResponse.json()).resolves.toEqual({
      error: "invalid_upstream_response",
      message: "O OpenStreetMap devolveu uma resposta inválida.",
    });
    expect(recoveredResponse.status).toBe(200);
    await expect(recoveredResponse.json()).resolves.toEqual([expect.objectContaining({ id: 7 })]);
  });
});
