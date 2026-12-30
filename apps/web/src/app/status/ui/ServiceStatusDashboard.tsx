"use client";

import { useState } from "react";
import type { ServiceStatusPayload } from "@/app/lib/service-status.types";
import { useServiceStatus } from "@/app/status/hooks/useServiceStatus";
import { formatDateTime, OVERALL_STATUS_LABELS, SERVICE_IDS } from "@/app/status/lib/presentation";
import { IncidentList } from "@/app/status/ui/IncidentList";
import { ServiceStatusRow } from "@/app/status/ui/ServiceStatusRow";
import { RefreshButton } from "@/app/ui/RefreshButton";

export function ServiceStatusDashboard() {
  const { payload, loading, error, refresh } = useServiceStatus();
  // Depois do primeiro carregamento, só a atualização pedida pela pessoa mostra progresso no botão.
  const [refreshing, setRefreshing] = useState(false);

  async function handleRefresh() {
    setRefreshing(true);
    await refresh();
    setRefreshing(false);
  }

  return (
    <div className="service-status__dashboard">
      {/* A região existe sempre, para os leitores de ecrã anunciarem o aviso quando ele aparece. */}
      <div role="status">
        {loading ? <p className="service-status__text">A consultar o estado das fontes…</p> : null}
        {error ? (
          <p className="notice">
            {payload
              ? "Não foi possível atualizar. Este é o último estado conhecido."
              : "Não foi possível consultar o estado das fontes de dados."}
          </p>
        ) : null}
      </div>

      <div className="service-status__summary">
        {payload ? <OverallStatus payload={payload} /> : null}
        <RefreshButton loading={loading || refreshing} onRefresh={() => void handleRefresh()} />
      </div>

      {payload ? <ServiceDetails payload={payload} /> : null}
    </div>
  );
}

function OverallStatus({ payload }: { payload: ServiceStatusPayload }) {
  const { status, checkedAt } = payload;

  return (
    <div>
      <h2 className="service-status__state" data-status={status}>
        <span className="service-status__dot" aria-hidden="true" />
        {OVERALL_STATUS_LABELS[status]}
      </h2>
      <p className="service-status__text">
        {checkedAt ? (
          <>Última verificação: <time dateTime={checkedAt}>{formatDateTime(checkedAt)}</time></>
        ) : "Ainda não há medições. O histórico aparece depois da primeira verificação."}
      </p>
    </div>
  );
}

function ServiceDetails({ payload }: { payload: ServiceStatusPayload }) {
  const services = SERVICE_IDS.flatMap((serviceId) => payload.services.filter(({ id }) => id === serviceId));

  return (
    <>
      <ul className="service-status__services">
        {services.map((service) => <ServiceStatusRow key={service.id} service={service} />)}
      </ul>
      <IncidentList incidents={payload.incidents} checkedAt={payload.checkedAt} />
    </>
  );
}
