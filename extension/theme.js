(() => {
  const root = document.documentElement;
  if (new URLSearchParams(location.search).get("mode") === "popup") root.classList.add("is-popup");

  const system = matchMedia("(prefers-color-scheme: dark)");
  const key = "hotkey_chain_appearance";
  function apply() {
    const saved = localStorage.getItem(key);
    const mode = saved === "light" || saved === "dark" ? saved : "system";
    root.dataset.bsTheme = mode === "system" ? (system.matches ? "dark" : "light") : mode;
    for (const input of document.querySelectorAll('[name="appearance"]')) input.checked = input.value === mode;
  }

  function syncStorage(mode) {
    try {
      if (typeof chrome !== "undefined" && chrome.storage?.local) {
        void chrome.storage.local.set({ appearance: mode });
      }
    } catch {}
  }

  apply();
  syncStorage(localStorage.getItem(key) === "light" || localStorage.getItem(key) === "dark" ? localStorage.getItem(key) : "system");
  document.addEventListener("DOMContentLoaded", () => {
    const settings = document.getElementById("preferencesDialog");
    if (!settings) return;
    apply();
    settings.addEventListener("change", ({ target }) => {
      if (target.name !== "appearance") return;
      if (target.value === "system") localStorage.removeItem(key);
      else localStorage.setItem(key, target.value);
      syncStorage(target.value);
      apply();
    });
  });
  system.addEventListener("change", apply);
  window.addEventListener("storage", event => {
    if (event.key === key || event.key === null) apply();
  });
})();
