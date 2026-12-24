"use client";

import type { Route } from "next";
import Image from "next/image";
import {
  type CSSProperties,
  type MouseEvent,
  type PointerEvent,
  useCallback,
  useLayoutEffect,
  useRef,
  useState,
} from "react";
import Link, { useLinkStatus } from "next/link";
import { usePathname } from "next/navigation";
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

/** Deslocação horizontal a partir da qual o gesto deixa de ser um toque e passa a arrastar a cápsula. */
const DRAG_THRESHOLD_PX = 8;
/** Tempo de resposta da cápsula ao ponteiro: suaviza o movimento sem se notar atraso. */
const FOLLOW_TIME_MS = 28;
/** Tempo de resposta do esticar, mais lento para a forma não tremer com a velocidade. */
const STRETCH_TIME_MS = 70;
/** Esticar por cada item percorrido por milissegundo, e o seu máximo. */
const STRETCH_PER_SPEED = 14;
const MAX_STRETCH = 0.16;
const FRAME_MS = 1000 / 60;

type DragSession = {
  pointerId: number;
  startX: number;
  container: HTMLDivElement;
  links: HTMLAnchorElement[];
  firstCenterX: number;
  /** Distância entre os centros de dois itens seguidos. */
  itemStep: number;
  isDragging: boolean;
  /** Posições em número de itens, com casas decimais entre dois itens. */
  pointerPosition: number;
  indicatorPosition: number;
  stretch: number;
  lastFrameAt: number;
};

function centerXOf(element: Element) {
  const { left, width } = element.getBoundingClientRect();
  return left + width / 2;
}

/** Posição de um ponto do ecrã na barra, em número de itens e sem sair dela. */
function positionAt(x: number, { firstCenterX, itemStep, links }: Pick<DragSession, "firstCenterX" | "itemStep" | "links">) {
  return Math.min(Math.max((x - firstCenterX) / itemStep, 0), links.length - 1);
}

function startDragSession(event: PointerEvent<HTMLDivElement>): DragSession {
  const container = event.currentTarget;
  const links = Array.from(container.querySelectorAll("a"));
  const firstCenterX = centerXOf(links[0]);
  const geometry = { links, firstCenterX, itemStep: centerXOf(links[1]) - firstCenterX };
  const pointerPosition = positionAt(event.clientX, geometry);
  // A cápsula parte de onde está no ecrã, mesmo a meio de uma animação; se não se vê, aparece no ponteiro.
  const visibleIndicator = container.querySelector(".main-menu__indicator.visible");

  return {
    ...geometry,
    pointerId: event.pointerId,
    startX: event.clientX,
    container,
    isDragging: false,
    pointerPosition,
    indicatorPosition: visibleIndicator ? positionAt(centerXOf(visibleIndicator), geometry) : pointerPosition,
    stretch: 0,
    lastFrameAt: 0,
  };
}

/** Parte do caminho até ao alvo percorrida em `elapsedMs`; dá o mesmo movimento a 60 e a 120 Hz. */
function easingShare(elapsedMs: number, responseTimeMs: number) {
  return 1 - Math.exp(-elapsedMs / responseTimeMs);
}

function advanceIndicator(session: DragSession, now: number) {
  const elapsedMs = session.lastFrameAt ? Math.max(now - session.lastFrameAt, 1) : FRAME_MS;
  const step = (session.pointerPosition - session.indicatorPosition) * easingShare(elapsedMs, FOLLOW_TIME_MS);
  const targetStretch = Math.min((Math.abs(step) / elapsedMs) * STRETCH_PER_SPEED, MAX_STRETCH);

  session.lastFrameAt = now;
  session.indicatorPosition += step;
  session.stretch += (targetStretch - session.stretch) * easingShare(elapsedMs, STRETCH_TIME_MS);
  session.container.style.setProperty("--indicator-drag-index", session.indicatorPosition.toFixed(4));
  session.container.style.setProperty("--indicator-stretch", session.stretch.toFixed(4));
}

/**
 * Deslizar ao longo da barra leva a cápsula atrás do ponteiro; ao largar, abre a secção por baixo dela.
 * O movimento é escrito diretamente no CSS a cada fotograma, sem renderizar a barra. Ao largar, passa a ser
 * uma transição CSS, que continua fluida enquanto a página nova é desenhada.
 */
