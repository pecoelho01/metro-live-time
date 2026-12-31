import { readFile } from "node:fs/promises";
import { PGlite, type Transaction } from "@electric-sql/pglite";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { mapServiceStatusSummary } from "@/server/features/service-status/service-status.mapper";

const MIGRATIONS_URL = new URL("../../../../supabase/migrations/", import.meta.url);
const HISTORY_MIGRATION = "20261230000000_service_status_history.sql";
const SCHEDULE_MIGRATION = "20261230001000_schedule_service_status_checks.sql";
/** O pg_cron, o pg_net e o Vault não existem no PGlite; estes substitutos só guardam o que recebem. */
const EXTENSION_STUBS = `
  create schema cron;
  create table cron.job (jobname text primary key, schedule text, command text);
  create function cron.schedule(text, text, text) returns bigint language sql
    as 'insert into cron.job values ($1, $2, $3); select 1::bigint';
  create schema net;
  create table net.requests (url text, headers jsonb, timeout_milliseconds integer);
  create function net.http_post(url text, headers jsonb, body jsonb, timeout_milliseconds integer)
    returns bigint language sql as 'insert into net.requests values ($1, $2, $4); select 1::bigint';
  create schema vault;
  create table vault.decrypted_secrets (name text, decrypted_secret text);
`;

/** Longe da meia-noite, para as medições de cada teste caírem todas no mesmo dia. */
const NOW = "2026-04-15 12:00:30+00";

type MeasuredStatus = "operational" | "degraded" | "outage";
type Sequence = Array<[number, MeasuredStatus]>;

interface Summary {
  latest: Array<{ service_id: string; status: string; is_recent: boolean }>;
  days: Array<{ day: string; total: number; outages: number; has_confirmed_outage: boolean }>;
  incidents: Array<{ id: string; status: string; started_at: string; ended_at: string | null }>;
}

let database: PGlite;

beforeAll(async () => {
  database = new PGlite();
  await database.exec("create role anon; create role authenticated; create role service_role;");
  await database.exec(EXTENSION_STUBS);
  for (const migration of [HISTORY_MIGRATION, SCHEDULE_MIGRATION]) {
    await database.exec(await readFile(new URL(migration, MIGRATIONS_URL), "utf8"));
  }
}, 30_000);

beforeEach(async () => {
  await database.exec("truncate public.service_status_checks, net.requests, vault.decrypted_secrets");
});

afterAll(async () => {
  await database?.close();
});

describe("escrita das medições", () => {
  it("guarda uma só medição por fonte em cada intervalo", async () => {
    const counts = await database.transaction(async (transaction) => [
      await recordElevators(transaction, "operational", null),
      await recordElevators(transaction, "outage", "timeout"),
    ]);

    expect(counts).toEqual([1, 0]);
    await expect(rows("select status from public.service_status_checks")).resolves.toEqual([{ status: "operational" }]);
  });

  it.each([
    ["uma falha sem tipo de erro", "outage", null],
    ["um estado desconhecido", "no_data", null],
    ["um tipo de erro desconhecido", "outage", "outro"],
  ])("rejeita %s", async (_description, status, errorType) => {
    await expect(recordElevators(database, status, errorType)).rejects.toThrow();
  });
});

