import { readFile } from "node:fs/promises";
import { PGlite } from "@electric-sql/pglite";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import {
  dispatchPendingWebPushNotifications,
  type ClaimedWebPushEvent,
  type WebPushAttemptResult,
  type WebPushDeliveryResult,
  type WebPushRecipient,
} from "../../../../supabase/functions/monitor-interruptions/web-push-dispatch";

const PREVIOUS_MIGRATIONS = [
  "20260711000000_global_interruption_history.sql",
  "20260826000000_web_push_notifications.sql",
  "20261228000000_web_push_resolved_only_when_normal.sql",
];
const ISOLATION_MIGRATION = "20261229000000_web_push_delivery_isolation.sql";
const MIGRATIONS_URL = new URL("../../../../supabase/migrations/", import.meta.url);
const TOKEN_A = "11111111-1111-4111-8111-111111111111";
const TOKEN_B = "22222222-2222-4222-8222-222222222222";

type Outcome = WebPushAttemptResult["outcome"];

interface DispatchSimulation {
  duringSend?: () => Promise<void>;
  clock?: { milliseconds: number };
}

let database: PGlite;
let outcomes: Map<string, Outcome>;
let sent: { installationId: string; line: string; event: ClaimedWebPushEvent["event"] }[];
let interruptedLines: Set<string>;
let observationCount: number;

beforeAll(async () => {
  database = await createDatabase([...PREVIOUS_MIGRATIONS, ISOLATION_MIGRATION]);
}, 30_000);

beforeEach(async () => {
  await database.exec(`truncate public.metro_line_state, public.metro_interruptions, public.web_push_outbox,
    public.web_push_subscriptions cascade`);
  outcomes = new Map();
  sent = [];
  interruptedLines = new Set();
  observationCount = 0;
});

afterAll(async () => {
  await database?.close();
});

