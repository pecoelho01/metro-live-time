import { readdirSync, readFileSync } from "node:fs";
import { join, relative, sep } from "node:path";
import { fileURLToPath } from "node:url";

const REPOSITORY_ROOT = fileURLToPath(new URL("..", import.meta.url));
const APP_DIRECTORY = join(REPOSITORY_ROOT, "apps/web/src/app");
const E2E_DIRECTORY = join(REPOSITORY_ROOT, "apps/web/tests/e2e");

/** Rotas sem testes e2e de propósito, sempre com o motivo. */
export const ROUTES_WITHOUT_E2E = {
  "/admin/status": "Exige sessão de administrador; o comportamento está coberto pelos testes de API e da dashboard.",
};

// Caminhos entre aspas, como em page.goto("/lisboa/linhas") ou const PATH = "/lisboa/mapa?comboio=1".
const QUOTED_PATH_PATTERN = /["'`](\/[^"'`\s]*)["'`]/g;

/** Converte `src/app/(metro)/[network]/linhas/page.tsx` em `/[network]/linhas`. */
export function routeFromPageFile(pageFile) {
  const segments = pageFile.split(sep).join("/").split("/").slice(0, -1);
  const routeSegments = segments.filter((segment) => !(segment.startsWith("(") && segment.endsWith(")")));
  return `/${routeSegments.join("/")}`;
}

/** Cada segmento dinâmico (`[network]`) aceita qualquer valor num caminho visitado pelos testes. */
export function routePattern(route) {
  const escapedRoute = route
    .split("/")
    .map((segment) => (segment.startsWith("[") ? "[^/]+" : segment.replace(/[.*+?^${}()|\\]/g, "\\$&")))
    .join("/");
  return new RegExp(`^${escapedRoute}/?$`);
}

export function visitedPathsInSource(sourceText) {
  return [...sourceText.matchAll(QUOTED_PATH_PATTERN)].map(([, quotedPath]) => quotedPath.split("?")[0]);
}

export function findUncoveredRoutes(routes, visitedPaths, routesWithoutE2e = ROUTES_WITHOUT_E2E) {
  return routes.filter((route) => {
    if (Object.hasOwn(routesWithoutE2e, route)) return false;

    const pattern = routePattern(route);
    return !visitedPaths.some((visitedPath) => pattern.test(visitedPath));
  });
}

function listFiles(directory, fileFilter) {
  return readdirSync(directory, { recursive: true, withFileTypes: true })
    .filter((entry) => entry.isFile() && fileFilter(entry.name))
    .map((entry) => join(entry.parentPath, entry.name));
}

function main() {
  const routes = listFiles(APP_DIRECTORY, (name) => name === "page.tsx")
    .map((pageFile) => routeFromPageFile(relative(APP_DIRECTORY, pageFile)))
    .sort();
  const visitedPaths = listFiles(E2E_DIRECTORY, (name) => name.endsWith(".ts"))
    .flatMap((specFile) => visitedPathsInSource(readFileSync(specFile, "utf8")));
  const uncoveredRoutes = findUncoveredRoutes(routes, visitedPaths);

  if (uncoveredRoutes.length > 0) {
    console.error("Rotas sem testes e2e (ver .agents/policies/e2e-tests.md):");
    uncoveredRoutes.forEach((route) => console.error(`- ${route}`));
    console.error("Acrescentar testes em apps/web/tests/e2e/ ou justificar a exceção em ROUTES_WITHOUT_E2E.");
    process.exitCode = 1;
    return;
  }

  console.log(`Todas as ${routes.length} rotas têm testes e2e.`);
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  main();
}
