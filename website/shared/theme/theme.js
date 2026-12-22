/* EIGETSU theme preference.
   One key for the whole origin: eigetsu-theme = light | dark | system.
   Switching changes attributes and CSS only - it never reloads a page or
   reinitialises an application. */
export const STORAGE_KEY = "eigetsu-theme";
export const THEME_EVENT = "eigetsu:themechange";
export const VALID_PREFERENCES = Object.freeze(["light", "dark", "system"]);

export function readPreference(storage) {
  try {
    const value = storage?.getItem(STORAGE_KEY);
    return VALID_PREFERENCES.includes(value) ? value : "system";
  } catch (error) {
    return "system";
  }
}

export function resolveTheme(preference, prefersDark) {
  if (preference === "dark") return "last-light";
  if (preference === "light") return "first-light";
  return prefersDark ? "last-light" : "first-light";
}

export function applyTheme(root, preference, prefersDark) {
  const theme = resolveTheme(preference, prefersDark);
  root.setAttribute("data-eigetsu-theme", theme);
  root.setAttribute("data-eigetsu-theme-preference", preference);
  /* Legacy compatibility while applications migrate. */
  root.setAttribute("data-theme", theme === "last-light" ? "dark" : "light");
  root.style.colorScheme = theme === "last-light" ? "dark" : "light";
  return theme;
}

export function syncControls(document, preference) {
  for (const control of document.querySelectorAll("[data-eigetsu-theme-value]")) {
    control.setAttribute("aria-pressed", String(control.getAttribute("data-eigetsu-theme-value") === preference));
  }
  for (const select of document.querySelectorAll("[data-eigetsu-theme-select]")) {
    select.value = preference;
  }
}

export function initThemeControls(doc = document, win = window) {
  const media = win.matchMedia?.("(prefers-color-scheme: dark)");
  const prefersDark = () => !!media?.matches;

  const apply = (preference, persist) => {
    const theme = applyTheme(doc.documentElement, preference, prefersDark());
    syncControls(doc, preference);
    const meta = doc.querySelector?.('meta[name="theme-color"]');
    if (meta && typeof win.getComputedStyle === "function") {
      const canvas = win.getComputedStyle(doc.documentElement).getPropertyValue("--eigetsu-surface-canvas").trim();
      if (canvas) meta.setAttribute("content", canvas);
    }
    if (persist) {
      try { win.localStorage.setItem(STORAGE_KEY, preference); } catch (error) { /* session only */ }
    }
    win.dispatchEvent(new CustomEvent(THEME_EVENT, { detail: { preference, theme } }));
  };

  const boot = () => {
    apply(readPreference(win.localStorage), false);
    doc.addEventListener("click", (event) => {
      const control = event.target.closest("[data-eigetsu-theme-value]");
      if (control) apply(control.getAttribute("data-eigetsu-theme-value"), true);
    });
    doc.addEventListener("change", (event) => {
      const select = event.target.closest("[data-eigetsu-theme-select]");
      if (select) apply(select.value, true);
    });
    media?.addEventListener?.("change", () => {
      if (readPreference(win.localStorage) === "system") apply("system", false);
    });
    win.addEventListener("storage", (event) => {
      if (event.key === STORAGE_KEY) apply(readPreference(win.localStorage), false);
    });
  };

  if (doc.readyState === "loading") doc.addEventListener("DOMContentLoaded", boot, { once: true });
  else boot();

  win.EIGETSUTheme = {
    get: () => readPreference(win.localStorage),
    set: (preference) => apply(preference, true),
    resolve: (preference) => resolveTheme(preference, prefersDark()),
  };
}

if (typeof document !== "undefined") initThemeControls();
