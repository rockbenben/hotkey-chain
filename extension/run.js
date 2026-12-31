// Bookmark bar launcher page for Hotkey Chain (extension-private, not web-accessible)

document.addEventListener("DOMContentLoaded", async () => {
  await loadLocaleMessages();
  applyTextDirection(localeOverrideMap ? localeOverride : "auto");
  applyI18n();

  const params = new URLSearchParams(window.location.search);
  const chainKey = params.get("chain") || "";
  const iconEl = document.getElementById("launcherIcon");
  const titleEl = document.getElementById("launcherTitle");
  const statusEl = document.getElementById("launcherStatus");
  const actionsEl = document.getElementById("launcherActions");
  const backBtn = document.getElementById("launcherBackBtn");
  const retryBtn = document.getElementById("launcherRetryBtn");
  const settingsBtn = document.getElementById("launcherSettingsBtn");
  const closeBtn = document.getElementById("launcherCloseBtn");
  const tipEl = document.getElementById("launcherTip");

  const openedInExistingTab = window.history.length > 1;
  backBtn.hidden = !openedInExistingTab;
  backBtn.addEventListener("click", () => window.history.back());
  settingsBtn.addEventListener("click", () => chrome.runtime.openOptionsPage());
  closeBtn.addEventListener("click", () => window.close());
  retryBtn.addEventListener("click", () => void runLauncher(false));

  async function runLauncher(allowAutoClose = true) {
    actionsEl.hidden = true;
    tipEl.hidden = true;
    statusEl.classList.remove("is-error");
    statusEl.textContent = t("launcher_running", "Running…");

    if (!chainKey) {
      statusEl.classList.add("is-error");
      statusEl.textContent = t("launcher_notFound", "Action chain not found");
      retryBtn.hidden = true;
      actionsEl.hidden = false;
      return;
    }

    try {
      const response = await chrome.runtime.sendMessage({
        action: "executeFromLauncher",
        chainKey,
      });
      if (response?.icon) iconEl.textContent = response.icon;
      if (response?.chainName) {
        titleEl.textContent = response.chainName;
        document.title = `${response.chainName} · Hotkey Chain`;
      }
      if (response?.reason === "notFound") {
        statusEl.classList.add("is-error");
        statusEl.textContent = t("launcher_notFound", "Action chain not found");
        retryBtn.hidden = true;
        actionsEl.hidden = false;
        return;
      }
      if (response?.reason === "noWebTab") {
        statusEl.classList.add("is-error");
        statusEl.textContent = t("toast_noWebTarget", "No web page available. Open a webpage tab and try again.");
        actionsEl.hidden = false;
        tipEl.hidden = false;
        return;
      }
      if (response?.success && !response?.hadErrors) {
        statusEl.textContent = t("launcher_done", "Completed");
        if (allowAutoClose && !openedInExistingTab) {
          setTimeout(() => window.close(), 350);
          return;
        }
        actionsEl.hidden = false;
        if (openedInExistingTab) tipEl.hidden = false;
        return;
      }
      statusEl.classList.add("is-error");
      statusEl.textContent = response?.error || t("sidepanel_executionFailed", "Execution failed");
      actionsEl.hidden = false;
    } catch {
      statusEl.classList.add("is-error");
      statusEl.textContent = t("sidepanel_executionFailed", "Execution failed");
      actionsEl.hidden = false;
    }
  }

  void runLauncher(true);
});
