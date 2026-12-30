import type { Metadata } from "next";
import Link from "next/link";
import type { ServiceStatus } from "@/app/lib/service-status.types";
import { STATUS_LABELS } from "@/app/status/lib/presentation";
import { ServiceStatusDashboard } from "@/app/status/ui/ServiceStatusDashboard";
import "@/app/status/page.css";

export const metadata: Metadata = {
  title: "Estado das fontes de dados",
  description: "Vê se o MetroLiveTime está a conseguir obter os dados do Metro de Lisboa, com o histórico de 90 dias.",
};

const LEGEND_STATUSES: ServiceStatus[] = ["operational", "degraded", "outage", "no_data"];

export default function ServiceStatusPage() {
  return (
    <main className="shell service-status">
      <section className="results visible">
        <div className="section-heading">
          <p className="eyebrow">Metro de Lisboa</p>
          <h1>Estado das fontes de dados</h1>
        </div>

        <div className="service-status__intro">
          <p className="service-status__text">
            Esta página mostra se o MetroLiveTime consegue obter os dados do Metro de Lisboa. Não mostra o estado
            da circulação.
          </p>
          <Link href="/lisboa/linhas">Ver interrupções nas linhas</Link>
          <p className="service-status__text">
            A verificação deteta fontes em baixo ou com dados antigos. Não deteta tempos de espera errados. A
            disponibilidade só desconta o tempo em que a fonte esteve em baixo. O Metro do Porto não aparece porque
            usa apenas horários.
          </p>
        </div>

        <ServiceStatusDashboard />

        <ul className="service-status__legend" aria-label="Legenda dos estados">
          {LEGEND_STATUSES.map((status) => (
            <li key={status}>
              <span className="service-status__swatch" data-status={status} aria-hidden="true">
                <span />
              </span>
              {STATUS_LABELS[status]}
            </li>
          ))}
        </ul>

        <Link href="/">Voltar ao MetroLiveTime</Link>
      </section>
    </main>
  );
}
