// Side Panel Controller for Hotkey Chain Extension

let currentConfig = { chains: {}, chainOrder: [] };
let localeOverrideMap = null;

let commandShortcuts = new Map();
let panelLocale = "auto";
let currentTab = "chains"; // "chains" | "templates"
let currentTemplateCategory = "all";

const TEMPLATE_CATEGORIES = [
  { id: "all", nameKey: "sidepanel_filterAll", fallback: "全部" },
  { id: "ai", nameKey: "tmpl_cat_ai", fallback: "端侧 AI" },
  { id: "tabs", nameKey: "tmpl_cat_tabs", fallback: "标签管理" },
  { id: "reading", nameKey: "tmpl_cat_reading", fallback: "阅读与媒体" },
  { id: "developer", nameKey: "tmpl_cat_developer", fallback: "开发调试" },
  { id: "privacy", nameKey: "tmpl_cat_privacy", fallback: "隐私安全" },
  { id: "workflow", nameKey: "tmpl_cat_workflow", fallback: "工作流协同" },
];

async function refreshCommandShortcuts() {
  try {
    const all = await chrome.commands.getAll();
    commandShortcuts = new Map(all.map((c) => [c.name, c.shortcut || ""]));
  } catch (e) {
    commandShortcuts = new Map();
  }
}

function shortcutForChain(chainKey) {
  const name = hotkeyChainCommandName(
    chainKey,
    currentConfig.chainOrder || Object.keys(currentConfig.chains || {}),
    currentConfig,
    (n) => commandShortcuts.has(`execute_chain_${n}`)
  );
  return name ? commandShortcuts.get(name) || "" : "";
}

async function loadLocaleMessages() {
  try {
    const { localeOverride } = await chrome.storage.local.get(["localeOverride"]);
    panelLocale = localeOverride || "auto";
    if (localeOverride && localeOverride !== "auto") {
      const resp = await chrome.runtime.sendMessage({ action: "getLocaleMessages" });
      localeOverrideMap = resp?.override || null;
    } else {
      localeOverrideMap = null;
    }
  } catch (e) {
    localeOverrideMap = null;
  }
}

// 与 options.js / background.js 同一契约：带 $1 的句子要把替换值传进来，
// getMessage 不传参数时会先删掉占位符再返回。
function t(key, fallback = "", args = null) {
  const list = args == null ? null : Array.isArray(args) ? args : [args];
  const fill = (text) =>
    list == null ? text : String(text).replace(/\$(\d)/g, (m, n) => list[Number(n) - 1] ?? m);
  try {
    if (localeOverrideMap && localeOverrideMap[key]) return fill(localeOverrideMap[key]);
    const msg = list == null ? chrome.i18n.getMessage(key) : chrome.i18n.getMessage(key, list);
    return fill(msg || fallback || key);
  } catch (e) {
    return fill(fallback || key);
  }
}

function applyI18n() {
  document.querySelectorAll("[data-i18n]").forEach((el) => {
    const key = el.getAttribute("data-i18n");
    const msg = t(key);
    if (msg) el.textContent = msg;
  });
  document.querySelectorAll("[data-i18n-title]").forEach((el) => {
    const key = el.getAttribute("data-i18n-title");
    const msg = t(key);
    if (msg) el.setAttribute("title", msg);
  });
  document.querySelectorAll("[data-i18n-aria]").forEach((el) => {
    const key = el.getAttribute("data-i18n-aria");
    const msg = t(key);
    if (msg) el.setAttribute("aria-label", msg);
  });
  document.querySelectorAll("[data-i18n-placeholder]").forEach((el) => {
    const key = el.getAttribute("data-i18n-placeholder");
    const msg = t(key);
    if (msg) el.setAttribute("placeholder", msg);
  });
}

