// Preferências de aparência guardadas neste browser. O script inicial de `layout.tsx` aplica-as antes da
// pintura; este módulo lê-as, guarda-as e aplica-as depois disso.

export type ThemePreference = "system" | "light" | "dark";

export const THEME_STORAGE_KEY = "metro-theme";
export const GLASS_LEVEL_STORAGE_KEY = "metro-glass-level";
export const DARK_SCHEME_QUERY = "(prefers-color-scheme: dark)";
/** 0 é o mais transparente permitido e 100 é opaco. O valor por omissão repete-se em `glass.css`. */
export const DEFAULT_GLASS_LEVEL = 25;
export const MAX_GLASS_LEVEL = 100;
export const GLASS_LEVEL_PATTERN = /^\d+$/;

const listeners = new Set<() => void>();
// Escolhas que o armazenamento local recusou: valem só até a página ser recarregada.
const unsavedChoices = new Map<string, string | null>();

export function parseThemePreference(storedText: string | null): ThemePreference {
  return storedText === "light" || storedText === "dark" ? storedText : "system";
}

export function parseGlassLevel(storedText: string | null) {
  if (storedText === null || !GLASS_LEVEL_PATTERN.test(storedText)) return DEFAULT_GLASS_LEVEL;
  const level = Number(storedText);
  return level <= MAX_GLASS_LEVEL ? level : DEFAULT_GLASS_LEVEL;
}

function readChoice(key: string) {
  const unsavedChoice = unsavedChoices.get(key);
  if (unsavedChoice !== undefined) return unsavedChoice;

  try {
    return localStorage.getItem(key);
  } catch {
    // Armazenamento bloqueado: a aplicação usa as omissões.
    return null;
  }
}

/** `null` apaga a escolha. Devolve `false` quando o armazenamento local a recusa. */
function writeChoice(key: string, choice: string | null) {
  try {
    if (choice === null) localStorage.removeItem(key);
    else localStorage.setItem(key, choice);
    unsavedChoices.delete(key);
    return true;
  } catch {
    unsavedChoices.set(key, choice);
    return false;
  }
}

export function readThemePreference() {
  return parseThemePreference(readChoice(THEME_STORAGE_KEY));
}

export function readGlassLevel() {
  return parseGlassLevel(readChoice(GLASS_LEVEL_STORAGE_KEY));
}

function applyTheme(preference: ThemePreference) {
  const systemTheme = matchMedia(DARK_SCHEME_QUERY).matches ? "dark" : "light";
  document.documentElement.dataset.theme = preference === "system" ? systemTheme : preference;
}

function applyGlassLevel(level: number) {
  document.documentElement.style.setProperty("--glass-level", String(level / MAX_GLASS_LEVEL));
}

function notifyListeners() {
  listeners.forEach((listener) => listener());
}

export function saveThemePreference(preference: ThemePreference) {
  const isSaved = writeChoice(THEME_STORAGE_KEY, preference === "system" ? null : preference);
  // O script inicial lê este atributo para a mudança de tema do sistema não desfazer uma escolha por guardar.
  if (isSaved) delete document.documentElement.dataset.unsavedTheme;
  else document.documentElement.dataset.unsavedTheme = preference;
  applyTheme(preference);
  notifyListeners();
}

export function saveGlassLevel(level: number) {
  writeChoice(GLASS_LEVEL_STORAGE_KEY, String(level));
  applyGlassLevel(level);
  notifyListeners();
}

/** Outro separador mudou a aparência; uma chave `null` significa que o armazenamento foi todo apagado. */
function handleStorageChange(event: StorageEvent) {
  if (event.key !== null && event.key !== THEME_STORAGE_KEY && event.key !== GLASS_LEVEL_STORAGE_KEY) return;

  unsavedChoices.clear();
  delete document.documentElement.dataset.unsavedTheme;
  applyTheme(readThemePreference());
  applyGlassLevel(readGlassLevel());
  notifyListeners();
}

export function subscribeToAppearance(listener: () => void) {
  if (listeners.size === 0) window.addEventListener("storage", handleStorageChange);
  listeners.add(listener);

  return () => {
    listeners.delete(listener);
    if (listeners.size === 0) window.removeEventListener("storage", handleStorageChange);
  };
}
