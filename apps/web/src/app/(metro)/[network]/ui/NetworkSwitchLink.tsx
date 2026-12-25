import Link from "next/link";
import type { NetworkConfig } from "@/app/lib/metro/types";

export function NetworkSwitchLink({ network }: { network: NetworkConfig }) {
  return (
    <Link
      className="network-switch"
      href="/"
      aria-label={`Rede atual: ${network.shortLabel} · Mudar de metro`}
      title="Mudar de metro"
    >
      <svg
        className="network-switch__icon"
        viewBox="0 0 24 24"
        aria-hidden="true"
      >
        <path d="m7 7-3 3 3 3" />
        <path d="M4 10h12a4 4 0 0 1 4 4" />
        <path d="m17 17 3-3-3-3" />
      </svg>
      <span>{network.shortLabel} · Mudar</span>
    </Link>
  );
}
