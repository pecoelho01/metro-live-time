import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import test from "node:test";
import { fileURLToPath } from "node:url";

const WEB_DIR = fileURLToPath(new URL("../apps/web/", import.meta.url));
const PLAYWRIGHT_BIN = fileURLToPath(new URL("../apps/web/node_modules/.bin/playwright", import.meta.url));
const E2E_WORKFLOW = fileURLToPath(new URL("../.github/workflows/e2e.yml", import.meta.url));
// Argumentos de cada parte da matriz do job `e2e`, como em { part: "iPad", id: ipad, args: "--project=ipad" }.
const WORKFLOW_PART_ARGS_PATTERN = /\{ part: .*, args: "([^"]+)" \}/g;
const LIST_MAX_BUFFER = 64 * 1024 * 1024;

const FULL_INTERACTION_PROJECTS = ["desktop", "mobile"];
const COMPLEMENTARY_PROJECTS = ["desktop-safari", "mobile-android", "ipad"];
const INTERACTION_PROJECTS = [...FULL_INTERACTION_PROJECTS, ...COMPLEMENTARY_PROJECTS];
const VISUAL_PROJECTS = ["desktop", "mobile", "mobile-small", "ipad"];
// No relatório JSON, as tags vêm sem o "@".
const ALL_DEVICES_TAG = "todos-dispositivos";
const KNOWN_TAGS = ["captura", ALL_DEVICES_TAG];

/** Lista os testes que o playwright.config.ts seleciona com este E2E_SUITE (sem valor: variável removida). */
function listTests(suite, extraArgs = []) {
  const env = { ...process.env };
  delete env.E2E_SUITE;
  if (suite) env.E2E_SUITE = suite;

  const options = { cwd: WEB_DIR, env, encoding: "utf8", maxBuffer: LIST_MAX_BUFFER, stdio: "pipe" };
  const report = execFileSync(PLAYWRIGHT_BIN, ["test", "--list", "--reporter=json", ...extraArgs], options);
  return JSON.parse(report).suites.flatMap(testsInSuite);
}

function testsInSuite(suite) {
  const ownTests = (suite.specs ?? []).flatMap((spec) =>
    spec.tests.map(({ projectName }) => ({
      project: projectName,
      file: spec.file,
      line: spec.line,
      title: spec.title,
      tags: spec.tags,
    })),
  );
  return [...ownTests, ...(suite.suites ?? []).flatMap(testsInSuite)];
}

const isInteraction = ({ file }) => file.endsWith(".interaction.spec.ts");
const isLogic = ({ file }) => file.endsWith(".logic.spec.ts");
const isPerf = ({ file }) => file.endsWith(".perf.spec.ts");
const isVisual = ({ file }) => file.endsWith(".visual.spec.ts");
const testId = ({ file, line, title }) => `${file}:${line} ${title}`;
const projectTestId = (entry) => `${entry.project} ${testId(entry)}`;

function testIds(tests, project, matches) {
  return tests.filter((entry) => entry.project === project && matches(entry)).map(testId).sort();
}

const functionalTests = listTests("functional");
const allDevicesTests = listTests("functional-all-devices");
const perfTests = listTests("perf");
const allInteractionIds = testIds(allDevicesTests, "desktop", isInteraction);

test("no PR, desktop e mobile correm toda a interação", () => {
  assert.notEqual(allInteractionIds.length, 0);

  for (const project of FULL_INTERACTION_PROJECTS) {
    assert.deepEqual(testIds(functionalTests, project, isInteraction), allInteractionIds, project);
  }
});

test("no PR, os dispositivos complementares correm só a interação marcada", () => {
  const isMarked = (entry) => isInteraction(entry) && entry.tags.includes(ALL_DEVICES_TAG);
  const markedIds = testIds(allDevicesTests, "desktop", isMarked);
  assert.notEqual(markedIds.length, 0);

  for (const project of COMPLEMENTARY_PROJECTS) {
    assert.deepEqual(testIds(functionalTests, project, isInteraction), markedIds, project);
  }
});

test("no PR, a lógica e os testes visuais não são reduzidos", () => {
  const isNotInteraction = (entry) => !isInteraction(entry);
  const expectedIds = allDevicesTests.filter(isNotInteraction).map(projectTestId).sort();
  assert.deepEqual(functionalTests.filter(isNotInteraction).map(projectTestId).sort(), expectedIds);

  assert.notEqual(testIds(functionalTests, "logic", isLogic).length, 0, "logic");
  for (const project of VISUAL_PROJECTS) {
    assert.notEqual(testIds(functionalTests, project, isVisual).length, 0, project);
  }
});

test("as partes do workflow correm todos os testes do PR, uma só vez", () => {
  const workflow = readFileSync(E2E_WORKFLOW, "utf8");
  const partArgs = [...workflow.matchAll(WORKFLOW_PART_ARGS_PATTERN)].map(([, args]) => args.split(" "));
  assert.notEqual(partArgs.length, 0);

  const idsInAllParts = partArgs.flatMap((args) => listTests("functional", args)).map(projectTestId).sort();
  assert.deepEqual(idsInAllParts, functionalTests.map(projectTestId).sort());
});

test("a fluidez corre os mesmos testes em desktop e mobile", () => {
  const desktopIds = testIds(perfTests, "perf-desktop", isPerf);

  assert.notEqual(desktopIds.length, 0);
  assert.deepEqual(testIds(perfTests, "perf-mobile", isPerf), desktopIds);
});

test("functional-all-devices corre toda a interação nos cinco dispositivos, sem fluidez", () => {
  for (const project of INTERACTION_PROJECTS) {
    assert.deepEqual(testIds(allDevicesTests, project, isInteraction), allInteractionIds, project);
  }
  assert.equal(allDevicesTests.some(({ project }) => project.startsWith("perf-")), false);
});

test("sem E2E_SUITE, corre a matriz completa e a fluidez", () => {
  const unfilteredIds = new Set(listTests().map(projectTestId));
  const missingIds = [...allDevicesTests, ...perfTests].map(projectTestId).filter((id) => !unfilteredIds.has(id));
  assert.deepEqual(missingIds, []);
});

test("só existem tags conhecidas e @todos-dispositivos só marca testes de interação", () => {
  const unknownTags = allDevicesTests
    .flatMap((entry) => entry.tags.map((tag) => `@${tag} em ${testId(entry)}`))
    .filter((usage) => !KNOWN_TAGS.some((tag) => usage.startsWith(`@${tag} `)));
  assert.deepEqual(unknownTags, []);

  const misplacedTags = allDevicesTests
    .filter((entry) => entry.tags.includes(ALL_DEVICES_TAG) && !isInteraction(entry))
    .map(testId);
  assert.deepEqual(misplacedTags, []);
});

test("um E2E_SUITE inválido faz o comando falhar", () => {
  assert.throws(() => listTests("funcional"), /E2E_SUITE inválido/);
});