function sidepanelCategoryOf(actionType) {
  if (!actionType) return "advanced";
  if (actionType.startsWith("ai_")) return "ai";
  if (actionType === "execute_command") return "execute_command";
  if (actionType === "call_extension") return "extension";
  if (["if_url_matches", "if_has_selection", "if_output_matches", "prompt_input", "confirm", "run_chain", "wait", "wait_for_navigation"].includes(actionType)) return "flow";
  if (actionType.includes("zoom")) return "zoom";
  if (actionType.startsWith("media_") || actionType === "speak_selection" || actionType === "stop_speaking" || actionType === "speak_text") return "media";
  if (actionType.includes("window") || actionType === "open_side_panel" || actionType === "move_tab_to_new_window" || actionType === "duplicate_tab_to_new_window") return "window_mgmt";
  if (actionType.includes("tab") || actionType.includes("group") || actionType === "open_top_sites") return "tab_mgmt";
  if (["copy_url", "copy_title", "copy_as_markdown", "copy_selected_text", "copy_text", "copy_page_html", "copy_all_tabs", "extract_all_links", "extract_all_images", "extract_selector", "search_selection", "bookmark_page", "read_later"].includes(actionType)) return "content";
  if (["scroll_to_top", "scroll_to_bottom", "scroll_page_up", "scroll_page_down", "reload_page", "toggle_fullscreen", "toggle_dark_mode", "toggle_design_mode", "toggle_site_javascript", "toggle_site_images", "toggle_site_popups", "translate_page", "go_back", "go_forward", "print_page", "open_url", "click_element", "fill_input", "inject_css"].includes(actionType)) return "page_ops";
  return "advanced";
}

async function loadChains() {
  try {
    const config = await chrome.runtime.sendMessage({ action: "getConfig" });
    if (config && config.chains) {
      currentConfig = config;
    }
    await refreshCommandShortcuts();
    renderCurrentView();
  } catch (e) {
    console.error("Failed to load chains in side panel:", e);
  }
}

function getOrderedKeys() {
  const order = currentConfig.chainOrder || [];
  const keys = Object.keys(currentConfig.chains || {});
  const inOrder = order.filter((k) => keys.includes(k));
  const remaining = keys.filter((k) => !inOrder.includes(k));
  return [...inOrder, ...remaining];
}

function renderCurrentView() {
  if (currentTab === "chains") {
    renderChains();
  } else {
    renderTemplates();
  }
}

function renderTemplateCategories() {
  const container = document.getElementById("sidepanelCategories");
  if (!container) return;
  container.innerHTML = TEMPLATE_CATEGORIES.map((cat) => {
    const active = currentTemplateCategory === cat.id ? "active" : "";
    const label = t(cat.nameKey, cat.fallback);
    return `<button type="button" class="cat-pill ${active}" data-category="${escapeHtml(cat.id)}">${escapeHtml(label)}</button>`;
  }).join("");

  container.querySelectorAll(".cat-pill").forEach((btn) => {
    btn.addEventListener("click", () => {
      currentTemplateCategory = btn.dataset.category;
      renderTemplateCategories();
      renderTemplates();
    });
  });
}

