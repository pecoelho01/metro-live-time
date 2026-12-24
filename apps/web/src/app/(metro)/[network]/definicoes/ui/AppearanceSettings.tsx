"use client";

import { useSyncExternalStore } from "react";
import {
  DEFAULT_GLASS_LEVEL,
  MAX_GLASS_LEVEL,
  readGlassLevel,
  readThemePreference,
  saveGlassLevel,
  saveThemePreference,
  subscribeToAppearance,
  type ThemePreference,
} from "@/app/lib/appearance";

const THEME_OPTIONS: { preference: ThemePreference; label: string }[] = [
  { preference: "system", label: "Sistema" },
  { preference: "light", label: "Claro" },
  { preference: "dark", label: "Escuro" },
];
const GLASS_LEVEL_STEP = 5;

// No servidor não há preferências guardadas: a primeira renderização usa as omissões.
function serverThemePreference(): ThemePreference {
  return "system";
}

function serverGlassLevel() {
  return DEFAULT_GLASS_LEVEL;
}

function ThemeChoice() {
  const selectedTheme = useSyncExternalStore(subscribeToAppearance, readThemePreference, serverThemePreference);

  return (
    <fieldset className="settings-theme" aria-describedby="theme-hint">
      <legend>Tema</legend>
      <div className="settings-theme__options">
        {THEME_OPTIONS.map(({ preference, label }) => (
          <label key={preference}>
            <input
              type="radio"
              name="theme"
              value={preference}
              checked={selectedTheme === preference}
              onChange={() => saveThemePreference(preference)}
            />
            <span>{label}</span>
          </label>
        ))}
      </div>
      <p id="theme-hint">Com “Sistema”, o tema acompanha o do teu dispositivo.</p>
    </fieldset>
  );
}

function GlassOpacityControl() {
  const glassLevel = useSyncExternalStore(subscribeToAppearance, readGlassLevel, serverGlassLevel);

  return (
    <div className="settings-glass">
      <label htmlFor="glass-level">Opacidade do vidro</label>
      <input
        id="glass-level"
        type="range"
        min={0}
        max={MAX_GLASS_LEVEL}
        step={GLASS_LEVEL_STEP}
        value={glassLevel}
        aria-valuetext={`${glassLevel}%`}
        aria-describedby="glass-level-hint"
        onChange={(event) => saveGlassLevel(Number(event.target.value))}
      />
      <div className="settings-glass__scale">
        <span>Mais transparente</span>
        <span>Mais opaco</span>
      </div>
      <p id="glass-level-hint">
        O efeito vê-se no menu, nos controlos do mapa e nas janelas. O conteúdo continua opaco.
      </p>
      <p className="settings-message settings-glass__override">
        O teu dispositivo ou browser mantém o vidro opaco e tem prioridade sobre este controlo.
      </p>
    </div>
  );
}

export function AppearanceSettings() {
  return (
    <section className="settings-card" aria-labelledby="appearance-title">
      <div>
        <p className="eyebrow">Tema e transparência</p>
        <h2 id="appearance-title">Aparência</h2>
      </div>
      <ThemeChoice />
      <GlassOpacityControl />
    </section>
  );
}