describe("incidentes", () => {
  it("não abre um incidente com uma falha isolada", async () => {
    const summary = await summarize([[2, "operational"], [1, "outage"], [0, "operational"]]);

    expect(summary.incidents).toEqual([]);
    expect(summary.days.some((day) => day.has_confirmed_outage)).toBe(false);
  });

  it("abre com duas falhas seguidas e fica com o estado mais grave", async () => {
    const { incidents, latest } = await summarize([[2, "operational"], [1, "degraded"], [0, "outage"]]);

    expect(incidents).toEqual([expect.objectContaining({ status: "outage", ended_at: null })]);
    expect(incidents[0].id).toMatch(/^elevators-\d+$/);
    expect(latest).toEqual([expect.objectContaining({ status: "outage", is_recent: true })]);
  });

  it.each([
    ["recentes", 0],
    ["antigas", 100],
  ])("fecha na primeira medição operacional, em medições %s", async (_description, slotsAgo) => {
    const { incidents } = await summarize(
      [[slotsAgo + 3, "degraded"], [slotsAgo + 2, "degraded"], [slotsAgo + 1, "operational"]],
    );

    expect(incidents).toEqual([expect.objectContaining({ status: "degraded" })]);
    expect(incidentMinutes(incidents[0])).toBe(10);
  });

  it("tolera duas medições em falta", async () => {
    await expect(summarize([[3, "outage"], [0, "outage"]])).resolves.toMatchObject({ incidents: [{ ended_at: null }] });
  });

  it("quebra a sequência com três medições em falta", async () => {
    await expect(summarize([[4, "outage"], [0, "outage"]])).resolves.toMatchObject({ incidents: [] });
  });

  it.each([
    ["deixa de haver medições", []],
    ["a medição operacional chega tarde", [[0, "operational"]] as Sequence],
  ])("fecha na última falha quando %s", async (_description, recovery) => {
    const { incidents } = await summarize([[10, "outage"], [9, "outage"], ...recovery]);

    expect(incidents).toHaveLength(1);
    expect(incidentMinutes(incidents[0])).toBe(5);
  });

  it("separa dois incidentes, com o mais recente primeiro", async () => {
    const { incidents } = await summarize([[10, "outage"], [9, "outage"], [1, "outage"], [0, "outage"]]);

    expect(incidents.map((incident) => incident.ended_at === null)).toEqual([true, false]);
    expect(Date.parse(incidents[0].started_at)).toBeGreaterThan(Date.parse(incidents[1].started_at));
  });

  // A última falha é a do intervalo das 12:00.
  it.each([
    ["12:15:01", true],
    ["12:16:00", true],
    ["12:16:01", false],
  ])("às %s continua aberto e recente: %s", async (time, isOpen) => {
    const fakeNow = `2026-04-15 ${time}+00`;

    const { incidents, latest } = await summarize([[4, "outage"], [3, "outage"]], fakeNow);

    expect(incidents[0].ended_at === null).toBe(isOpen);
    expect(latest[0].is_recent).toBe(isOpen);
    if (!isOpen) expect(incidentMinutes(incidents[0])).toBe(5);
  });

  it("devolve um incidente que começa antes da janela e acaba dentro dela", async () => {
    // Às 12:00 de 1 de agosto, a janela começa às 23:00Z de 3 de maio.
    const { incidents } = await summaryAt("2026-08-01 12:00+00", (transaction) => transaction.exec(`
      insert into public.service_status_checks
      select 'elevators', slot, slot, status, 1, case when status = 'operational' then null else 'timeout' end
      from (values
        (timestamptz '2026-05-03 22:55+00', 'outage'),
        (timestamptz '2026-05-03 23:00+00', 'outage'),
        (timestamptz '2026-05-03 23:05+00', 'outage'),
        (timestamptz '2026-05-03 23:10+00', 'operational')
      ) as measurements(slot, status)
    `));

    expect(incidents).toHaveLength(1);
    expect(Date.parse(incidents[0].ended_at ?? "")).toBe(Date.parse("2026-05-03T23:10:00Z"));
  });

  it("não devolve um incidente que acabou antes da janela", async () => {
    const { incidents } = await summaryAt("2026-08-01 12:00+00", (transaction) => transaction.exec(`
      insert into public.service_status_checks
      select 'elevators', slot, slot, status, 1, case when status = 'operational' then null else 'timeout' end
      from (values
        (timestamptz '2026-05-03 22:40+00', 'outage'),
        (timestamptz '2026-05-03 22:45+00', 'outage'),
        (timestamptz '2026-05-03 22:50+00', 'operational')
      ) as measurements(slot, status)
    `));

    expect(incidents).toEqual([]);
  });

  it("devolve no máximo 50 incidentes sem perder os abertos", async () => {
    // Um incidente antigo ainda aberto noutra fonte e 60 incidentes curtos e recentes.
    const slot = `date_bin('5 minutes', timestamptz '${NOW}', timestamptz '2000-01-01 00:00:00+00')`;
    const { incidents } = await summaryAt(NOW, (transaction) => transaction.exec(`
      insert into public.service_status_checks
      select 'line-status', slot, slot, 'outage', 1, 'timeout'
      from generate_series(${slot} - interval '20 days', ${slot}, interval '5 minutes') as slot;
      insert into public.service_status_checks
      select 'elevators', slot, slot,
        case when number % 3 = 0 then 'operational' else 'outage' end, 1,
        case when number % 3 = 0 then null else 'timeout' end
      from generate_series(1, 180) as number,
        lateral (select ${slot} - number * interval '5 minutes' as slot) slots;
    `));

    expect(incidents).toHaveLength(50);
    expect(incidents.filter((incident) => incident.id.startsWith("line-status"))).toHaveLength(1);
  });
});