function renderChains() {
  const chainsList = document.getElementById("chainsList");
  const emptyState = document.getElementById("emptyState");
  const chainCountEl = document.getElementById("chainCount");
  const query = (document.getElementById("searchInput")?.value || "").trim().toLowerCase();

  const allKeys = getOrderedKeys();
  const matchingKeys = allKeys.filter((k) => {
    const chain = currentConfig.chains[k];
    if (!chain) return false;
    if (!query) return true;
    const nameMatch = chainDisplayNameWith(chain, k, allKeys.indexOf(k), t).toLowerCase().includes(query);
    const descMatch = String(chain.description || "").toLowerCase().includes(query);
    const actionMatch = (chain.actions || []).some((a) => {
      if ((a.type || "").toLowerCase().includes(query)) return true;
      return t(`actionName_${a.type}`, a.type).toLowerCase().includes(query);
    });
    return nameMatch || descMatch || actionMatch;
  });

  if (chainCountEl) {
    chainCountEl.textContent = `${allKeys.length} ${t("sidepanel_chainsSuffix", "chains")}`;
  }

  if (matchingKeys.length === 0) {
    chainsList.innerHTML = "";
    showEmptyState(allKeys.length === 0);
    return;
  }

  emptyState.classList.add("d-none");
  chainsList.innerHTML = "";

  matchingKeys.forEach((key) => {
    const chain = currentConfig.chains[key];
    const item = document.createElement("div");
    item.className = "chain-item";
    item.dataset.chainKey = key;

    const actionCount = (chain.actions || []).length;
    const shortcutText = shortcutForChain(key) || "";
    const hasAi = (chain.actions || []).some((a) =>
      a.type === "ai_summarize" || a.type === "ai_explain" || a.type === "ai_translate"
    );
    const aiBadge = hasAi
      ? `<span class="chain-badge ai-chip" title="${escapeHtml(t("badge_requiresAi", "需浏览器内置 AI"))}"><i class="bi bi-cpu me-1" aria-hidden="true"></i>AI</span>`
      : "";

    const scheduleBadge = Number(chain.scheduleMinutes) > 0
      ? `<span class="chain-badge" title="⏰ ${chain.scheduleMinutes}m"><i class="bi bi-clock me-1"></i>${chain.scheduleMinutes}m</span>`
      : "";
    const countdownBadge = Number(chain.countdownSeconds) > 0
      ? `<span class="chain-badge" title="⏳ ${chain.countdownSeconds}s"><i class="bi bi-stopwatch me-1"></i>${chain.countdownSeconds}s</span>`
      : "";
    const autoRunBadge = chain.autoRunPatterns
      ? `<span class="chain-badge" title="⚡ URL"><i class="bi bi-lightning-charge"></i></span>`
      : "";

    const firstType = (chain.actions || [])[0]?.type;
    const cat = sidepanelCategoryOf(firstType);
    const chainName = chainDisplayNameWith(chain, key, allKeys.indexOf(key), t);
    const description = String(chain.description || "").trim();
    const actionLabels = (chain.actions || []).map((a) => t(`actionName_${a.type}`, a.type));
    const stepSummary = actionLabels.join(" · ");
    // Default chains carry no description. A bare "3 个动作" hides what will run;
    // the first steps (with a full-length tooltip) let a new user judge before clicking.
    const shownSteps = actionLabels.slice(0, 3).join(" · ") + (actionLabels.length > 3 ? ` +${actionLabels.length - 3}` : "");
    const metaText = description || shownSteps || `${actionCount} ${t("sidepanel_actionsSuffix", "actions")}`;
    const fullText = description || stepSummary || metaText;
    item.innerHTML = `
      <div class="chain-info">
        <div class="chain-title-row">
          <span class="chain-cat-dot" data-cat="${escapeHtml(cat)}" aria-hidden="true"></span>
          <span class="chain-name" title="${escapeHtml(chainName)}">${escapeHtml(chainName)}</span>
          ${aiBadge}
          ${shortcutText ? `<kbd class="chain-kbd" dir="ltr">${escapeHtml(shortcutText)}</kbd>` : ""}
          ${scheduleBadge}
          ${countdownBadge}
          ${autoRunBadge}
        </div>
        <div class="chain-desc" title="${escapeHtml(fullText)}">${escapeHtml(metaText)}</div>
      </div>
      <div class="chain-actions-btns">
        <button type="button" class="btn-edit-chain" data-chain-key="${escapeHtml(key)}" title="${escapeHtml(t("sidepanel_editChain", "编辑动作链"))}" aria-label="${escapeHtml(t("sidepanel_editChain", "编辑动作链"))}">
          <i class="bi bi-pencil" aria-hidden="true"></i>
        </button>
        <button type="button" class="btn-run" data-chain-key="${escapeHtml(key)}" aria-label="${t("sidepanel_runChain", "Run")}">
          <i class="bi bi-play-fill" aria-hidden="true"></i>
          <span>${t("sidepanel_runChain", "Run")}</span>
        </button>
      </div>
    `;

    item.querySelector(".btn-edit-chain").addEventListener("click", (e) => {
      e.stopPropagation();
      openOptions(key);
    });

    item.querySelector(".btn-run").addEventListener("click", async (e) => {
      e.stopPropagation();
      await runChain(key, chainName);
    });

    chainsList.appendChild(item);
  });
}

