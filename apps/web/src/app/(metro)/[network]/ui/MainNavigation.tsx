"use client";

import type { Route } from "next";
import Image from "next/image";
import { useCallback, useLayoutEffect, useState } from "react";
import Link, { useLinkStatus } from "next/link";
import { usePathname } from "next/navigation";
import { ThemeToggle } from "@/app/ui/ThemeToggle";
import { GlassRefraction } from "@/app/(metro)/[network]/ui/GlassRefraction";
import { NetworkSwitchLink } from "@/app/(metro)/[network]/ui/NetworkSwitchLink";
import { SettingsLink } from "@/app/(metro)/[network]/ui/SettingsLink";
import type { NetworkConfig } from "@/app/lib/metro/types";

const navigation = [
  { segment: "", label: "Início", icon: "home" },
  { segment: "viagem", label: "Viagem", icon: "journey" },
  { segment: "linhas", label: "Linhas", icon: "lines" },
  { segment: "mapa", label: "Mapa", icon: "map" },
  { segment: "sobre", label: "Sobre", icon: "about" },
] as const;

type NavigationIconName = (typeof navigation)[number]["icon"];

function NavigationIcon({ name }: { name: NavigationIconName }) {
  const paths = {
    home: (
      <>
        <path d="M4 10.5 12 4l8 6.5" />
        <path d="M6.5 9.5V20h11V9.5" />
        <path d="M10 20v-5h4v5" />
      </>
    ),
    journey: (
      <>
        <path d="M6 19c3.8-5.2 8.2-8.8 12-14" />
        <circle cx="6" cy="19" r="2" />
        <circle cx="18" cy="5" r="2" />
        <path d="M8.2 16.2h4.3" />
        <path d="M11.5 11.8h4.3" />
      </>
    ),
    lines: (
      <>
        <path d="M5 7h14" />
        <path d="M5 12h14" />
        <path d="M5 17h14" />
        <circle cx="8" cy="7" r="1.5" />
        <circle cx="16" cy="12" r="1.5" />
        <circle cx="11" cy="17" r="1.5" />
      </>
    ),
    map: (
      <>
        <path d="M4 6.5 9 4l6 2.5 5-2.5v13.5L15 20l-6-2.5L4 20Z" />
        <path d="M9 4v13.5" />
        <path d="M15 6.5V20" />
      </>
    ),
    about: (
      <>
        <circle cx="12" cy="12" r="8" />
        <path d="M12 11v5" />
        <path d="M12 8h.01" />
      </>
    ),
  } satisfies Record<NavigationIconName, React.ReactNode>;

  return (
    <svg
      className="menu-icon"
      viewBox="0 0 24 24"
      aria-hidden="true"
    >
      {paths[name]}
    </svg>
  );
}

type PendingChangeHandler = (href: string, pending: boolean) => void;

/**
 * Só um descendente do Link conhece o estado da navegação (useLinkStatus). Este componente comunica-o à
 * barra antes da pintura, para o item tocado ficar destacado logo, sem esperar que o pathname mude.
 */
function NavigationLinkStatus({ href, onPendingChange }: { href: string; onPendingChange: PendingChangeHandler }) {
  const { pending } = useLinkStatus();

  useLayoutEffect(() => {
    onPendingChange(href, pending);
  }, [href, pending, onPendingChange]);

  return null;
}

/** Um link que deixa de estar pendente só limpa o estado se ainda for ele o item pendente. */
function nextPendingHref(currentHref: string | null, href: string, pending: boolean) {
  if (pending) return href;
  return currentHref === href ? null : currentHref;
}

export function MainNavigation({ network }: { network: NetworkConfig }) {
  const pathname = usePathname() || "";
  const [pendingHref, setPendingHref] = useState<string | null>(null);
  const handlePendingChange = useCallback<PendingChangeHandler>((href, pending) => {
    setPendingHref((currentHref) => nextPendingHref(currentHref, href, pending));
  }, []);

  return (
    <nav className="main-menu" aria-label="Menu principal">
      <GlassRefraction />
      <Link
        className="main-menu__brand"
        href={`/${network.slug}` as Route}
        aria-label={`MetroLiveTime — ${network.shortLabel}`}
        title={`MetroLiveTime — ${network.shortLabel}`}
      >
        <Image
          className="main-menu__logo"
          src="/assets/favicon.svg"
          alt=""
          width={44}
          height={44}
          priority
        />
      </Link>

      <div className="main-menu__links">
        {navigation.map((item) => {
          const suffix = item.segment ? `/${item.segment}` : "";
          const href = `/${network.slug}${suffix}`;
          const isCurrentPage = item.segment
            ? pathname === href || pathname.startsWith(`${href}/`)
            : pathname === href || pathname.startsWith(`${href}/estacoes/`);
          // Durante uma navegação pendente, só o item tocado fica destacado; aria-current segue a página real.
          const highlighted = pendingHref ? pendingHref === href : isCurrentPage;

          return (
            <Link
              key={item.segment || "home"}
              className={`menu-item${highlighted ? " active" : ""}`}
              href={href as Route}
              aria-label={item.label}
              aria-current={isCurrentPage ? "page" : undefined}
              title={item.label}
            >
              <NavigationIcon name={item.icon} />
              <NavigationLinkStatus href={href} onPendingChange={handlePendingChange} />
            </Link>
          );
        })}
      </div>

      <div className="main-menu__meta">
        <NetworkSwitchLink network={network} />
        <span className="main-menu__live">
          <span aria-hidden="true" />
          Ao vivo
        </span>
        <SettingsLink network={network} />
        <ThemeToggle />
      </div>
    </nav>
  );
}