describe("resumo publicado", () => {
  it("conta só as falhas totais na disponibilidade e marca o dia com o pior estado", async () => {
    const summary = await summarize([[3, "operational"], [2, "outage"], [1, "outage"], [0, "operational"]]);

    expect(summary.days).toEqual([expect.objectContaining({ total: 4, outages: 2 })]);
    expect(publishedToday(summary)).toEqual({ date: "2026-04-15", status: "outage", uptimePercentage: 50 });
  });

  it("mantém 100% num dia degradado", async () => {
    const summary = await summarize([[2, "degraded"], [1, "degraded"], [0, "degraded"]]);

    expect(summary.days).toEqual([expect.objectContaining({ total: 3, outages: 0 })]);
    expect(publishedToday(summary)).toEqual({ date: "2026-04-15", status: "degraded", uptimePercentage: 100 });
  });

  it("inclui o primeiro dia da janela e exclui o anterior", async () => {
    // O dia today-89 é 16 de janeiro, quando a hora de Lisboa é igual à UTC.
    const summary = await summaryAt(NOW, (transaction) => transaction.exec(`
      insert into public.service_status_checks
      select 'elevators', slot, slot, 'operational', 1, null
      from (values (timestamptz '2026-01-15 23:55+00'), (timestamptz '2026-01-16 00:00+00')) as measurements(slot)
    `));

    expect(summary.days).toEqual([expect.objectContaining({ day: "2026-01-16", total: 1 })]);
    const elevators = mapServiceStatusSummary(summary).services[2];
    expect(elevators.days[0]).toEqual({ date: "2026-01-16", status: "operational", uptimePercentage: 100 });
  });
});

describe("dias em Europe/Lisbon", () => {
  it.each([
    ["começo da hora de verão", "2026-03-29", "2026-04-15 12:00+00", "2026-03-29 00:00+00", "2026-03-29 23:00+00", 276],
    ["fim da hora de verão", "2026-10-25", "2026-11-15 12:00+00", "2026-10-24 23:00+00", "2026-10-26 00:00+00", 300],
  ])("agrupa o %s", async (_description, day, fakeNow, start, end, slotCount) => {
    const { days } = await summaryAt(fakeNow, (transaction) => transaction.exec(`
      insert into public.service_status_checks
      select 'elevators', slot, slot, 'operational', 1, null
      from generate_series(
        timestamptz '${start}' - interval '5 minutes', timestamptz '${end}', interval '5 minutes'
      ) as slot
    `));

    expect(days.find((row) => row.day === day)?.total).toBe(slotCount);
    expect(days).toHaveLength(3);
  });
});

describe("limpeza e permissões", () => {
  it("apaga só as medições anteriores aos últimos 90 dias", async () => {
    // Numa transação, now() não muda, mesmo que o teste passe a meia-noite.
    const remaining = await database.transaction(async (transaction) => {
      await transaction.exec(`
        insert into public.service_status_checks
        select 'elevators', slot, slot, 'operational', 1, null
        from (
          select ((now() at time zone 'Europe/Lisbon')::date - 90)::timestamp at time zone 'Europe/Lisbon' as first_kept
        ) limits,
          lateral (values (first_kept), (first_kept - interval '5 minutes')) slots(slot)
      `);
      await transaction.exec("select public.delete_expired_service_status_checks()");
      return transaction.query("select count(*)::int as total from public.service_status_checks");
    });

    expect(remaining.rows).toEqual([{ total: 1 }]);
  });

  it("tem RLS ativa na tabela", async () => {
    await expect(rows("select relrowsecurity from pg_class where oid = 'public.service_status_checks'::regclass"))
      .resolves.toEqual([{ relrowsecurity: true }]);
  });

  it.each(["anon", "authenticated"])("não deixa %s ler a tabela nem executar as funções", async (role) => {
    for (const query of [
      "select * from public.service_status_checks",
      "select public.record_service_status_checks('[]'::jsonb)",
      "select public.get_service_status_summary()",
      "select public.delete_expired_service_status_checks()",
    ]) {
      await expect(queryAs(role, query)).rejects.toThrow("permission denied");
    }
  });

  it("deixa o servidor escrever e ler só através das funções", async () => {
    await expect(queryAs("service_role", "select public.record_service_status_checks('[]'::jsonb)")).resolves.toBeDefined();
    await expect(queryAs("service_role", "select public.get_service_status_summary()")).resolves.toBeDefined();
    await expect(queryAs("service_role", "select * from public.service_status_checks"))
      .rejects.toThrow("permission denied");
  });
});

