/** Light and dark colors. The barber picks one in Settings, or lets the device decide. */

export type ThemeChoice = "system" | "light" | "dark";
export type Theme = "light" | "dark";

/** Where the choice is kept on this device. The small script in index.html reads the same key. */
export const THEME_KEY = "tolly.theme";

export const THEME_CHOICES: { value: ThemeChoice; label: string }[] = [
  { value: "system", label: "Auto" },
  { value: "light", label: "Light" },
  { value: "dark", label: "Dark" },
];

/** The browser bar color for each theme. Same as --background in styles.css. */
export const THEME_COLORS: Record<Theme, string> = { light: "#fbf8f3", dark: "#171411" };

const DARK_QUERY = "(prefers-color-scheme: dark)";

/** Anything we do not know means "follow the device". */
export function parseTheme(raw: unknown): ThemeChoice {
  return raw === "light" || raw === "dark" ? raw : "system";
}

/** The colors to show for a choice, given what the device asks for. */
export function resolveTheme(choice: ThemeChoice, systemDark: boolean): Theme {
  if (choice === "system") return systemDark ? "dark" : "light";
  return choice;
}

export function readTheme(): ThemeChoice {
  try { return parseTheme(window.localStorage.getItem(THEME_KEY)); } catch { return "system"; }
}

function systemDark(): boolean {
  try { return window.matchMedia(DARK_QUERY).matches; } catch { return false; }
}

/** Paint the page in the chosen colors. */
export function applyTheme(choice: ThemeChoice): Theme {
  const theme = resolveTheme(choice, systemDark());
  document.documentElement.dataset.theme = theme;
  document.querySelector('meta[name="theme-color"]')?.setAttribute("content", THEME_COLORS[theme]);
  document.querySelector('meta[name="color-scheme"]')?.setAttribute("content", theme);
  return theme;
}

/** Remember the choice on this device and show it now. */
export function saveTheme(choice: ThemeChoice): void {
  try {
    if (choice === "system") window.localStorage.removeItem(THEME_KEY);
    else window.localStorage.setItem(THEME_KEY, choice);
  } catch { /* The colors still change; they are just not remembered. */ }
  applyTheme(choice);
}

/** Keep the page in step with the device, and with a choice made in another tab. Returns a stop function. */
export function watchTheme(): () => void {
  const again = () => { applyTheme(readTheme()); };
  const onStorage = (e: StorageEvent) => { if (e.key === THEME_KEY || e.key === null) again(); };
  let query: MediaQueryList | null = null;
  try { query = window.matchMedia(DARK_QUERY); } catch { /* No media queries: nothing to follow. */ }
  query?.addEventListener?.("change", again);
  window.addEventListener("storage", onStorage);
  again();
  return () => {
    query?.removeEventListener?.("change", again);
    window.removeEventListener("storage", onStorage);
  };
}