function renderTemplates() {
  const templatesList = document.getElementById("templatesList");
  const emptyState = document.getElementById("emptyState");
  const chainCountEl = document.getElementById("chainCount");
  const query = (document.getElementById("searchInput")?.value || "").trim().toLowerCase();

  const allMetas = typeof CHAIN_TEMPLATES_METAS !== "undefined" ? CHAIN_TEMPLATES_METAS : [];
  const filtered = allMetas.filter((tpl) => {
    if (currentTemplateCategory !== "all" && tpl.category !== currentTemplateCategory) return false;
    if (!query) return true;
    const name = t(tpl.nameKey, tpl.fallback).toLowerCase();
    const desc = t(tpl.descKey, tpl.descFallback).toLowerCase();
    return name.includes(query) || desc.includes(query) || tpl.key.toLowerCase().includes(query);
  });

  if (chainCountEl) {
    chainCountEl.textContent = `${filtered.length} / ${allMetas.length} ${t("sidepanel_tab_templates", "模板")}`;
  }

  if (filtered.length === 0) {
    templatesList.innerHTML = "";
    showTemplateEmptyState();
    return;
  }

  emptyState.classList.add("d-none");
  templatesList.innerHTML = "";

  filtered.forEach((tpl) => {
    const item = document.createElement("div");
    item.className = "chain-item template-item";
    item.dataset.templateKey = tpl.key;

    const tplName = t(tpl.nameKey, tpl.fallback);
    const tplDesc = t(tpl.descKey, tpl.descFallback);
    const catLabel = t(`tmpl_cat_${tpl.category}`, tpl.category);
    const aiBadge = tpl.requiresAi
      ? `<span class="chain-badge ai-chip" title="${escapeHtml(t("badge_requiresAi", "需浏览器内置 AI"))}"><i class="bi bi-cpu me-1" aria-hidden="true"></i>AI</span>`
      : "";

    item.innerHTML = `
      <div class="chain-info">
        <div class="chain-title-row">
          <i class="bi ${escapeHtml(tpl.icon || "bi-stars")} me-1" aria-hidden="true"></i>
          <span class="chain-name" title="${escapeHtml(tplName)}">${escapeHtml(tplName)}</span>
          ${aiBadge}
          <span class="chain-badge">${escapeHtml(catLabel)}</span>
        </div>
        <div class="chain-desc" title="${escapeHtml(tplDesc)}">${escapeHtml(tplDesc)}</div>
      </div>
      <div class="chain-actions-btns">
        <button type="button" class="btn-add-template" data-template-key="${escapeHtml(tpl.key)}" title="${escapeHtml(t("sidepanel_addTemplate", "添加到动作链"))}" aria-label="${escapeHtml(t("sidepanel_addTemplate", "添加到动作链"))}">
          <i class="bi bi-plus-lg" aria-hidden="true"></i>
        </button>
        <button type="button" class="btn-run" data-template-key="${escapeHtml(tpl.key)}" aria-label="${t("sidepanel_runChain", "Run")}">
          <i class="bi bi-play-fill" aria-hidden="true"></i>
          <span>${t("sidepanel_runChain", "Run")}</span>
        </button>
      </div>
    `;

    item.querySelector(".btn-add-template").addEventListener("click", async (e) => {
      e.stopPropagation();
      await addTemplate(tpl.key);
    });

    item.querySelector(".btn-run").addEventListener("click", async (e) => {
      e.stopPropagation();
      await runTemplate(tpl.key, tplName);
    });

    templatesList.appendChild(item);
  });
}

function escapeHtml(str) {
  return String(str).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
}

function showEmptyState(noChainsAtAll) {
  const box = document.getElementById("emptyState");
  if (!box) return;
  const icon = box.querySelector("i");
  const text = box.querySelector("p");
  const btn = document.getElementById("emptyActionBtn");
  if (icon) icon.className = "bi text-muted fs-1 mb-2 " + (noChainsAtAll ? "bi-inboxes" : "bi-search");
  if (text) {
    text.textContent = noChainsAtAll
      ? t("sidepanel_noChains", "还没有动作链")
      : t("sidepanel_noMatches", "没有匹配的动作链");
  }
  if (btn) {
    btn.textContent = t("sidepanel_openInSettings", "在设置中打开");
    btn.classList.toggle("d-none", !noChainsAtAll);
    btn.onclick = () => openOptions();
  }
  box.classList.remove("d-none");
}

function showTemplateEmptyState() {
  const box = document.getElementById("emptyState");
  if (!box) return;
  const icon = box.querySelector("i");
  const text = box.querySelector("p");
  const btn = document.getElementById("emptyActionBtn");
  if (icon) icon.className = "bi text-muted fs-1 mb-2 bi-search";
  if (text) {
    text.textContent = t("sidepanel_noTemplatesMatches", "没有匹配的模板");
  }
  if (btn) {
    btn.classList.add("d-none");
  }
  box.classList.remove("d-none");
}

function openOptions(editChainKey = null) {
  const url = editChainKey ? `options.html?edit=${encodeURIComponent(editChainKey)}` : "options.html";
  try {
    if (editChainKey) {
      window.open(url, "_blank");
    } else {
      chrome.runtime.openOptionsPage();
    }
  } catch (e) {
    window.open(url, "_blank");
  }
}

let toastTimer = null;
function showToast(text, isError = false) {
  const toast = document.getElementById("statusToast");
  const textEl = document.getElementById("statusText");
  if (!toast || !textEl) return;

  textEl.textContent = text;
  toast.className = `status-toast ${isError ? "error" : ""}`;
  toast.classList.remove("d-none");

  if (toastTimer) clearTimeout(toastTimer);
  toastTimer = setTimeout(() => {
    toast.classList.add("d-none");
  }, 2500);
}