describe("agendamento", () => {
  it("não envia pedidos sem o segredo no Vault", async () => {
    await runJob("check-service-status");

    await expect(rows("select * from net.requests")).resolves.toEqual([]);
  });

  it("envia o segredo no cabeçalho com um timeout acima do da rota", async () => {
    await database.exec("insert into vault.decrypted_secrets values ('service_status_cron_secret', 'segredo')");

    await runJob("check-service-status");

    await expect(rows("select * from net.requests")).resolves.toEqual([{
      url: "https://metro-live-time.vercel.app/api/service-status/check",
      headers: { "content-type": "application/json", "x-cron-secret": "segredo" },
      timeout_milliseconds: 35_000,
    }]);
  });

  it("agenda a medição de 5 em 5 minutos e a limpeza diária", async () => {
    await expect(rows("select jobname, schedule from cron.job order by jobname")).resolves.toEqual([
      { jobname: "check-service-status", schedule: "*/5 * * * *" },
      { jobname: "cleanup-service-status-checks", schedule: "27 4 * * *" },
    ]);
  });
});

async function rows(query: string): Promise<unknown[]> {
  return (await database.query(query)).rows;
}

async function recordElevators(client: PGlite | Transaction, status: string, errorType: string | null): Promise<number> {
  const measurements = [{ service_id: "elevators", status, latency_ms: 1, error_type: errorType }];
  const result = await client.query<{ recorded: number }>(
    "select public.record_service_status_checks($1::jsonb) as recorded",
    [JSON.stringify(measurements)],
  );
  return result.rows[0].recorded;
}

/** Resume medições dos elevadores, indicadas pelo número de intervalos de 5 minutos anteriores a `fakeNow`. */
function summarize(measurements: Sequence, fakeNow = NOW): Promise<Summary> {
  const rowsToInsert = measurements.map(([slotsAgo, status]) => ({ slots_ago: slotsAgo, status }));
  return summaryAt(fakeNow, (transaction) => transaction.query(`
    insert into public.service_status_checks
    select 'elevators', slot, slot, status, 1, case when status = 'operational' then null else 'timeout' end
    from jsonb_to_recordset($2::jsonb) as measurements(slots_ago integer, status text),
      lateral (
        select date_bin('5 minutes', $1::timestamptz, timestamptz '2000-01-01 00:00:00+00')
          - slots_ago * interval '5 minutes' as slot
      ) slots
  `, [fakeNow, JSON.stringify(rowsToInsert)]));
}

function incidentMinutes(incident: Summary["incidents"][number]): number {
  return (Date.parse(incident.ended_at ?? "") - Date.parse(incident.started_at)) / 60_000;
}

function publishedToday(summary: Summary) {
  return mapServiceStatusSummary(summary).services[2].days.at(-1);
}

/** Lê o resumo com o relógio fixado em `fakeNow` e desfaz tudo no fim. */
async function summaryAt(fakeNow: string, insert: (transaction: Transaction) => Promise<unknown>): Promise<Summary> {
  const { rows: definitions } = await database.query<{ definition: string }>(
    "select pg_get_functiondef('public.get_service_status_summary()'::regprocedure) as definition",
  );
  const fixedClock = definitions[0].definition.replaceAll("now()", `timestamptz '${fakeNow}'`);

  return database.transaction(async (transaction) => {
    await transaction.exec(fixedClock);
    await insert(transaction);
    const result = await transaction.query<{ summary: Summary }>(
      "select public.get_service_status_summary() as summary",
    );
    await transaction.rollback();
    return result.rows[0].summary;
  });
}

async function queryAs(role: string, query: string): Promise<unknown> {
  await database.exec(`set role ${role}`);
  try {
    return await database.query(query);
  } finally {
    await database.exec("reset role");
  }
}

async function runJob(jobName: string): Promise<void> {
  const { rows: jobs } = await database.query<{ command: string }>(
    "select command from cron.job where jobname = $1",
    [jobName],
  );
  await database.exec(jobs[0].command);
}
