import assert from "node:assert/strict";
import test from "node:test";
import { formatPerfSummary, perfRowsFromReport } from "./summarize-e2e-perf.mjs";

function attachment(name, measurement) {
  return { name, contentType: "application/json", body: Buffer.from(JSON.stringify(measurement)).toString("base64") };
}

const REPORT = {
  suites: [{
    specs: [],
    suites: [{
      specs: [{
        title: "arrastar o mapa é fluido",
        tests: [{
          projectName: "perf-desktop",
          results: [
            { status: "failed", attachments: [attachment("pan-frame-rate", { averageFps: 18.4 })] },
            { status: "passed", attachments: [attachment("pan-frame-rate", { averageFps: 31 })] },
          ],
        }],
      }],
    }],
  }],
};

test("junta as medições de todas as tentativas, incluindo suites aninhadas", () => {
  assert.deepEqual(perfRowsFromReport(REPORT), [
    {
      project: "perf-desktop",
      test: "arrastar o mapa é fluido",
      attempt: 1,
      status: "failed",
      measurement: "pan-frame-rate",
      values: '{"averageFps":18.4}',
    },
    {
      project: "perf-desktop",
      test: "arrastar o mapa é fluido",
      attempt: 2,
      status: "passed",
      measurement: "pan-frame-rate",
      values: '{"averageFps":31}',
    },
  ]);
});

test("ignora anexos que não são medições em JSON", () => {
  const report = {
    suites: [{
      specs: [{
        title: "teste",
        tests: [{
          projectName: "perf-mobile",
          results: [{ status: "passed", attachments: [{ name: "trace", contentType: "application/zip", path: "trace.zip" }] }],
        }],
      }],
    }],
  };

  assert.deepEqual(perfRowsFromReport(report), []);
});

test("formata uma tabela em Markdown e avisa quando não há medições", () => {
  const summary = formatPerfSummary(perfRowsFromReport(REPORT));

  assert.match(summary, /\| perf-desktop \| arrastar o mapa é fluido \| 1 \| failed \| pan-frame-rate \| `\{"averageFps":18.4\}` \|/);
  assert.equal(formatPerfSummary([]), "## Fluidez\n\nNenhuma medição foi registada.\n");
});