describe("entrega dos alertas por destinatário", () => {
  it.each([1, 60])("%i destinatários que falham sempre não atrasam os restantes", async (failingCount) => {
    const failing = await subscribe(failingCount, "temporary");
    const healthy = await subscribe(3, "success", { offset: failingCount });

    await changeLine(true);
    await dispatch();
    await changeLine(false);
    await dispatch();

    for (const installationId of healthy) {
      expect(eventsSentTo(installationId)).toEqual(["problem_started", "problem_resolved"]);
    }
    for (const installationId of failing) {
      expect(eventsSentTo(installationId)).toEqual(["problem_started"]);
    }
  });

  it("destinatários lentos não atrasam quem teve sucesso no último envio", async () => {
    await subscribe(300, "temporary", { lines: ["Azul", "Verde"] });
    const healthy = await subscribe(3, "success", { offset: 300, lines: ["Azul", "Verde"] });
    const clock = { milliseconds: 0 };

    await changeLine(true);
    for (let run = 0; run < 4; run += 1) await dispatch({ clock });
    expect(sent).toHaveLength(303);

    await advance(1);
    await changeLine(false);
    await changeLine(true, "Verde");
    sent = [];
    await dispatch({ clock });

    for (const installationId of healthy) {
      expect(sent.filter((attempt) => attempt.installationId === installationId)).toEqual([
        { installationId, line: "Azul", event: "problem_resolved" },
        { installationId, line: "Verde", event: "problem_started" },
      ]);
    }
  }, 30_000);

  it("dá prioridade a um alerta novo sobre uma nova tentativa antiga", async () => {
    await subscribe(1, "temporary", { lines: ["Azul", "Verde"] });
    await changeLine(true);
    await dispatch();
    await advance(1);
    await changeLine(true, "Verde");

    const notificationEvent = await claim(TOKEN_A);
    expect(notificationEvent?.line).toBe("Verde");
    expect(notificationEvent?.recipients).toHaveLength(1);
  });

  it.each(["temporary", "rejected"] as const)("reserva por último quem falhou no envio anterior (%s)", async (outcome) => {
    const [failed] = await subscribe(1, "success", { lines: ["Azul", "Verde"] });
    const [healthy] = await subscribe(1, "success", { offset: 1, lines: ["Azul", "Verde"] });
    await changeLine(true);
    await dispatch();
    outcomes.set(failed, outcome);
    await changeLine(false);
    await dispatch();
    const [added] = await subscribe(1, "success", { offset: 2, lines: ["Verde"] });
    await changeLine(true, "Verde");

    const reserved = [await claim(TOKEN_A), await claim(TOKEN_B), await claim(TOKEN_A)];

    expect(reserved.map((event) => event?.recipients.map(({ installation_id }) => installation_id)))
      .toEqual([[healthy], [added], [failed]]);
  });

  it("dá prioridade entre alertas criados ao mesmo tempo a quem teve sucesso", async () => {
    await subscribe(101, "temporary");
    await subscribe(101, "success", { offset: 101, lines: ["Verde"] });
    await changeLine(true);
    await changeLine(true, "Verde");
    for (let run = 0; run < 2; run += 1) await dispatch();
    await changeLine(false);
    await changeLine(false, "Verde");
    await database.exec("update public.web_push_deliveries set failed_at = now() where delivered_at is null");

    const reservedLines = [await claim(TOKEN_A), await claim(TOKEN_B), await claim(TOKEN_A)].map((event) => event?.line);

    expect(reservedLines).toEqual(["Verde", "Verde", "Azul"]);
  });

  it("não envia alertas com mais de uma hora", async () => {
    await subscribe(1, "success");
    await changeLine(true);
    await advance(61);
    await dispatch();

    expect(sent).toEqual([]);
  });

  it("desativa uma subscrição expirada sem lhe enviar o alerta", async () => {
    await subscribe(1, "success");
    await database.exec("update public.web_push_subscriptions set expiration_time = now() - interval '1 minute'");
    await changeLine(true);
    await dispatch();

    expect(sent).toEqual([]);
    await expect(rows("select enabled from public.web_push_subscriptions")).resolves.toEqual([{ enabled: false }]);
  });

  it("não envia os alertas de outras linhas a uma subscrição que ficou inválida", async () => {
    await subscribe(1, "invalid", { lines: ["Azul", "Verde"] });
    await changeLine(true);
    await changeLine(true, "Verde");
    await dispatch();

    expect(sent).toHaveLength(1);
    await expect(rows("select count(invalidated_at)::int as invalidated from public.web_push_deliveries"))
      .resolves.toEqual([{ invalidated: 2 }]);
  });

  it("não repete o envio a quem deixou de seguir a linha", async () => {
    await subscribe(1, "temporary");
    await changeLine(true);
    await dispatch();
    await subscribe(1, "success", { lines: ["Verde"] });
    await advance(1);
    await dispatch();

    expect(sent).toHaveLength(1);
  });

  it("envia o problema antes da normalização a quem tem uma nova tentativa pendente", async () => {
    const [retried] = await subscribe(1, "temporary");

    await changeLine(true);
    await dispatch();
    await changeLine(false);
    await dispatch();
    expect(eventsSentTo(retried)).toEqual(["problem_started"]);

    outcomes.set(retried, "success");
    await advance(1);
    await dispatch();

    expect(eventsSentTo(retried)).toEqual(["problem_started", "problem_started", "problem_resolved"]);
  });

  it("espera 1, 2, 4, 8 e 10 minutos e desiste à oitava tentativa", async () => {
    await subscribe(1, "temporary");
    await changeLine(true);

    for (const [attempt, minutes] of [1, 2, 4, 8, 10, 10, 10].entries()) {
      await dispatch();
      await dispatch();
      expect(sent).toHaveLength(attempt + 1);
      await expect(waitingMinutes()).resolves.toBe(minutes);
      await advance(minutes);
    }
    await dispatch();

    expect(sent).toHaveLength(8);
    await expect(rows("select attempts, failed_at is not null as failed from public.web_push_deliveries"))
      .resolves.toEqual([{ attempts: 8, failed: true }]);
    await expect(rows("select processed_at is not null as processed from public.web_push_outbox"))
      .resolves.toEqual([{ processed: true }]);
  });

  it("não repete um envio recusado nem desativa a subscrição, e desativa a inválida", async () => {
    const [rejected] = await subscribe(1, "rejected");
    const [invalid] = await subscribe(1, "invalid", { offset: 1 });

    await changeLine(true);
    await dispatch();
    await advance(10);
    await dispatch();

    expect(sent).toHaveLength(2);
    await expect(rows("select installation_id, enabled from public.web_push_subscriptions order by installation_id"))
      .resolves.toEqual([{ installation_id: rejected, enabled: true }, { installation_id: invalid, enabled: false }]);
  });

  it("não repete o envio aos outros quando uma subscrição é removida durante o envio", async () => {
    const [removed, kept] = await subscribe(2, "success");
    await changeLine(true);

    async function removeSubscription() {
      await database.query("select public.delete_web_push_notification_subscription($1)", [removed]);
    }
    await dispatch({ duringSend: removeSubscription });
    await advance(10);
    await dispatch();

    expect(eventsSentTo(kept)).toEqual(["problem_started"]);
    await expect(rows("select delivered_at is not null as delivered from public.web_push_deliveries"))
      .resolves.toEqual([{ delivered: true }]);
  });

  it.each([
    "successfulInstallationIds",
    "invalidInstallationIds",
    "temporaryInstallationIds",
    "rejectedInstallationIds",
  ])("ignora %s registados com um token diferente", async (resultKey) => {
    const installationIds = await subscribe(1, "success");
    await changeLine(true);
    const notificationEvent = await claim(TOKEN_A);

    await record(notificationEvent!.id, TOKEN_B, { [resultKey]: installationIds });

    await expect(rows(`select delivered_at, invalidated_at, failed_at, attempts, claim_token
      from public.web_push_deliveries`)).resolves.toEqual([
      { delivered_at: null, invalidated_at: null, failed_at: null, attempts: 0, claim_token: TOKEN_A },
    ]);
    await expect(rows(`select enabled, invalidated_at, last_success_at, last_failure_at
      from public.web_push_subscriptions`)).resolves.toEqual([
      { enabled: true, invalidated_at: null, last_success_at: null, last_failure_at: null },
    ]);
  });

  it("não altera nada quando o mesmo resultado é registado outra vez", async () => {
    const installationIds = await subscribe(1, "temporary");
    await changeLine(true);
    const notificationEvent = await claim(TOKEN_A);
    const state = `select attempts, next_attempt_at, updated_at from public.web_push_deliveries`;

    await record(notificationEvent!.id, TOKEN_A, { temporaryInstallationIds: installationIds });
    const recorded = await rows(state);
    await record(notificationEvent!.id, TOKEN_A, { temporaryInstallationIds: installationIds });

    expect(recorded).toEqual([expect.objectContaining({ attempts: 1 })]);
    await expect(rows(state)).resolves.toEqual(recorded);
  });

  it("não devolve destinatários já reservados até a reserva expirar", async () => {
    await subscribe(3, "success");
    await changeLine(true);

    expect((await claim(TOKEN_A))?.recipients).toHaveLength(3);
    await expect(claim(TOKEN_B)).resolves.toBeNull();

    await advance(5);
    expect((await claim(TOKEN_B))?.recipients).toHaveLength(3);
  });

  it("reserva no máximo 100 destinatários de cada vez e conclui o evento com as duas reservas", async () => {
    await subscribe(120, "success");
    await changeLine(true);

    const first = await claim(TOKEN_A);
    const second = await claim(TOKEN_B);
    const firstIds = first!.recipients.map(({ installation_id }) => installation_id);
    const secondIds = second!.recipients.map(({ installation_id }) => installation_id);
    expect([firstIds.length, secondIds.length]).toEqual([100, 20]);
    expect(new Set([...firstIds, ...secondIds]).size).toBe(120);

    await record(first!.id, TOKEN_A, { successfulInstallationIds: firstIds });
    await record(second!.id, TOKEN_B, { successfulInstallationIds: secondIds });

    await expect(rows("select count(delivered_at)::int as delivered from public.web_push_deliveries"))
      .resolves.toEqual([{ delivered: 120 }]);
    await expect(rows("select processed_at is not null as processed from public.web_push_outbox"))
      .resolves.toEqual([{ processed: true }]);
  });

  it("aceita a chamada apenas com os seis parâmetros anteriores", async () => {
    const installationIds = await subscribe(1, "success");
    await changeLine(true);
    const notificationEvent = await claim(TOKEN_A);

    await database.query(
      `select public.record_web_push_notification_delivery_result(
        notification_id => $1, notification_claim_token => $2,
        notification_successful_installation_ids => array(select jsonb_array_elements_text($3::jsonb)),
        notification_invalid_installation_ids => '{}', notification_temporary_installation_ids => '{}',
        notification_error => null)`,
      [notificationEvent!.id, TOKEN_A, JSON.stringify(installationIds)],
    );

    await expect(rows("select processed_at is not null as processed from public.web_push_outbox"))
      .resolves.toEqual([{ processed: true }]);
  });

  it("só dá execução das funções ao papel service_role", async () => {
    await expect(rows(`select role_name, count(*)::int as functions
      from (values ('anon'), ('authenticated'), ('service_role')) roles(role_name)
      cross join (values
        ('public.claim_web_push_notification_event(uuid, integer)'),
        ('public.web_push_delivery_level(timestamptz, timestamptz)'),
        ('public.web_push_ready_deliveries()'),
        ('public.record_web_push_notification_delivery_result(bigint, uuid, text[], text[], text[], text, text[])')
      ) functions(function_name)
      where has_function_privilege(role_name, function_name, 'execute')
      group by role_name`)).resolves.toEqual([{ role_name: "service_role", functions: 4 }]);
  });
});

