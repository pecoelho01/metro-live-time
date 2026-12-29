import { readFile } from "node:fs/promises";
import { PGlite } from "@electric-sql/pglite";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";

/** Só as migrations de que o trigger depende: a do agendamento precisa de extensões que o PGlite não tem. */
const MIGRATIONS = [
  "20260711000000_global_interruption_history.sql",
  "20260826000000_web_push_notifications.sql",
  "20261228000000_web_push_resolved_only_when_normal.sql",
  "20261229000000_web_push_delivery_isolation.sql",
];
const MIGRATIONS_URL = new URL("../../../../supabase/migrations/", import.meta.url);

const NORMAL = { status: " Ok", interrupted: false };
const CONDITIONED = { status: "Circulação condicionada", interrupted: false };
const INTERRUPTED = { status: "Circulação interrompida", interrupted: true };

type LineStatus = typeof NORMAL;

let database: PGlite;

beforeAll(async () => {
  database = new PGlite();
  await database.exec("create role anon; create role authenticated; create role service_role;");
  for (const migration of MIGRATIONS) {
    await database.exec(await readFile(new URL(migration, MIGRATIONS_URL), "utf8"));
  }
}, 30_000);

beforeEach(async () => {
  await database.exec("truncate public.metro_line_state, public.metro_interruptions, public.web_push_outbox cascade");
});

afterAll(async () => {
  await database?.close();
});

describe("trigger dos alertas Web Push", () => {
  it("não anuncia a normalização enquanto a circulação está condicionada", async () => {
    await expect(eventsAfter([NORMAL, INTERRUPTED, CONDITIONED, CONDITIONED])).resolves.toEqual(["problem_started"]);
  });

  it.each([
    ["diretamente", [NORMAL, INTERRUPTED, NORMAL, NORMAL]],
    ["depois de condicionada", [NORMAL, INTERRUPTED, CONDITIONED, CONDITIONED, NORMAL, NORMAL]],
    ["quando o primeiro estado observado é uma interrupção", [INTERRUPTED, CONDITIONED, NORMAL]],
  ])("anuncia uma única normalização %s", async (_description, statuses) => {
    await expect(eventsAfter(statuses)).resolves.toEqual(["problem_started", "problem_resolved"]);
    await expect(resolvedStatusText("Azul")).resolves.toBe("Ok");
  });

  it("volta a alertar quando a linha condicionada é interrompida de novo", async () => {
    await expect(eventsAfter([NORMAL, INTERRUPTED, CONDITIONED, INTERRUPTED, NORMAL])).resolves.toEqual([
      "problem_started",
      "problem_started",
      "problem_resolved",
    ]);
  });

  it("não cria alertas quando a linha nunca esteve interrompida", async () => {
    await expect(eventsAfter([NORMAL, CONDITIONED, NORMAL])).resolves.toEqual([]);
  });

  it("não confunde os alertas de linhas diferentes", async () => {
    await recordSnapshot({ Azul: INTERRUPTED, Verde: INTERRUPTED }, 0);
    await recordSnapshot({ Azul: CONDITIONED, Verde: NORMAL }, 1);

    await expect(outboxEvents("Azul")).resolves.toEqual(["problem_started"]);
    await expect(outboxEvents("Verde")).resolves.toEqual(["problem_started", "problem_resolved"]);
  });
});

/** Regista os estados seguidos da Linha Azul, com as outras linhas normais, e devolve os eventos criados. */
async function eventsAfter(statuses: LineStatus[]): Promise<string[]> {
  for (const [minute, status] of statuses.entries()) {
    await recordSnapshot({ Azul: status }, minute);
  }
  return outboxEvents("Azul");
}

async function recordSnapshot(statusByLine: Record<string, LineStatus>, minute: number): Promise<void> {
  const snapshot = ["Azul", "Amarela", "Verde", "Vermelha"].map((line) => ({ line, ...(statusByLine[line] ?? NORMAL) }));
  const observedAt = new Date(Date.UTC(2026, 0, 1, 8, minute)).toISOString();
  await database.query("select public.record_metro_line_snapshot($1::jsonb, $2)", [JSON.stringify(snapshot), observedAt]);
}

async function outboxEvents(line: string): Promise<string[]> {
  const { rows } = await database.query<{ event: string }>(
    "select event from public.web_push_outbox where line = $1 order by id",
    [line],
  );
  return rows.map(({ event }) => event);
}

/** O estado que originou a normalização mostra se foi anunciada só quando a circulação voltou ao normal. */
async function resolvedStatusText(line: string): Promise<string | undefined> {
  const { rows } = await database.query<{ status_text: string }>(
    "select status_text from public.web_push_outbox where line = $1 and event = 'problem_resolved'",
    [line],
  );
  return rows[0]?.status_text;
}
