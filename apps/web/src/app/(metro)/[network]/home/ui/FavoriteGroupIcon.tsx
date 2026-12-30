import type { ReactNode } from "react";
import {
  DEFAULT_FAVORITE_GROUP_ICON,
  type FavoriteGroupColorId,
  type FavoriteGroupIconId,
} from "@/app/(metro)/[network]/home/lib/favorite-group-appearance";

const ICON_SHAPES: Record<FavoriteGroupIconId, ReactNode> = {
  star: <path d="m12 3 2.8 5.7 6.2.9-4.5 4.4 1.1 6.2L12 17.3 6.4 20.2l1.1-6.2L3 9.6l6.2-.9z" />,
  home: <path d="m3 11 9-8 9 8M5 9.500V21h14V9.500M10 21v-6h4v6" />,
  work: <><rect x="3" y="7" width="18" height="13" rx="2" /><path d="M8 7V4h8v3M3 13h18" /></>,
  school: <path d="m2 9 10-5 10 5-10 5zM6 11.500V17c3 2.500 9 2.500 12 0v-5.500M22 9v6" />,
  gym: <path d="M7 6v12M17 6v12M4 9v6M20 9v6M7 12h10" />,
  shopping: <path d="M5 8h14l1 13H4zM8.500 11V7a3.500 3.500 0 0 1 7 0v4" />,
  family: <path d="M12 20S3 14.500 3 8.700A4.700 4.700 0 0 1 12 7a4.700 4.700 0 0 1 9 1.700C21 14.500 12 20 12 20z" />,
  leisure: <path d="M5 9h12v6a5 5 0 0 1-5 5h-2a5 5 0 0 1-5-5zM17 10h2a2.500 2.500 0 0 1 0 5h-2M9 3v3M13 3v3" />,
};

/** Desenho decorativo, com o traço na cor do texto; o nome acessível fica no controlo que o mostra. */
function LineDrawing({ children }: { children: ReactNode }) {
  return (
    <svg
      className="favorite-drawing"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      {children}
    </svg>
  );
}

export function FavoriteGroupIcon({ icon }: { icon: FavoriteGroupIconId }) {
  return <LineDrawing>{ICON_SHAPES[icon]}</LineDrawing>;
}

export function PencilIcon() {
  return <LineDrawing><path d="M4 20h4L20 8l-4-4L4 16zM13 7l4 4" /></LineDrawing>;
}

export function CheckIcon() {
  return <LineDrawing><path d="m5 12 5 5 9-10" /></LineDrawing>;
}

/** Quadrado com o ícone do grupo, o único sítio onde a cor escolhida aparece. */
export function FavoriteGroupBadge({ icon = DEFAULT_FAVORITE_GROUP_ICON, color }: {
  icon?: FavoriteGroupIconId;
  color?: FavoriteGroupColorId;
}) {
  return (
    <span className="favorite-group-icon" data-color={color}>
      <FavoriteGroupIcon icon={icon} />
    </span>
  );
}
