import type { ReactNode } from "react";

export function MapZoomControls({ canZoomIn, canZoomOut, onZoomIn, onZoomOut, onRecenter, children }: {
  canZoomIn: boolean;
  canZoomOut: boolean;
  onZoomIn: () => void;
  onZoomOut: () => void;
  onRecenter: () => void;
  children?: ReactNode;
}) {
  return (
    <div className="network-map__zoom" role="group" aria-label="Zoom do mapa">
      <button type="button" className="network-map__zoom-step" aria-label="Aumentar zoom" disabled={!canZoomIn} onClick={onZoomIn}>
        +
      </button>
      <button type="button" className="network-map__zoom-step" aria-label="Diminuir zoom" disabled={!canZoomOut} onClick={onZoomOut}>
        −
      </button>
      <button type="button" aria-label="Centrar a rede" title="Centrar a rede" onClick={onRecenter}>
        <svg viewBox="0 0 24 24" aria-hidden="true" className="network-map__zoom-icon">
          <path d="M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5" />
        </svg>
      </button>
      {children}
    </div>
  );
}
