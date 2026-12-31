import { describe, expect, it, vi } from "vitest";
import {
  createDepartureGroups,
  estimateWaitSeconds,
  expectedDepartureGroupCount,
  formatWait,
  isMetroClosed,
  isWithinServiceHours,
  liveMapTrainId,
  type Departure,
} from "@/app/(metro)/[network]/lib/departures";
import { getNetworkById } from "@/app/lib/metro/config";

vi.mock("@/app/lib/metro/lisbon/timetable-data", () => import("../../../../helpers/regular-timetable"));

// Entre as 00:45 e as 06:45 de Lisboa o metro está fechado e as estimativas não criam sentidos.
const CLOSED_FROM_MINUTES = 45;
const CLOSED_UNTIL_MINUTES = 6 * 60 + 45;
// Meio-dia em Lisboa (inverno, UTC+0), dentro do horário de serviço.
const SERVICE_HOURS_INSTANT = new Date("2026-01-15T12:00:00Z");
const LISBON_CLOCK_FORMATTER = new Intl.DateTimeFormat("en-GB", {
  timeZone: "Europe/Lisbon",
  hour: "2-digit",
  minute: "2-digit",
  hourCycle: "h23",
});

function isMetroClosedInLisbon(date: Date): boolean {
  const timeParts = LISBON_CLOCK_FORMATTER.formatToParts(date);
  const hour = Number(timeParts.find((part) => part.type === "hour")?.value);
  const minute = Number(timeParts.find((part) => part.type === "minute")?.value);
  const minutes = hour * 60 + minute;
  return minutes >= CLOSED_FROM_MINUTES && minutes < CLOSED_UNTIL_MINUTES;
}

/** Fora do horário do metro, fixa o relógio ao meio-dia para o teste não depender da hora a que corre. */
function withServiceHoursClock(assertions: () => void): void {
  if (!isMetroClosedInLisbon(new Date())) {
    assertions();
    return;
  }

  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(SERVICE_HOURS_INSTANT);
  try {
    assertions();
  } finally {
    vi.useRealTimers();
  }
}

function withProcessTimezone(timezone: string, assertions: () => void): void {
  const previousTimezone = process.env.TZ;
  process.env.TZ = timezone;

  try {
    assertions();
  } finally {
    if (previousTimezone === undefined) {
      delete process.env.TZ;
    } else {
      process.env.TZ = previousTimezone;
    }
  }
}

