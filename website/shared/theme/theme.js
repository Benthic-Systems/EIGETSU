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

export function syncControls(document, preference, resolvedTheme) {
  for (const control of document.querySelectorAll("[data-eigetsu-theme-value]")) {
    control.setAttribute("aria-pressed", String(control.getAttribute("data-eigetsu-theme-value") === preference));
  }
  for (const select of document.querySelectorAll("[data-eigetsu-theme-select]")) {
    select.value = preference;
  }
  const label = preference === "light" ? "First Light" : preference === "dark" ? "Last Light" : "System";
  for (const toggle of document.querySelectorAll("[data-eigetsu-theme-toggle]")) {
    toggle.setAttribute("aria-label", `Colour theme: ${label}`);
    toggle.setAttribute("title", `Colour theme: ${label}`);
    toggle.setAttribute("data-theme-preference", preference);
    toggle.setAttribute("data-theme-resolved", resolvedTheme || document.documentElement.getAttribute("data-eigetsu-theme"));
  }
}

export function initThemeControls(doc = document, win = window) {
  const media = win.matchMedia?.("(prefers-color-scheme: dark)");
  const prefersDark = () => !!media?.matches;

  const apply = (preference, persist) => {
    const theme = applyTheme(doc.documentElement, preference, prefersDark());
    syncControls(doc, preference, theme);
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
    doc.addEventListener("click", (event) => {
      const toggle = event.target.closest("[data-eigetsu-theme-toggle]");
      if (toggle) {
        const options = doc.getElementById(toggle.getAttribute("aria-controls"));
        if (!options) return;
        const opening = options.hidden;
        // Close the menu before opening: the menu button also dismisses any
        // open theme choices, so the other order would undo this tap.
        if (opening) {
          const menu = doc.querySelector("[data-eigetsu-menu-toggle]");
          if (menu?.getAttribute("aria-expanded") === "true") menu.click();
        }
        options.hidden = !opening;
        toggle.setAttribute("aria-expanded", String(opening));
      }
      const choice = event.target.closest("[data-eigetsu-theme-value]");
      if (choice) {
        const options = choice.closest(".eigetsu-mobile-theme__options");
        if (options && !options.hidden) {
          options.hidden = true;
          const toggle = options.parentElement?.querySelector("[data-eigetsu-theme-toggle]");
          toggle?.setAttribute("aria-expanded", "false");
          toggle?.focus();
        }
      }
    });
    doc.addEventListener("keydown", (event) => {
      if (event.key !== "Escape") return;
      const options = doc.querySelector(".eigetsu-mobile-theme__options:not([hidden])");
      if (!options) return;
      options.hidden = true;
      const toggle = options.parentElement?.querySelector("[data-eigetsu-theme-toggle]");
      toggle?.setAttribute("aria-expanded", "false");
      toggle?.focus();
    });
    doc.addEventListener("click", (event) => {
      doc.querySelectorAll(".eigetsu-mobile-theme__options:not([hidden])").forEach((options) => {
        if (options.parentElement?.contains(event.target)) return;
        options.hidden = true;
        options.parentElement?.querySelector("[data-eigetsu-theme-toggle]")?.setAttribute("aria-expanded", "false");
      });
    });
    doc.addEventListener("focusout", (event) => {
      const control = event.target.closest?.(".eigetsu-mobile-theme");
      // A null relatedTarget is a pointer press on something unfocusable; the
      // outside-click handler above covers that case.
      if (!control || !event.relatedTarget || control.contains(event.relatedTarget)) return;
      const options = control.querySelector(".eigetsu-mobile-theme__options");
      if (!options || options.hidden) return;
      options.hidden = true;
      control.querySelector("[data-eigetsu-theme-toggle]")?.setAttribute("aria-expanded", "false");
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
