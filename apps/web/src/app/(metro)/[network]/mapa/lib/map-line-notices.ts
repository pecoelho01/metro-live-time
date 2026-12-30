import {
  formatLineStatus,
  isLineInterrupted,
  isLineOperational,
  type LineStatus,
} from "@/app/(metro)/[network]/lib/status-utils";
import { hasStatusText } from "@/app/lib/metro/line-status";

export interface MapLineNotice {
  title: string;
  detail?: string;
}

const lineNameList = new Intl.ListFormat("pt-PT");

/** Avisos sobre o estado das linhas a mostrar no mapa; sem avisos quando a circulação é normal. */
export function mapLineNotices({ lines, loading, error }: {
  lines: LineStatus[];
  loading: boolean;
  error: boolean;
}): MapLineNotice[] {
  if (lines.length === 0) {
    if (loading) return [];
    return [{ title: "Estado das linhas desconhecido", detail: "Não foi possível consultar o estado atual." }];
  }

  const groupNotices = lineGroupNotices(lines);
  if (!error) return groupNotices;

  if (groupNotices.length === 0) {
    const detail = "No último estado conhecido não havia perturbações.";
    return [{ title: "Estado das linhas por atualizar", detail }];
  }
  return [{ title: "Último estado conhecido das linhas" }, ...groupNotices];
}

/** Um aviso por estado, com as linhas que o partilham: interrompidas, outras perturbações e desconhecidas. */
function lineGroupNotices(lines: LineStatus[]): MapLineNotice[] {
  const linesToReport = lines
    .filter(({ value }) => !isLineOperational(value))
    .sort((firstLine, secondLine) => severityRank(firstLine.value) - severityRank(secondLine.value));
  const lineNamesByTitle = new Map<string, string[]>();

  for (const { line, value } of linesToReport) {
    const title = hasStatusText(value) ? formatLineStatus(value) : "Estado desconhecido";
    lineNamesByTitle.set(title, [...(lineNamesByTitle.get(title) ?? []), line]);
  }

  return Array.from(lineNamesByTitle, ([title, lineNames]) => ({ title, detail: formatLineNames(lineNames) }));
}

function severityRank(value: string): number {
  if (!hasStatusText(value)) return 2;
  return isLineInterrupted(value) ? 0 : 1;
}

function formatLineNames(lineNames: string[]): string {
  const prefix = lineNames.length === 1 ? "Linha" : "Linhas";
  return `${prefix} ${lineNameList.format(lineNames)}`;
}