describe("partidas", () => {
  it("apresenta as unidades junto aos valores de espera", () => {
    const departure: Departure = {
      destination: "Odivelas",
      destinationCode: "OD",
      directionDestinationCode: "OD",
      line: "Amarela",
      vehicleId: "1",
      seconds: 125,
      minutes: null,
      time: null,
      source: "live",
    };

    expect(formatWait(departure)).toBe("2m 05s");
    expect(formatWait({ ...departure, seconds: 45 })).toBe("45s");
    expect(formatWait({ ...departure, seconds: null, minutes: 7 })).toBe("7m");
  });

  it("mantém o sentido operacional da linha Amarela", () => {
    const network = getNetworkById("lisbon");
    const station = network.stations.find((item) => item.code === "MP")!;
    const groups = createDepartureGroups({
      resposta: [{ stop_id: "MP", cais: "M28O", comboio: "1B", tempoChegada1: 89, destino: "45" }],
    }, station, network);

    const liveGroup = groups.find((group) => group.source === "live")!;
    expect(liveGroup.line).toBe("Amarela");
    expect(liveGroup.destination).toBe("Campo Grande");
    expect(liveGroup.directionKey).toBe("Amarela toward-start");
    expect(liveGroup.trains[0].directionDestinationCode).toBe("OD");
    expect(liveMapTrainId(liveGroup.trains[0], station, network)).toBe("Amarela|toward-start|OD|1B");
  });

  it("junta um comboio que termina no Colégio Militar ao sentido da Reboleira", () => {
    const network = getNetworkById("lisbon");
    const station = network.stations.find((item) => item.code === "AV")!;
    const payload = { resposta: [{ stop_id: "AV", comboio: "1A", tempoChegada1: 60, destino: "36" }] };

    const groups = createDepartureGroups(payload, station, network, SERVICE_HOURS_INSTANT);

    expect(groups.map(({ directionKey, destination, source }) => ({ directionKey, destination, source }))).toEqual([
      { directionKey: "Azul toward-start", destination: "Colégio Militar / Luz", source: "live" },
      { directionKey: "Azul toward-end", destination: "Santa Apolónia", source: "estimated" },
    ]);
  });

  it("não cria um sentido impossível numa estação terminal", () => {
    withServiceHoursClock(() => {
      for (const networkId of ["lisbon", "porto"] as const) {
        const network = getNetworkById(networkId);
        for (const [line, route] of Object.entries(network.lineRoutes)) {
          const firstStation = network.stations.find((station) => station.code === route[0])!;
          const groups = createDepartureGroups([], firstStation, network);
          const lineGroups = groups.filter((group) => group.line === line);
          expect(lineGroups).toHaveLength(1);
        }
      }
    });
  });

  it("calcula os cartões necessários sem reservar sentidos impossíveis", () => {
    const network = getNetworkById("lisbon");
    const aeroporto = network.stations.find((station) => station.name === "Aeroporto")!;
    const alameda = network.stations.find((station) => station.name === "Alameda")!;

    expect(expectedDepartureGroupCount(aeroporto, network)).toBe(1);
    expect(expectedDepartureGroupCount(alameda, network)).toBe(4);
  });

  it("calcula estimativas pela hora local de Lisboa durante todo o ano", () => {
    withProcessTimezone("UTC", () => {
      const network = getNetworkById("porto");
      const station = network.stations[0];
      const winterGroups = createDepartureGroups(
        [],
        station,
        network,
        new Date("2026-01-15T06:30:00.000Z"),
      );
      const equivalentLisbonTimes = [
        new Date("2026-03-29T05:30:00.000Z"),
        new Date("2026-07-15T05:30:00.000Z"),
        new Date("2026-10-25T06:30:00.000Z"),
      ];

      for (const lisbonTime of equivalentLisbonTimes) {
        expect(createDepartureGroups([], station, network, lisbonTime)).toEqual(winterGroups);
      }
    });
  });

  it("mantém o fecho do serviço alinhado com a hora local de Lisboa", () => {
    withProcessTimezone("UTC", () => {
      const network = getNetworkById("porto");
      const station = network.stations[0];
      const winterGroups = createDepartureGroups(
        [],
        station,
        network,
        new Date("2026-01-16T01:04:00.000Z"),
      );
      const summerGroups = createDepartureGroups(
        [],
        station,
        network,
        new Date("2026-07-16T00:04:00.000Z"),
      );

      expect(summerGroups).toEqual(winterGroups);
    });
  });
});

describe("estimativas pelo horário de Lisboa", () => {
  const network = getNetworkById("lisbon");
  const station = network.stations.find((item) => item.code === "MP")!;
  // Às 10:00, o primeiro comboio no sentido de Odivelas fica no Campo Grande.
  const morning = new Date("2026-01-15T10:00:00Z");

  it("mostra o destino real de um comboio que fica a meio, no sentido do terminal", () => {
    const groups = createDepartureGroups([], station, network, morning);
    const group = groups.find((item) => item.directionKey === "Amarela toward-start")!;

    expect(group).toMatchObject({ destination: "Campo Grande / Odivelas", source: "estimated" });
    expect(group.trains.map((train) => [train.destinationCode, train.directionDestinationCode, train.seconds]))
      .toEqual([["CG", "OD", 45], ["OD", "OD", 105], ["CG", "OD", 465]]);
  });

  it("dá as três esperas seguintes que chegam ao fim do troço", () => {
    const query = { line: "Amarela", station, destinationCode: "OD", network, now: morning };

    expect(estimateWaitSeconds({ ...query, segmentEndCode: "CG" })).toEqual([45, 105, 465]);
    expect(estimateWaitSeconds({ ...query, segmentEndCode: "OD" })).toEqual([105, 525, 945]);
  });
});

