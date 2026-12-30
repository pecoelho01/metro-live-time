import type { ServiceIncident, ServiceStatusPayload } from "@/app/lib/service-status.types";
import { formatDateTime, SERVICE_NAMES, sortIncidents, STATUS_LABELS } from "@/app/status/lib/presentation";

export function IncidentList({ incidents, checkedAt }: {
  incidents: ServiceIncident[];
  checkedAt: ServiceStatusPayload["checkedAt"];
}) {
  return (
    <section className="service-status__incidents">
      <h2>Incidentes recentes</h2>
      {incidents.length > 0 ? (
        <ul>
          {sortIncidents(incidents).map((incident) => <IncidentItem key={incident.id} incident={incident} />)}
        </ul>
      ) : (
        <p className="service-status__text">
          {checkedAt ? "Sem incidentes registados." : "Ainda não há histórico de incidentes."}
        </p>
      )}
    </section>
  );
}

function IncidentItem({ incident }: { incident: ServiceIncident }) {
  const { serviceId, status, startedAt, endedAt } = incident;

  return (
    <li>
      <div className="service-status__header">
        <h3>{SERVICE_NAMES[serviceId]}</h3>
        <p className="service-status__state" data-status={status}>
          <span className="service-status__dot" aria-hidden="true" />
          {STATUS_LABELS[status]}
        </p>
      </div>
      <p className="service-status__text">
        Início: <time dateTime={startedAt}>{formatDateTime(startedAt)}</time>
      </p>
      <p className="service-status__text">
        {endedAt ? <>Fim: <time dateTime={endedAt}>{formatDateTime(endedAt)}</time></> : "Em curso"}
      </p>
    </li>
  );
}
