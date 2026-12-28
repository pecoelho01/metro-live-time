import { hasStatusText, isLineStatusPayload } from "@/app/lib/metro/line-status";
import { normalizeText } from "@/app/lib/text";

export interface LineStatus {
  line: string;
  value: string;
}

export function isLineOperational(value: unknown): boolean {
  return String(value ?? "").trim().toLowerCase() === "ok";
}

export function isLineInterrupted(value: unknown): boolean {
  return /interromp|interrup|suspend|parad|sem circul|encerr|fora de servico/.test(
    normalizeText(value),
  );
}

/** Uma linha sem estado não é uma perturbação: não há dados sobre ela. */
export function isLineDisrupted(value: string): boolean {
  return hasStatusText(value) && !isLineOperational(value);
}

export function formatLineStatus(value: unknown): string {
  const text = String(value || "").trim();
  if (!text) return "Sem dados";
  const normalized = normalizeText(text);

  if (normalized === "ok") return "Operacional";
  if (isLineInterrupted(value)) return "Circulação interrompida";
  if (/condicion|atras|perturb|problema/.test(normalized)) return "Circulação com atrasos";
  return text;
}

export function formatLineReason(value: unknown): string {
  const text = String(value ?? "").trim();
  if (!text || isLineOperational(text) || text === formatLineStatus(text)) return "";
  return text;
}

export function parseLisbonStatus(payload: unknown): LineStatus[] {
  if (!isLineStatusPayload(payload)) throw new Error("Resposta de estado inválida.");

  const statusByLine = payload.resposta;
  return ["Azul", "Amarela", "Verde", "Vermelha"].map((line) => {
    const status = statusByLine[line.toLowerCase()];
    return { line, value: hasStatusText(status) ? status : "" };
  });
}
