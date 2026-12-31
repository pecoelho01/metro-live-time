"use client";

import { useEffect, useState } from "react";
import "@/app/(metro)/[network]/home/ui/waiting-train.css";

const SLOW_WAIT_AFTER_MS = 4_000;

/** Texto da espera. Volta ao inicial quando é montado de novo, por exemplo com outra `key`. */
export function WaitingMessage() {
  const [isSlow, setIsSlow] = useState(false);

  useEffect(() => {
    const timeout = window.setTimeout(() => setIsSlow(true), SLOW_WAIT_AFTER_MS);
    return () => window.clearTimeout(timeout);
  }, []);

  return isSlow ? "Está a demorar mais do que o normal…" : "À procura dos próximos metros…";
}

/** Carris da página da estação, por onde passam, à vez, as carruagens das linhas indicadas. */
export function WaitingTrack({ lineClasses }: { lineClasses: string[] }) {
  return (
    <div className={`waiting-track${lineClasses.length > 1 ? " waiting-track--alternate" : ""}`} aria-hidden="true">
      {lineClasses.map((lineClass) => (
        <span className={`waiting-train line-${lineClass}`} key={lineClass}>
          <TrainCar />
        </span>
      ))}
    </div>
  );
}

/** Carril pequeno de um favorito. */
export function MiniWaitingTrack({ lineClass }: { lineClass: string }) {
  return (
    <span className="waiting-mini-track">
      <span className={`waiting-train line-${lineClass}`}>
        <MiniTrainCar />
      </span>
    </span>
  );
}

function TrainCar() {
  return (
    <svg viewBox="0 0 232 52">
      <path
        className="waiting-car__body"
        d="M8 3H214q9 0 12 10l4 17q1 9-7 9H8q-6 0-6-6V9q0-6 6-6Z"
      />
      <path fill="currentColor" d="M2.8 29H229.6l.4 2q.6 7.2-7 7.2H8q-5.2 0-5.2-5.2Z" />
      <g className="waiting-car__glass">
        <rect x="10" y="10" width="26" height="14" rx="2.5" />
        <rect x="66" y="10" width="28" height="14" rx="2.5" />
        <rect x="124" y="10" width="28" height="14" rx="2.5" />
        <path d="M185 10h27q4 0 6 6l2.5 8H185Z" />
      </g>
      <g className="waiting-car__doors">
        <rect x="41" y="8" width="20" height="30" />
        <rect x="99" y="8" width="20" height="30" />
        <rect x="158" y="8" width="20" height="30" />
        <path d="M51 8v30M109 8v30M168 8v30" />
      </g>
      <g className="waiting-car__glass">
        {[43.5, 53, 101.5, 111, 160.5, 170].map((x) => <rect x={x} y="11" width="5.5" height="13" key={x} />)}
      </g>
      <circle className="waiting-car__light" cx="224" cy="33" r="2.2" />
      <g className="waiting-car__bogies">
        <rect x="24" y="39" width="42" height="4" rx="2" />
        <rect x="166" y="39" width="42" height="4" rx="2" />
      </g>
      <g className="waiting-car__wheels">
        {[33, 57, 175, 199].map((x) => <circle cx={x} cy="45.5" r="5.2" key={x} />)}
      </g>
    </svg>
  );
}

function MiniTrainCar() {
  return (
    <svg viewBox="0 0 46 15">
      <path
        className="waiting-car__body"
        d="M3 .7H38q4 0 5.5 5l1.3 4q.5 2.3-2 2.3H3q-2.3 0-2.3-2.3V3Q.7.7 3 .7Z"
      />
      <path fill="currentColor" d="M1 8.3H44.5l.4 1.4q.4 2-2 2H3q-2 0-2-2Z" />
      <g className="waiting-car__glass">
        {[4, 13, 22].map((x) => <rect x={x} y="3" width="6" height="4" rx="1" key={x} />)}
        <path d="M32 3h6q1.5 0 2.5 4H32Z" />
      </g>
      <g className="waiting-car__wheels">
        {[9, 14, 32, 37].map((x) => <circle cx={x} cy="12.8" r="2" key={x} />)}
      </g>
    </svg>
  );
}