async function runChain(chainKey, chainName) {
  const btn = document.querySelector(`[data-chain-key="${chainKey}"] .btn-run`);
  if (btn) btn.classList.add("is-running");
  try {
    const win = await chrome.windows.getCurrent();
    const response = await chrome.runtime.sendMessage({
      action: "executeChain",
      chainKey,
      windowId: win && win.id,
      expectWebTab: true,
    });
    if (response && response.reason === "noWebTab") {
      showToast(t("toast_noWebTarget", "没有可作用的网页：请先打开一个网页标签页再运行"), true);
    } else if (response?.hadErrors) {
      showToast(
        t("msg_chainErrors", `Chain ${chainName}: ${response.errorCount} action(s) failed`, [chainName, String(response.errorCount)]),
        true
      );
    } else if (response?.cancelled) {
      showToast(t("progress_cancelled", "Stopped"));
    } else if (response && response.success) {
      showToast(`${t("sidepanel_executedPrefix", "Executed:")} ${chainName}`);
    } else if (response?.error) {
      showToast(response.error, true);
    }
  } catch (e) {
    showToast(t("sidepanel_executionFailed", "Execution failed"), true);
  } finally {
    if (btn) btn.classList.remove("is-running");
  }
}

async function runTemplate(templateKey, templateName) {
  const btn = document.querySelector(`[data-template-key="${templateKey}"] .btn-run`);
  if (btn) btn.classList.add("is-running");
  try {
    showToast(t("toast_templateTesting", "正在试跑模板：$1...", templateName));
    const win = await chrome.windows.getCurrent();
    const response = await chrome.runtime.sendMessage({
      action: "executeTemplate",
      templateKey,
      windowId: win && win.id,
      expectWebTab: true,
    });
    if (response && response.reason === "noWebTab") {
      showToast(t("toast_noWebTarget", "没有可作用的网页：请先打开一个网页标签页再运行"), true);
    } else if (response?.hadErrors) {
      showToast(
        t("msg_chainErrors", `Chain ${templateName}: ${response.errorCount} action(s) failed`, [templateName, String(response.errorCount)]),
        true
      );
    } else if (response?.cancelled) {
      showToast(t("progress_cancelled", "Stopped"));
    } else if (response && response.success) {
      showToast(t("toast_templateSuccess", "模板已成功执行"));
    } else if (response?.error) {
      showToast(response.error, true);
    }
  } catch (e) {
    showToast(t("sidepanel_executionFailed", "Execution failed"), true);
  } finally {
    if (btn) btn.classList.remove("is-running");
  }
}

async function addTemplate(templateKey) {
  try {
    const response = await chrome.runtime.sendMessage({
      action: "addTemplateToChains",
      templateKey,
    });
    if (response && response.success) {
      showToast(t("sidepanel_templateAdded", "模板已添加至动作链"));
      await loadChains();
      switchTab("chains");
    } else if (response?.error) {
      showToast(response.error, true);
    }
  } catch (e) {
    showToast(t("sidepanel_executionFailed", "Execution failed"), true);
  }
}

function switchTab(tab) {
  currentTab = tab;
  const tabChainsBtn = document.getElementById("tabMyChains");
  const tabTplsBtn = document.getElementById("tabTemplates");
  const chainsList = document.getElementById("chainsList");
  const tplsList = document.getElementById("templatesList");
  const catFilters = document.getElementById("sidepanelCategories");
  const searchInput = document.getElementById("searchInput");
  const searchLabel = document.querySelector('label[for="searchInput"]');

  if (tab === "chains") {
    tabChainsBtn?.classList.add("active");
    tabChainsBtn?.setAttribute("aria-selected", "true");
    tabTplsBtn?.classList.remove("active");
    tabTplsBtn?.setAttribute("aria-selected", "false");
    chainsList?.classList.remove("d-none");
    tplsList?.classList.add("d-none");
    catFilters?.classList.add("d-none");
    if (searchInput) searchInput.setAttribute("placeholder", t("sidepanel_searchPlaceholder", "Search chains..."));
    if (searchLabel) searchLabel.textContent = t("sidepanel_searchPlaceholder", "Search chains...");
  } else {
    tabTplsBtn?.classList.add("active");
    tabTplsBtn?.setAttribute("aria-selected", "true");
    tabChainsBtn?.classList.remove("active");
    tabChainsBtn?.setAttribute("aria-selected", "false");
    tplsList?.classList.remove("d-none");
    chainsList?.classList.add("d-none");
    catFilters?.classList.remove("d-none");
    renderTemplateCategories();
    if (searchInput) searchInput.setAttribute("placeholder", t("sidepanel_searchTemplatesPlaceholder", "Search templates or actions..."));
    if (searchLabel) searchLabel.textContent = t("sidepanel_searchTemplatesPlaceholder", "Search templates or actions...");
  }
  renderCurrentView();
}

