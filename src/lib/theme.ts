import type { ThemePref } from "./types";

const THEME_KEY = "clipwright.theme";
const media = window.matchMedia("(prefers-color-scheme: dark)");
let current: ThemePref = "system";

function paint() {
  const dark = current === "dark" || (current === "system" && media.matches);
  document.documentElement.classList.toggle("dark", dark);
}

media.addEventListener("change", () => {
  if (current === "system") paint();
});

export function applyTheme(pref: ThemePref) {
  current = pref;
  try {
    localStorage.setItem(THEME_KEY, pref);
  } catch {
    /* ignore */
  }
  paint();
}

export function storedTheme(): ThemePref {
  try {
    const v = localStorage.getItem(THEME_KEY);
    return v === "light" || v === "dark" ? v : "system";
  } catch {
    return "system";
  }
}

export function isDark(): boolean {
  return document.documentElement.classList.contains("dark");
}

applyTheme(storedTheme());