function useSlideNavigation(highlightedIndex: number) {
  const [isDragging, setIsDragging] = useState(false);
  const sessionRef = useRef<DragSession | null>(null);
  const shouldIgnoreClickRef = useRef(false);

  function followPointer(session: DragSession) {
    function drawFrame(now: number) {
      if (sessionRef.current !== session || !session.container.isConnected) return;
      advanceIndicator(session, now);
      requestAnimationFrame(drawFrame);
    }

    requestAnimationFrame(drawFrame);
  }

  function endDrag() {
    sessionRef.current = null;
    setIsDragging(false);
  }

  function handlePointerDown(event: PointerEvent<HTMLDivElement>) {
    if (!event.isPrimary || event.button !== 0) return;
    sessionRef.current = startDragSession(event);
  }

  function handlePointerMove(event: PointerEvent<HTMLDivElement>) {
    const session = sessionRef.current;
    if (!session || session.pointerId !== event.pointerId) return;
    // O rato foi largado fora da barra antes de o arrasto começar.
    if (event.buttons === 0) return endDrag();

    session.pointerPosition = positionAt(event.clientX, session);
    if (session.isDragging || Math.abs(event.clientX - session.startX) < DRAG_THRESHOLD_PX) return;

    session.isDragging = true;
    session.container.setPointerCapture(event.pointerId);
    // Antes do primeiro fotograma, a cápsula já tem de estar na posição de partida.
    session.container.style.setProperty("--indicator-drag-index", session.indicatorPosition.toFixed(4));
    session.container.style.setProperty("--indicator-stretch", "0");
    setIsDragging(true);
    followPointer(session);
  }

  function handlePointerUp(event: PointerEvent<HTMLDivElement>) {
    const session = sessionRef.current;
    if (!session || session.pointerId !== event.pointerId) return;

    endDrag();
    if (!session.isDragging) return;
    const targetIndex = Math.round(session.pointerPosition);
    // O clique no próprio link mantém o prefetch e o destaque imediato de uma navegação por toque.
    if (targetIndex !== highlightedIndex) session.links[targetIndex].click();

    // O browser pode ainda gerar um clique no fim do arrasto, logo a seguir a este evento.
    shouldIgnoreClickRef.current = true;
    window.setTimeout(() => {
      shouldIgnoreClickRef.current = false;
    }, 0);
  }

  function handleClickCapture(event: MouseEvent<HTMLDivElement>) {
    if (!shouldIgnoreClickRef.current) return;
    event.preventDefault();
    event.stopPropagation();
  }

  return {
    isDragging,
    slideHandlers: {
      onPointerDown: handlePointerDown,
      onPointerMove: handlePointerMove,
      onPointerUp: handlePointerUp,
      onPointerCancel: endDrag,
      onClickCapture: handleClickCapture,
    },
  };
}

/**
 * Cápsula do item ativo. Leva uma cópia dos ícones na cor ativa, parada em relação à barra: a cor muda
 * exatamente no contorno da cápsula, em qualquer ponto do caminho.
 */
function ActiveIndicator({ isVisible }: { isVisible: boolean }) {
  return (
    <span className={`main-menu__indicator${isVisible ? " visible" : ""}`} aria-hidden="true">
      <span className="main-menu__indicator-icons">
        {navigation.map((item) => <NavigationIcon key={item.icon} name={item.icon} />)}
      </span>
    </span>
  );
}

export function MainNavigation({ network }: { network: NetworkConfig }) {
  const pathname = usePathname() || "";
  const [pendingHref, setPendingHref] = useState<string | null>(null);
  const handlePendingChange = useCallback<PendingChangeHandler>((href, pending) => {
    setPendingHref((currentHref) => nextPendingHref(currentHref, href, pending));
  }, []);

  const items = navigation.map((item) => {
    const href = `/${network.slug}${item.segment ? `/${item.segment}` : ""}`;
    const isCurrentPage = item.segment
      ? pathname === href || pathname.startsWith(`${href}/`)
      : pathname === href || pathname.startsWith(`${href}/estacoes/`);
    return { ...item, href, isCurrentPage };
  });
  // Durante uma navegação pendente, só o item tocado fica destacado; aria-current segue a página real.
  const highlightedIndex = items.findIndex((item) => (
    pendingHref ? pendingHref === item.href : item.isCurrentPage
  ));
  const { isDragging, slideHandlers } = useSlideNavigation(highlightedIndex);
  const linksStyle: CSSProperties & Record<"--indicator-index", number> = {
    "--indicator-index": Math.max(highlightedIndex, 0),
  };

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

      <div
        className="main-menu__links"
        data-dragging={isDragging || undefined}
        style={linksStyle}
        {...slideHandlers}
      >
        {items.map((item, index) => (
          <Link
            key={item.icon}
            className={`menu-item${index === highlightedIndex ? " active" : ""}`}
            href={item.href as Route}
            aria-label={item.label}
            aria-current={item.isCurrentPage ? "page" : undefined}
            title={item.label}
            draggable={false}
          >
            <NavigationIcon name={item.icon} />
            <NavigationLinkStatus href={item.href} onPendingChange={handlePendingChange} />
          </Link>
        ))}
        <ActiveIndicator isVisible={isDragging || highlightedIndex >= 0} />
      </div>

      <div className="main-menu__meta">
        <NetworkSwitchLink network={network} />
        <span className="main-menu__live">
          <span aria-hidden="true" />
          Ao vivo
        </span>
        <SettingsLink network={network} />
      </div>
    </nav>
  );
}