describe("transição para a reserva por destinatário", () => {
  it("mantém a reserva em curso e aceita o seu resultado", async () => {
    const mainDatabase = database;
    database = await createDatabase(PREVIOUS_MIGRATIONS);
    try {
      const installationIds = await subscribe(2, "success");
      await changeLine(true);
      const notificationEvent = await claim(TOKEN_A);
      await database.exec(await readMigration(ISOLATION_MIGRATION));

      await expect(rows(`select distinct deliveries.claim_token,
        deliveries.next_attempt_at = outbox.claimed_at + interval '300 seconds' as keeps_lease
        from public.web_push_deliveries deliveries
        inner join public.web_push_outbox outbox on outbox.id = deliveries.notification_id`))
        .resolves.toEqual([{ claim_token: TOKEN_A, keeps_lease: true }]);
      await expect(claim(TOKEN_B)).resolves.toBeNull();

      await record(notificationEvent!.id, TOKEN_A, { successfulInstallationIds: installationIds });
      await expect(rows("select count(delivered_at)::int as delivered from public.web_push_deliveries"))
        .resolves.toEqual([{ delivered: 2 }]);
    } finally {
      await database.close();
      database = mainDatabase;
    }
  }, 30_000);
});

async function createDatabase(migrations: string[]): Promise<PGlite> {
  const created = new PGlite();
  await created.exec("create role anon; create role authenticated; create role service_role;");
  for (const migration of migrations) await created.exec(await readMigration(migration));
  return created;
}

