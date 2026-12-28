import * as z from "zod/v4";

const MAXIMUM_STATION_TEXT_LENGTH = 100;
const MAXIMUM_LINE_TEXT_LENGTH = 30;
export const MAXIMUM_STATION_MATCHES = 20;

const networkSchema = z.enum(["lisboa", "porto"]);
const sourceSchema = z.enum(["live", "estimated"]);
const checkedAtSchema = z.iso.datetime();
const warningsSchema = z.array(z.string());

function textParameter(maximumLength: number, description: string) {
  return z.string().trim().min(1).max(maximumLength).describe(description);
}

const networkParameter = networkSchema.optional().describe('Rede: "lisboa" ou "porto".');
const lineParameter = textParameter(
  MAXIMUM_LINE_TEXT_LENGTH,
  'Linha, por exemplo "Azul" (Lisboa) ou "D" (Porto).',
).optional();

const stationSchema = z.object({ code: z.string(), name: z.string(), network: networkSchema });

export const searchStationsInputSchema = z.object({
  query: textParameter(MAXIMUM_STATION_TEXT_LENGTH, "Nome, parte do nome ou código da estação."),
  network: networkParameter,
});

const stationMatchSchema = stationSchema.extend({ lines: z.array(z.string()) });

export const searchStationsOutputSchema = z.object({
  stations: z.array(stationMatchSchema).max(MAXIMUM_STATION_MATCHES),
});

export const getStationTimesInputSchema = z.object({
  station: textParameter(MAXIMUM_STATION_TEXT_LENGTH, "Nome completo ou código da estação."),
  network: networkParameter,
  line: lineParameter,
});

const trainSchema = z.object({
  destination: z.string(),
  waitSeconds: z.number().int().nonnegative().nullable(),
  wait: z.string(),
});

const directionSchema = z.object({
  line: z.string(),
  destination: z.string(),
  source: sourceSchema,
  trains: z.array(trainSchema),
});

export const getStationTimesOutputSchema = z.object({
  station: stationSchema,
  checkedAt: checkedAtSchema,
  directions: z.array(directionSchema),
  warnings: warningsSchema,
});

export const getLineStatsInputSchema = z.object({ line: lineParameter, network: networkParameter });

const interruptionCountsSchema = z.object({
  last24Hours: z.number().int().nonnegative(),
  last7Days: z.number().int().nonnegative(),
  last30Days: z.number().int().nonnegative(),
});

const lineStatsSchema = z.object({
  line: z.string(),
  status: z.string().nullable(),
  interruptions: interruptionCountsSchema.nullable(),
});

export const getLineStatsOutputSchema = z.object({
  network: networkSchema,
  checkedAt: checkedAtSchema,
  lines: z.array(lineStatsSchema),
  warnings: warningsSchema,
});

export type SearchStationsInput = z.infer<typeof searchStationsInputSchema>;
export type SearchStationsOutput = z.infer<typeof searchStationsOutputSchema>;
export type StationMatch = z.infer<typeof stationMatchSchema>;
export type GetStationTimesInput = z.infer<typeof getStationTimesInputSchema>;
export type GetStationTimesOutput = z.infer<typeof getStationTimesOutputSchema>;
export type Direction = z.infer<typeof directionSchema>;
export type GetLineStatsInput = z.infer<typeof getLineStatsInputSchema>;
export type GetLineStatsOutput = z.infer<typeof getLineStatsOutputSchema>;
export type LineStats = z.infer<typeof lineStatsSchema>;
