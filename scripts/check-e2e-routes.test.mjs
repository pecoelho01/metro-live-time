import assert from "node:assert/strict";
import test from "node:test";
import {
  findUncoveredRoutes,
  routeFromPageFile,
  routePattern,
  visitedPathsInSource,
} from "./check-e2e-routes.mjs";

test("ignora os grupos de rotas e o nome do ficheiro", () => {
  assert.equal(routeFromPageFile("(metro)/[network]/linhas/page.tsx"), "/[network]/linhas");
  assert.equal(routeFromPageFile("(homepage)/page.tsx"), "/");
  assert.equal(routeFromPageFile("termos/page.tsx"), "/termos");
});

test("os segmentos dinâmicos aceitam qualquer valor, mas só um segmento", () => {
  const stationRoute = routePattern("/[network]/estacoes/[stationName]");

  assert.equal(stationRoute.test("/lisboa/estacoes/marques-de-pombal"), true);
  assert.equal(stationRoute.test("/lisboa/estacoes"), false);
  assert.equal(stationRoute.test("/lisboa/estacoes/a/b"), false);
});

test("lê os caminhos entre aspas e descarta a query string", () => {
  const source = 'await page.goto("/lisboa/mapa?comboio=1");\nconst PATH = \'/termos\';\nfill("marq");';

  assert.deepEqual(visitedPathsInSource(source), ["/lisboa/mapa", "/termos"]);
});

test("aponta as rotas que nenhum teste visita, exceto as justificadas", () => {
  const routes = ["/", "/[network]/linhas", "/[network]/viagem", "/admin/status"];
  const visitedPaths = ["/", "/porto/linhas"];

  assert.deepEqual(
    findUncoveredRoutes(routes, visitedPaths, { "/admin/status": "motivo" }),
    ["/[network]/viagem"],
  );
});
