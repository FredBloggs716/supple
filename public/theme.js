// Light / dark appearance. "system" follows the phone or computer setting;
// a choice made in the app is remembered on this device.
const KEY = "stc-theme";
const media = window.matchMedia ? window.matchMedia("(prefers-color-scheme: dark)") : null;

export function themeChoice() {
  try {
    const v = localStorage.getItem(KEY);
    return v === "light" || v === "dark" ? v : "system";
  } catch {
    return "system";
  }
}

function apply() {
  const choice = themeChoice();
  const dark = choice === "dark" || (choice === "system" && !!media?.matches);
  document.documentElement.dataset.theme = dark ? "dark" : "light";
  document.querySelector('meta[name="theme-color"]')?.setAttribute("content", dark ? "#0a0f1f" : "#002C8C");
}

export function setTheme(choice) {
  try {
    if (choice === "light" || choice === "dark") localStorage.setItem(KEY, choice);
    else localStorage.removeItem(KEY);
  } catch {}
  apply();
}

// Segmented control used on the account / settings pages.
export function themeControl(attr) {
  const now = themeChoice();
  return `<div class="theme-control" role="group" aria-label="Appearance">${[
    ["system", "Match device"],
    ["light", "Light"],
    ["dark", "Dark"],
  ]
    .map(([v, l]) => `<button type="button" class="${v === now ? "on" : ""}" ${attr}="theme" data-mode="${v}" aria-pressed="${v === now}">${l}</button>`)
    .join("")}</div>`;
}

media?.addEventListener?.("change", apply);
apply();
