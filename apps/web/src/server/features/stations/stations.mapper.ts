import { isWaitingPayload, type WaitingPayload } from "@/app/lib/metro/waiting";
import { isRecord } from "@/app/lib/records";
import { normalizeText } from "@/app/lib/text";
import { createInvalidMetroResponseError } from "@/server/shared/metro-api/metro-api.client";

// Só a frase conhecida fecha o metro: um texto parecido é desconhecido e continua a ser uma falha.
const CLOSED_METRO_MESSAGES = ["circulacao encerrada", "circulacao encerrada."];

export function isClosedMetroResponse(response: unknown): boolean {
  if (!isRecord(response) || typeof response.resposta !== "string") return false;

  return CLOSED_METRO_MESSAGES.includes(normalizeText(response.resposta).trim());
}

export function mapWaitingResponse(response: unknown): WaitingPayload {
  if (isClosedMetroResponse(response)) return { resposta: [], isClosed: true };
  if (!isWaitingPayload(response)) throw createInvalidMetroResponseError();

  return response;
}