function readMigration(migration: string): Promise<string> {
  return readFile(new URL(migration, MIGRATIONS_URL), "utf8");
}

async function rows(query: string): Promise<unknown[]> {
  return (await database.query(query)).rows;
}

async function subscribe(count: number, outcome: Outcome, { offset = 0, lines = ["Azul"] } = {}): Promise<string[]> {
  const installationIds: string[] = [];
  for (let index = offset; index < offset + count; index += 1) {
    const installationId = `web-${index.toString(16).padStart(8, "0")}-0000-4000-8000-000000000000`;
    await database.query(
      `select public.set_web_push_notification_preferences($1, true, 'lisboa',
        array(select jsonb_array_elements_text($2::jsonb)), $3, $4, $5)`,
      [installationId, JSON.stringify(lines), `https://fcm.googleapis.com/fcm/send/token-${index}`,
        "A".repeat(87), "a".repeat(22)],
    );
    outcomes.set(installationId, outcome);
    installationIds.push(installationId);
  }
  return installationIds;
}

async function changeLine(interrupted: boolean, changedLine = "Azul"): Promise<void> {
  if (interrupted) interruptedLines.add(changedLine);
  else interruptedLines.delete(changedLine);
  observationCount += 1;
  const snapshot = ["Azul", "Amarela", "Verde", "Vermelha"].map((line) => {
    const lineInterrupted = interruptedLines.has(line);
    return { line, status: lineInterrupted ? "Circulação interrompida" : "Ok", interrupted: lineInterrupted };
  });
  const observedAt = new Date(Date.now() - 60_000 + observationCount * 1_000).toISOString();
  await database.query("select public.record_metro_line_snapshot($1::jsonb, $2)", [JSON.stringify(snapshot), observedAt]);
}

