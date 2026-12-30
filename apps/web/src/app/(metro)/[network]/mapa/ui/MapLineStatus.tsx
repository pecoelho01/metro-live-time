"use client";

import { mapLineNotices } from "@/app/(metro)/[network]/mapa/lib/map-line-notices";
import { useNetworkStatus } from "@/app/(metro)/[network]/ui/NetworkStatusProvider";

export function MapLineStatus() {
  const notices = mapLineNotices(useNetworkStatus());

  // A região fica sempre no DOM, para os leitores de ecrã anunciarem os avisos que apareçam depois.
  return (
    <div className="network-map__line-status" role="status">
      {notices.length > 0 ? (
        <ul className="network-map__line-notices">
          {notices.map(({ title, detail }) => (
            <li key={title}>
              <strong>{title}</strong>
              {detail ? <span>{detail}</span> : null}
            </li>
          ))}
        </ul>
      ) : null}
    </div>
  );
}
