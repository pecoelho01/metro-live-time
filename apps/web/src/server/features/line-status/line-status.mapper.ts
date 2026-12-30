import { hasStatusText, isLineStatusPayload, type LineStatusPayload } from "@/app/lib/metro/line-status";
import { createInvalidMetroResponseError } from "@/server/shared/metro-api/metro-api.client";

const LINE_KEYS = ["azul", "amarela", "verde", "vermelha"];

/** Converte a resposta de `estadoLinha/todos` para o formato da fonte principal, só com o estado de cada linha. */
export function mapAlternativeLineStatus(payload: unknown): LineStatusPayload {
  if (!isLineStatusPayload(payload)) throw createInvalidMetroResponseError();

  const reportedKeys = LINE_KEYS.filter((key) => hasStatusText(payload.resposta[key]));
  const statusByLine = Object.fromEntries(reportedKeys.map((key) => [key, payload.resposta[key]]));
  return { resposta: statusByLine, codigo: "200" };
}
