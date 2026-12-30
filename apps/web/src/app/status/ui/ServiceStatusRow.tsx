import type { ServiceDay, ServiceSummary } from "@/app/lib/service-status.types";
import {
  describeHistory,
  formatDay,
  formatUptime,
  SERVICE_NAMES,
  STATUS_LABELS,
} from "@/app/status/lib/presentation";

export function ServiceStatusRow({ service }: { service: ServiceSummary }) {
  const { id, status, uptimePercentage, days } = service;

  return (
    <li className="service-status__service">
      <div className="service-status__header">
        <h3>{SERVICE_NAMES[id]}</h3>
        <p className="service-status__state" data-status={status}>
          <span className="service-status__dot" aria-hidden="true" />
          {STATUS_LABELS[status]}
        </p>
      </div>
      <p className="service-status__text">
        {uptimePercentage === null
          ? "Disponibilidade: sem dados"
          : `${formatUptime(uptimePercentage)} de disponibilidade`}
      </p>
      {days.length > 0
        ? <ServiceHistory days={days} />
        : <p className="service-status__text">Ainda não há histórico.</p>}
    </li>
  );
}

function ServiceHistory({ days }: { days: ServiceDay[] }) {
  return (
    <div>
      <div className="service-status__bars" role="img" aria-label={describeHistory(days)}>
        {days.map((day) => <span key={day.date} data-status={day.status} />)}
      </div>
      <p className="service-status__range">
        <span>{formatDay(days[0].date)}</span>
        <span>{formatDay(days[days.length - 1].date)}</span>
      </p>
    </div>
  );
}
