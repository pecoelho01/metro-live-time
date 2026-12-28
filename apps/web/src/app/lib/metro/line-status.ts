import { isRecord } from "@/app/lib/records";

const LINE_STATUS_KEYS = ["azul", "amarela", "verde", "vermelha"];

export interface LineStatusPayload {
  resposta: Record<string, unknown>;
  [key: string]: unknown;
}

export function hasStatusText(value: unknown): value is string {
  return typeof value === "string" && value.trim() !== "";
}

/** Basta uma linha com estado; as restantes são apresentadas sem dados. */
export function isLineStatusPayload(value: unknown): value is LineStatusPayload {
  if (!isRecord(value) || !isRecord(value.resposta)) return false;

  const statusByLine = value.resposta;
  return LINE_STATUS_KEYS.some((key) => hasStatusText(statusByLine[key]));
}