describe("esperas por horário", () => {
  // Meio-dia, antes da abertura, perto do fecho e com o metro fechado.
  const instants = ["12:00", "06:20", "00:55", "03:00"].map((time) => new Date(`2026-01-15T${time}:00Z`));

  it.each(["lisbon", "porto"] as const)("coincidem com os tempos da página da estação (%s)", (networkId) => {
    const network = getNetworkById(networkId);

    for (const now of instants) {
      for (const station of network.stations) {
        const groups = createDepartureGroups([], station, network, now);

        for (const line of station.lines) {
          for (const terminal of network.lineTerminals[line]) {
            const group = groups.find((candidate) => (
              candidate.line === line && candidate.trains[0].directionDestinationCode === terminal
            ));
            const stationPageWaits = group?.trains.map((train) => train.seconds) ?? [];

            expect(estimateWaitSeconds({ line, station, destinationCode: terminal, network, now })).toEqual(stationPageWaits);
          }
        }
      }
    }
  });
});

describe("metro fechado numa estação", () => {
  it.each([
    ["lisbon", "Baixa-Chiado"],
    ["porto", "Campanha"],
  ] as const)("só fecha sem comboios de nenhuma linha ou antes da abertura (%s)", (networkId, stationName) => {
    const network = getNetworkById(networkId);
    const station = network.stations.find((item) => item.name === stationName)!;
    const closed = ["01:00", "02:30", "03:00", "06:29", "06:30"]
      .map((time) => isMetroClosed(station, network, new Date(`2026-01-15T${time}:00Z`)));

    expect(closed).toEqual([false, true, true, true, false]);
  });
});

describe("horário de serviço com margem", () => {
  it.each([
    ["06:59:00", false],
    ["07:00:00", true],
    ["00:35:00", true],
    ["00:36:00", false],
    ["03:00:00", false],
  ])("às %s está dentro do serviço: %s", (time, expected) => {
    // Em janeiro, a hora de Lisboa é igual à UTC.
    expect(isWithinServiceHours(new Date(`2026-01-15T${time}Z`), 30)).toBe(expected);
  });

  it("usa a hora de Lisboa no verão", () => {
    expect(isWithinServiceHours(new Date("2026-07-15T06:00:00Z"), 30)).toBe(true);
    expect(isWithinServiceHours(new Date("2026-07-15T05:59:00Z"), 30)).toBe(false);
  });
});

describe("respostas inválidas de tempos", () => {
  const network = getNetworkById("lisbon");
  const station = network.stations.find((item) => item.code === "MP")!;
  const record = { stop_id: "MP", destino: "45" };

  it.each([
    ["texto bruto", { raw: "<html></html>" }],
    ["texto em resposta", { resposta: "Serviço encerrado" }],
    ["um objeto em resposta", { resposta: { "45": [{ tempoChegada1: 90 }] } }],
    ["um registo vazio", { resposta: [{}] }],
    ["\"--\"", { resposta: [{ ...record, tempoChegada1: "--" }] }],
    ["texto vazio", { resposta: [{ ...record, tempoChegada1: "" }] }],
    ["um tempo antigo ilegível", { resposta: [{ ...record, tempoEspera: "--" }] }],
  ])("mostra só estimativas com %s", (_description, payload) => {
    const departures = createDepartureGroups(payload, station, network, SERVICE_HOURS_INSTANT)
      .flatMap((group) => group.trains);

    expect(departures).not.toEqual([]);
    expect(departures.filter((departure) => departure.source !== "estimated")).toEqual([]);
  });

  it("não mostra partidas, nem estimadas, com a circulação encerrada", () => {
    const closed = { resposta: [], isClosed: true };

    expect(createDepartureGroups(closed, station, network, SERVICE_HOURS_INSTANT)).toEqual([]);
  });

  it("mantém o formato antigo com minutos legíveis", () => {
    const groups = createDepartureGroups(
      { resposta: [{ ...record, tempoEspera: "3 min" }] },
      station,
      network,
      SERVICE_HOURS_INSTANT,
    );

    expect(groups.find((group) => group.source === "live")?.trains[0].minutes).toBe(3);
  });
});