/** Simula a passagem do tempo recuando as datas guardadas. */
async function advance(minutes: number): Promise<void> {
  const interval = `interval '${minutes} minutes'`;
  await database.exec(`update public.web_push_deliveries set next_attempt_at = next_attempt_at - ${interval};
    update public.web_push_outbox set observed_at = observed_at - ${interval}, claimed_at = claimed_at - ${interval};`);
}

async function waitingMinutes(): Promise<number> {
  const result = await database.query<{ minutes: number }>(
    "select (extract(epoch from next_attempt_at - updated_at) / 60)::int as minutes from public.web_push_deliveries",
  );
  return result.rows[0].minutes;
}

async function claim(claimToken: string): Promise<ClaimedWebPushEvent | null> {
  // row_to_json devolve os mesmos tipos que a função recebe através da API.
  const result = await database.query<{ claimed: ClaimedWebPushEvent }>(
    "select row_to_json(claimed_event) as claimed from public.claim_web_push_notification_event($1, 300) claimed_event",
    [claimToken],
  );
  return result.rows[0]?.claimed ?? null;
}

async function record(notificationId: number, claimToken: string, result: Partial<WebPushDeliveryResult>) {
  const installationIds = [
    result.successfulInstallationIds,
    result.invalidInstallationIds,
    result.temporaryInstallationIds,
    result.rejectedInstallationIds,
  ].map((ids) => JSON.stringify(ids ?? []));
  const idArrays = [3, 4, 5, 6].map((position) => `array(select jsonb_array_elements_text($${position}::jsonb))`);
  await database.query(
    `select public.record_web_push_notification_delivery_result($1, $2, ${idArrays[0]}, ${idArrays[1]},
      ${idArrays[2]}, $7, ${idArrays[3]})`,
    [notificationId, claimToken, ...installationIds, result.error ?? null],
  );
}

/** Com um relógio simulado, cada lote demora 12 s e conta para o limite de tempo da execução. */
async function dispatch({ duringSend, clock }: DispatchSimulation = {}) {
  const summary = await dispatchPendingWebPushNotifications({
    claimEvent: claim,
    createClaimToken: () => crypto.randomUUID(),
    recordResult: record,
    sendBatch: async (notificationEvent: ClaimedWebPushEvent, recipients: WebPushRecipient[]) => {
      await duringSend?.();
      if (clock) clock.milliseconds += 12_000;
      const { line, event } = notificationEvent;
      return recipients.map(({ installation_id }) => {
        sent.push({ installationId: installation_id, line, event });
        const outcome = outcomes.get(installation_id) ?? "success";
        const error = outcome === "temporary" || outcome === "rejected" ? "Web push failure" : null;
        return { installationId: installation_id, outcome, error };
      });
    },
  }, clock ? { now: () => clock.milliseconds } : {});
  expect(summary.systemErrors).toEqual([]);
  return summary;
}

function eventsSentTo(installationId: string) {
  return sent.filter((attempt) => attempt.installationId === installationId).map(({ event }) => event);
}