document.addEventListener("DOMContentLoaded", async () => {
  await loadLocaleMessages();
  applyTextDirection(panelLocale);
  applyI18n();
  await loadChains();

  const searchInput = document.getElementById("searchInput");
  const clearBtn = document.getElementById("clearSearchBtn");

  // Rows execute only through their explicit buttons, but keyboard users should
  // still move between rows with the arrow keys.
  const bindListKeyboardNavigation = (listId) => {
    const list = document.getElementById(listId);
    if (!list) return;
    list.addEventListener("keydown", (e) => {
      const item = e.target.closest?.(".chain-item");
      if (!item || !list.contains(item)) return;
      if (e.key === "Escape") {
        e.preventDefault();
        searchInput?.focus();
        return;
      }
      if (e.key !== "ArrowDown" && e.key !== "ArrowUp") return;
      e.preventDefault();
      const items = [...list.querySelectorAll(".chain-item")];
      const index = items.indexOf(item);
      const next = items[index + (e.key === "ArrowDown" ? 1 : -1)];
      if (!next) {
        if (e.key === "ArrowUp") searchInput?.focus();
        return;
      }
      const selector = e.target.classList.contains("btn-edit-chain")
        ? ".btn-edit-chain"
        : e.target.classList.contains("btn-add-template")
          ? ".btn-add-template"
          : ".btn-run";
      (next.querySelector(selector) || next.querySelector(".btn-run"))?.focus();
    });
  };
  bindListKeyboardNavigation("chainsList");
  bindListKeyboardNavigation("templatesList");

  searchInput?.addEventListener("input", () => {
    if (searchInput.value.trim()) {
      clearBtn?.classList.remove("d-none");
    } else {
      clearBtn?.classList.add("d-none");
    }
    renderCurrentView();
  });

  searchInput?.addEventListener("keydown", async (e) => {
    if (e.key === "Enter") {
      e.preventDefault();
      // Execute the first item in current view
      const firstRunBtn = document.querySelector(
        currentTab === "chains" ? "#chainsList .chain-item .btn-run" : "#templatesList .chain-item .btn-run"
      );
      if (firstRunBtn) firstRunBtn.click();
    } else if (e.key === "ArrowDown") {
      e.preventDefault();
      // Cards are not focusable anymore (only their buttons are); move keyboard
      // focus to the first explicit action instead of a non-focusable row.
      const firstRunBtn = document.querySelector(
        currentTab === "chains" ? "#chainsList .chain-item .btn-run" : "#templatesList .chain-item .btn-run"
      );
      firstRunBtn?.focus();
    } else if (e.key === "Escape") {
      if (searchInput.value) {
        searchInput.value = "";
        clearBtn?.classList.add("d-none");
        renderCurrentView();
      }
    }
  });

  clearBtn?.addEventListener("click", () => {
    if (searchInput) searchInput.value = "";
    clearBtn.classList.add("d-none");
    renderCurrentView();
  });

  document.getElementById("tabMyChains")?.addEventListener("click", () => switchTab("chains"));
  document.getElementById("tabTemplates")?.addEventListener("click", () => switchTab("templates"));

  document.getElementById("openOptionsBtn")?.addEventListener("click", () => openOptions());
  document.getElementById("addChainLink")?.addEventListener("click", () => openOptions());

  chrome.storage.onChanged.addListener((changes, area) => {
    if (area === "local") {
      (async () => {
        try {
          if (changes.localeOverride) {
            await loadLocaleMessages();
            applyTextDirection(panelLocale);
            applyI18n();
            // Rows and template cards were built with the previous locale;
            // re-render them (and the tab-specific search placeholder) too.
            switchTab(currentTab);
          }
          if (changes.hotkeyChainConfig) {
            await loadChains();
          }
        } catch (e) {}
      })();
    }
  });
});
