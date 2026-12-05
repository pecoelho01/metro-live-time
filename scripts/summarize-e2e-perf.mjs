import { existsSync, readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

const JSON_CONTENT_TYPE = "application/json";
// Caminho fixo, igual a PLAYWRIGHT_JSON_OUTPUT_NAME no job de fluidez; o script não aceita caminhos externos.
const PERF_REPORT_PATH = fileURLToPath(new URL("../apps/web/perf-results.json", import.meta.url));

/** Junta as medições anexadas pelos testes de fluidez (testInfo.attach) num formato tabular. */
export function perfRowsFromReport(report) {
  return (report.suites ?? []).flatMap((suite) => perfRowsFromSuite(suite));
}

function perfRowsFromSuite(suite) {
  const rowsFromSpecs = (suite.specs ?? []).flatMap((spec) => spec.tests.flatMap((test) => (
    test.results.flatMap((result, attempt) => perfRowsFromResult({ spec, test, result, attempt }))
  )));
  const rowsFromChildSuites = (suite.suites ?? []).flatMap((childSuite) => perfRowsFromSuite(childSuite));
  return [...rowsFromSpecs, ...rowsFromChildSuites];
}

function perfRowsFromResult({ spec, test, result, attempt }) {
  return (result.attachments ?? [])
    .filter((attachment) => attachment.contentType === JSON_CONTENT_TYPE && attachment.body)
    .map((attachment) => ({
      project: test.projectName,
      test: spec.title,
      attempt: attempt + 1,
      status: result.status,
      measurement: attachment.name,
      values: compactJson(Buffer.from(attachment.body, "base64").toString("utf8")),
    }));
}

function compactJson(jsonText) {
  try {
    return JSON.stringify(JSON.parse(jsonText));
  } catch {
    return jsonText;
  }
}

export function formatPerfSummary(rows) {
  if (rows.length === 0) return "## Fluidez\n\nNenhuma medição foi registada.\n";

  const tableRows = rows.map((row) => (
    `| ${row.project} | ${row.test} | ${row.attempt} | ${row.status} | ${row.measurement} | \`${row.values}\` |`
  ));
  return [
    "## Fluidez",
    "",
    "| Projeto | Teste | Tentativa | Estado | Medição | Valores |",
    "| --- | --- | --- | --- | --- | --- |",
    ...tableRows,
    "",
  ].join("\n");
}

function main() {
  if (!existsSync(PERF_REPORT_PATH)) {
    process.stdout.write("## Fluidez\n\nO relatório JSON da fluidez não foi gerado.\n");
    return;
  }

  const report = JSON.parse(readFileSync(PERF_REPORT_PATH, "utf8"));
  process.stdout.write(formatPerfSummary(perfRowsFromReport(report)));
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  main();
}
