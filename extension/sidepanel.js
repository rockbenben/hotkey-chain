// Side Panel Controller for Hotkey Chain Extension

const isPopupMode = new URLSearchParams(window.location.search).get("mode") === "popup";

let currentConfig = { chains: {}, chainOrder: [] };
let chainIndex = null;
let showChainRows;
let runHistory = [];
let activeTabContext = { url: "", hasSelection: false, hasMedia: false };
let rankedReasons = new Map();

let currentTab = "chains";
let currentTemplateCategory = "all";
let quickPinExpanded = false;
const QUICK_PIN_LIMIT = 8;

const REASON_LABELS = {
  url: ["sidepanel_badge_thisSite", "This site"],
  selection: ["sidepanel_badge_selection", "Selection"],
  media: ["sidepanel_badge_media", "Media"],
  recent: ["sidepanel_badge_recent", "Recent"],
};

function shortcutForChain(chainKey) {
  const name = hotkeyChainCommandName(
    chainKey,
    chainIndex?.keys || getOrderedKeys(),
    currentConfig,
    commandShortcuts
  );
  return name ? commandShortcuts.get(name) || "" : "";
}

async function applyPanelLocale(locale) {
  await loadLocaleMessages(locale);
  chainIndex = null;
  applyTextDirection(localeOverrideMap ? localeOverride : "auto");
  applyI18n();
}

function sidepanelCategoryOf(actionType) {
  return typeof chainCategoryOf === "function" ? chainCategoryOf(actionType) : "advanced";
}

let panelWindowId;
let contextRequest = 0;
async function refreshActiveTabContext() {
  const request = ++contextRequest;
  try {
    const ctx = await chrome.runtime.sendMessage({
      action: "getActiveTabContext",
      windowId: panelWindowId,
    });
    if (request === contextRequest && ctx && typeof ctx === "object") {
      const next = {
        url: String(ctx.url || ""),
        hasSelection: Boolean(ctx.hasSelection),
        hasMedia: Boolean(ctx.hasMedia),
      };
      const changed =
        next.url !== activeTabContext.url ||
        next.hasSelection !== activeTabContext.hasSelection ||
        next.hasMedia !== activeTabContext.hasMedia;
      activeTabContext = next;
      if (changed) {
        if (chainIndex) rankedReasons = chainContextReasons(chainIndex.keys, currentConfig.chains, activeTabContext, runHistory);
        if (currentTab !== "templates") renderCurrentView();
      }
    }
  } catch (e) {
    // Keep existing context on transient errors.
  }
}

async function loadChains(config) {
  try {
    if (!config) {
      [config] = await Promise.all([chrome.runtime.sendMessage({ action: "getConfig" }), refreshCommandShortcuts()]);
    }
    if (config && config.chains) {
      currentConfig = config;
      chainIndex = null;
    }
    renderCurrentView();
  } catch (e) {
    console.error("Failed to load chains in side panel:", e);
  }
}

const runningItems = new Set();
function runKey({ templateKey, chainKey }) {
  return templateKey ? "template:" + templateKey : "chain:" + chainKey;
}

function updateRunButton(button, key) {
  const running = runningItems.has(key);
  button.classList.toggle("is-running", running);
  button.ariaBusy = button.ariaDisabled = running ? "true" : null;
}

function getOrderedKeys() {
  return getOrderedChainKeys(currentConfig);
}

function rowActionSelector(control) {
  const action = ["btn-edit-chain", "btn-add-template", "btn-pin-chain"].find(cls => control.classList.contains(cls));
  return action ? `.${action}` : ".btn-run";
}

function renderCurrentView() {
  const searching = !!document.getElementById("searchInput").value.trim();
  document.getElementById("quickHint").hidden = searching;
  document.getElementById("numberHint").hidden = searching;
  const control = document.activeElement;
  const row = control.closest(".chain-item");
  const list = row?.parentElement;
  const index = row ? [...list.children].indexOf(row) : -1;
  if (currentTab === "templates") renderTemplates();
  else renderChains();

  getVisibleRows().forEach((item, index) => {
    const number = !searching && index < 9 ? String(index + 1) : "";
    const badge = item.querySelector(".chain-index-kbd");
    badge.textContent = number;
    badge.classList.toggle("d-none", !number);
    const button = item.querySelector(".btn-run");
    button.ariaKeyShortcuts = number || null;
    updateRunButton(button, runKey(item.dataset));
  });

  if (row && document.activeElement !== control) {
    const rows = [...list.children];
    const key = row.dataset.chainKey ? "chainKey" : "templateKey";
    const same = rows.find(item => item.dataset[key] === row.dataset[key]);
    const target = same || rows[index] || rows.at(-1);
    (target?.querySelector(rowActionSelector(control)) || document.getElementById("searchInput")).focus();
  }
}

function renderTemplateCategories() {
  const container = document.getElementById("sidepanelCategories");
  if (!container) return;
  container.innerHTML = Object.entries(TEMPLATE_CATEGORIES).map(([id, cat]) => {
    const active = currentTemplateCategory === id;
    const label = id === "all" ? t("sidepanel_filterAll", "全部") : t(cat.nameKey, cat.fallback);
    return `<button type="button" class="cat-pill" aria-pressed="${active}" data-category="${escapeHtml(id)}">${escapeHtml(label)}</button>`;
  }).join("");

  container.querySelectorAll(".cat-pill").forEach((btn) => {
    btn.addEventListener("click", () => {
      currentTemplateCategory = btn.dataset.category;
      for (const pill of container.children) {
        pill.setAttribute("aria-pressed", String(pill === btn));
      }
      document.querySelector(".sidepanel-main").scrollTop = 0;
      renderCurrentView();
    });
  });
}

function actionLabel(type) {
  return t(`actionName_${type}`, type);
}

function renderChains() {
  const main = document.querySelector("#panelResults");
  const chainsList = document.getElementById("chainsList");
  const suggestedSection = document.getElementById("suggestedTemplatesSection");
  const suggestedList = document.getElementById("suggestedTemplatesList");
  const emptyState = document.getElementById("emptyState");
  const chainCountEl = document.getElementById("chainCount");
  const query = document.getElementById("searchInput")?.value || "";
  const trimmed = query.trim();
  if (!chainIndex) {
    const rawOrder = getOrderedKeys();
    rankedReasons = chainContextReasons(rawOrder, currentConfig.chains, activeTabContext, runHistory);
    chainIndex = createChainIndex(currentConfig.chains, rawOrder, t, actionLabel);
    showChainRows = createChainList(chainsList, createChainRow);
  }
  let allKeys = chainIndex.keys;
  if (currentTab === "pinned") {
    allKeys = allKeys.filter(key => currentConfig.chains[key].pinToMenu);
  } else if (currentTab === "recent") {
    allKeys = [...new Set(runHistory.map(entry => entry?.chainKey).filter(key => chainIndex.names.has(key)))];
  }
  let matchingKeys = allKeys;
  if (trimmed) {
    const matches = new Set(chainIndex.search(query, currentConfig, commandShortcuts));
    matchingKeys = allKeys.filter(key => matches.has(key));
  }

  renderQuickPinDock(!trimmed && currentTab === "chains" ? chainIndex.keys.filter(key => currentConfig.chains[key]?.pinToMenu) : []);

  if (chainCountEl) {
    const count = trimmed ? `${matchingKeys.length} / ${allKeys.length}` : allKeys.length;
    chainCountEl.textContent = `${count} ${t("sidepanel_chainsSuffix", "chains")}`;
  }

  const allMetas = typeof CHAIN_TEMPLATES_METAS !== "undefined" ? CHAIN_TEMPLATES_METAS : [];
  let suggested = { templates: [], mode: "none" };
  if (currentTab === "chains" && (allKeys.length || trimmed) && typeof findSuggestedTemplates === "function") {
    suggested = findSuggestedTemplates(allMetas, activeTabContext, query, t, rankedReasons);
  }
  if (suggested.mode === "search" && matchingKeys.length > 0) {
    const matchedNames = new Set(matchingKeys.map((k) => (chainIndex.names.get(k) || "").trim().toLowerCase()));
    const deduped = suggested.templates.filter((tpl) => !matchedNames.has(t(tpl.nameKey, tpl.fallback).trim().toLowerCase()));
    suggested = { templates: deduped, mode: deduped.length ? "search" : "none" };
  }

  const suggestionsFirst = !isPopupMode && suggested.mode === "context";
  if (suggestedSection && suggestedList) {
    suggestedList.innerHTML = "";
    if (suggested.templates.length > 0) {
      if (main && suggestionsFirst) {
        main.insertBefore(suggestedSection, chainsList);
      } else if (chainsList) {
        chainsList.after(suggestedSection);
      }
      suggested.templates.forEach(tpl => suggestedList.appendChild(createTemplateRow(tpl)));
      suggestedSection.classList.remove("d-none");
    } else {
      suggestedSection.classList.add("d-none");
    }
  }

  if (matchingKeys.length === 0) {
    chainsList.innerHTML = "";
    if (suggested.templates.length > 0) {
      emptyState.classList.add("d-none");
    } else {
      showEmptyState(allKeys.length === 0);
    }
    return;
  }

  emptyState.classList.add("d-none");
  showChainRows(matchingKeys);

  [...chainsList.children].forEach(row => {
    const key = row.dataset.chainKey;
    row.dataset.chainName = chainIndex.names.get(key) || "";
    const reasonEl = row.querySelector(".reason-chip");
    if (reasonEl) {
      const reason = !trimmed && currentTab !== "recent" ? rankedReasons.get(key) : null;
      const spec = reason ? REASON_LABELS[reason] : null;
      if (spec) {
        reasonEl.textContent = t(spec[0], spec[1]);
        reasonEl.classList.remove("d-none");
      } else {
        reasonEl.textContent = "";
        reasonEl.classList.add("d-none");
      }
    }
  });
}

const launchIcons = {
  page_ops: "file-earmark-text", tab_mgmt: "layers", window_mgmt: "window-stack",
  content: "clipboard", ai: "stars", media: "play-circle", zoom: "zoom-in",
  flow: "diagram-3", execute_command: "keyboard", extension: "puzzle", advanced: "lightning-charge",
};

function renderQuickPinDock(pinnedKeys) {
  const section = document.getElementById("quickPinDock");
  const grid = document.getElementById("quickPinGrid");
  const moreBtn = document.getElementById("quickPinToggleMore");
  if (!section || !grid) return;
  if (!pinnedKeys.length) {
    section.classList.add("d-none");
    grid.innerHTML = "";
    return;
  }
  const hasOverflow = pinnedKeys.length > QUICK_PIN_LIMIT;
  const shown = hasOverflow && !quickPinExpanded ? pinnedKeys.slice(0, QUICK_PIN_LIMIT) : pinnedKeys;
  grid.innerHTML = "";
  for (const key of shown) {
    const chain = currentConfig.chains[key];
    if (!chain) continue;
    const cat = sidepanelCategoryOf((chain.actions || [])[0]?.type);
    const customIcon = typeof sanitizeChainIcon === "function" ? sanitizeChainIcon(chain.icon) : "";
    const name = chainIndex?.names.get(key) || chain.name || "";
    const shortcut = shortcutForChain(key);
    const tooltip = shortcut ? `${name} (${shortcut})` : name;
    const btn = document.createElement("button");
    btn.type = "button";
    btn.className = "quick-pin-tile";
    btn.dataset.chainKey = key;
    btn.title = tooltip;
    btn.setAttribute("aria-label", `${t("sidepanel_runChain", "Run")} · ${name}`);
    btn.innerHTML = `
      <span class="quick-pin-glyph" data-cat="${escapeHtml(cat)}" aria-hidden="true">${
        customIcon
          ? `<span class="launch-emoji">${escapeHtml(customIcon)}</span>`
          : `<i class="bi bi-${launchIcons[cat] || "lightning-charge"}"></i>`
      }</span>
      <span class="quick-pin-label">${escapeHtml(name)}</span>
    `;
    updateRunButton(btn, runKey(btn.dataset));
    btn.addEventListener("click", () => void runChainRequest(btn.dataset, name));
    grid.appendChild(btn);
  }
  if (moreBtn) {
    if (hasOverflow) {
      moreBtn.classList.remove("d-none");
      moreBtn.textContent = quickPinExpanded
        ? t("quick_pinLess", "Show less")
        : t("actions_more", "+$1 more", String(pinnedKeys.length - QUICK_PIN_LIMIT));
      moreBtn.setAttribute("aria-expanded", String(quickPinExpanded));
      moreBtn.onclick = () => {
        quickPinExpanded = !quickPinExpanded;
        renderQuickPinDock(pinnedKeys);
      };
    } else {
      moreBtn.classList.add("d-none");
    }
  }
  section.classList.remove("d-none");
}

function createChainRow(key) {
  const chain = currentConfig.chains[key];
  const item = document.createElement("div");
  item.className = "chain-item";
  item.dataset.chainKey = key;

  const actionCount = (chain.actions || []).length;
  const shortcutText = shortcutForChain(key) || "";
  const hasAi = (chain.actions || []).some(action => requiresAi(action.type));
  const aiBadge = hasAi
    ? `<span class="chain-badge ai-chip" title="${escapeHtml(t("badge_requiresAi", "需浏览器内置 AI"))}"><i class="bi bi-cpu me-1" aria-hidden="true"></i>AI</span>`
    : "";

  const scheduleBadge = Number(chain.scheduleMinutes) > 0
    ? `<span class="chain-badge" title="⏰ ${chain.scheduleMinutes}m"><i class="bi bi-clock me-1"></i>${chain.scheduleMinutes}m</span>`
    : "";
  const countdownBadge = Number(chain.countdownSeconds) > 0
    ? `<span class="chain-badge" title="⏳ ${chain.countdownSeconds}s"><i class="bi bi-stopwatch me-1"></i>${chain.countdownSeconds}s</span>`
    : "";
  const autoRunBadge = String(chain.autoRunPatterns || "").trim()
    ? `<span class="chain-badge" title="⚡ URL"><i class="bi bi-lightning-charge"></i></span>`
    : "";

  const firstType = (chain.actions || [])[0]?.type;
  const cat = sidepanelCategoryOf(firstType);
  const customIcon = typeof sanitizeChainIcon === "function" ? sanitizeChainIcon(chain.icon) : "";
  const chainName = chainIndex.names.get(key);
  item.dataset.chainName = chainName;
  const description = String(chain.description || "").trim();
  const actionLabels = (chain.actions || []).map((a) => actionLabel(a.type));
  const stepSummary = actionLabels.join(" · ");
  // Default chains carry no description. A bare "3 个动作" hides what will run;
  // the first steps (with a full-length tooltip) let a new user judge before clicking.
  const shownSteps = actionLabels.slice(0, 3).join(" · ") + (actionLabels.length > 3 ? ` +${actionLabels.length - 3}` : "");
  const metaText = description || shownSteps || `${actionCount} ${t("sidepanel_actionsSuffix", "actions")}`;
  const fullText = description || stepSummary || metaText;
  const pinLabel = chain.pinToMenu ? t("quick_unpin", "Unpin from context menu") : t("tooltip_pinToMenu", "Show in right-click menu");
  const pin = isPopupMode ? `<button type="button" class="btn-pin-chain" title="${escapeHtml(pinLabel)}" aria-label="${escapeHtml(pinLabel)} · ${escapeHtml(chainName)}" aria-pressed="${!!chain.pinToMenu}">
    <i class="bi bi-pin-angle${chain.pinToMenu ? "-fill" : ""}" aria-hidden="true"></i></button>` : "";
  const launchVisual = customIcon
    ? `<span class="launch-emoji">${escapeHtml(customIcon)}</span>`
    : `<i class="bi bi-${launchIcons[cat] || "lightning-charge"}"></i>`;
  item.innerHTML = `
    ${isPopupMode ? `<span class="launch-icon" data-cat="${cat}" aria-hidden="true">${launchVisual}</span>` : ""}
    <div class="chain-info">
      <div class="chain-title-row">
        <kbd class="chain-index-kbd d-none" aria-hidden="true"></kbd>
        ${customIcon ? `<span class="chain-emoji" aria-hidden="true">${escapeHtml(customIcon)}</span>` : `<span class="chain-cat-dot" data-cat="${escapeHtml(cat)}" aria-hidden="true"></span>`}
        <span class="chain-name" title="${escapeHtml(chainName)}">${escapeHtml(chainName)}</span>
        <span class="reason-chip d-none"></span>
        ${isPopupMode && key === currentConfig.defaultChain ? `<i class="bi bi-star-fill launch-default" title="${escapeHtml(t("tooltip_defaultChain", "Default"))}" aria-label="${escapeHtml(t("tooltip_defaultChain", "Default"))}"></i>` : ""}
        ${aiBadge}
        ${shortcutText ? `<kbd class="chain-kbd" dir="ltr">${escapeHtml(shortcutText)}</kbd>` : ""}
        ${scheduleBadge}
        ${countdownBadge}
        ${autoRunBadge}
      </div>
      <div class="chain-desc" title="${escapeHtml(fullText)}">${escapeHtml(metaText)}</div>
    </div>
    <div class="chain-actions-btns">
      ${pin}
      <button type="button" class="btn-edit-chain" data-chain-key="${escapeHtml(key)}" title="${escapeHtml(t("sidepanel_editChain", "编辑动作链"))}" aria-label="${escapeHtml(t("sidepanel_editChain", "编辑动作链"))} · ${escapeHtml(chainName)}">
        <i class="bi bi-pencil" aria-hidden="true"></i>
      </button>
      <button type="button" class="btn-run" data-chain-key="${escapeHtml(key)}" title="${escapeHtml(t("sidepanel_runChain", "Run"))}" aria-label="${escapeHtml(t("sidepanel_runChain", "Run"))} · ${escapeHtml(chainName)}">
        <i class="bi bi-play-fill" aria-hidden="true"></i>
        <span>${t("sidepanel_runChain", "Run")}</span>
      </button>
    </div>
  `;

  item.onclick = event => {
    if (!event.target.closest("button:not(.btn-run)")) void runChainRequest(item.dataset, item.dataset.chainName);
  };

  item.querySelector(".btn-pin-chain")?.addEventListener("click", async event => {
    const button = event.currentTarget;
    if (button.ariaDisabled === "true") return;
    button.ariaDisabled = "true";
    try {
      const response = await chrome.runtime.sendMessage({ action: "setMenuPin", chainKey: key, pinned: !chain.pinToMenu });
      if (!response?.success) throw new Error();
    } catch {
      showToast(t("transfer_failed", "Please try again."), true);
    } finally {
      button.removeAttribute("aria-disabled");
    }
  });
  item.querySelector(".btn-edit-chain").onclick = async () => {
    await chrome.runtime.sendMessage({ action: "openEditChain", chainKey: key });
    if (isPopupMode) window.close();
  };
  return item;
}

function createTemplateRow(tpl) {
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
        <kbd class="chain-index-kbd d-none" aria-hidden="true"></kbd>
        <i class="bi ${escapeHtml(tpl.icon || "bi-stars")} me-1" aria-hidden="true"></i>
        <span class="chain-name" title="${escapeHtml(tplName)}">${escapeHtml(tplName)}</span>
        ${aiBadge}
      </div>
      <div class="chain-desc" title="${escapeHtml(tplDesc)}">
        <span class="chain-badge">${escapeHtml(catLabel)}</span> ${escapeHtml(tplDesc)}
      </div>
    </div>
    <div class="chain-actions-btns">
      <button type="button" class="btn-add-template" data-template-key="${escapeHtml(tpl.key)}" title="${escapeHtml(t("sidepanel_addTemplate", "添加到动作链"))}" aria-label="${escapeHtml(t("sidepanel_addTemplate", "添加到动作链"))} · ${escapeHtml(tplName)}">
        <i class="bi bi-plus-lg" aria-hidden="true"></i>
      </button>
      <button type="button" class="btn-run" data-template-key="${escapeHtml(tpl.key)}" aria-label="${escapeHtml(t("sidepanel_runChain", "Run"))} · ${escapeHtml(tplName)}">
        <i class="bi bi-play-fill" aria-hidden="true"></i>
        <span>${t("sidepanel_runChain", "Run")}</span>
      </button>
    </div>
  `;

  item.onclick = event => {
    if (!event.target.closest("button:not(.btn-run)")) void runChainRequest(item.dataset, tplName);
  };

  item.querySelector(".btn-add-template").onclick = () => addTemplate(tpl.key);
  return item;
}

function renderTemplates() {
  const templatesList = document.getElementById("templatesList");
  const emptyState = document.getElementById("emptyState");
  const chainCountEl = document.getElementById("chainCount");
  const query = document.getElementById("searchInput").value;
  const allMetas = CHAIN_TEMPLATES_METAS;
  const category = currentTemplateCategory === "all" ? allMetas
    : allMetas.filter(tpl => tpl.category === currentTemplateCategory);
  const filtered = searchTemplates(category, query, t);

  if (chainCountEl) {
    chainCountEl.textContent = `${filtered.length} / ${allMetas.length} ${t("sidepanel_tab_templates", "模板")}`;
  }

  if (filtered.length === 0) {
    templatesList.innerHTML = "";
    showEmptyState(false);
    return;
  }

  emptyState.classList.add("d-none");
  templatesList.innerHTML = "";

  filtered.forEach(tpl => templatesList.appendChild(createTemplateRow(tpl)));
}

function escapeHtml(str) {
  return String(str).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
}

function showEmptyState(emptyList) {
  const box = document.getElementById("emptyState");
  const button = document.getElementById("emptyActionBtn");
  const templates = currentTab === "templates";
  let icon = "search";
  let message;
  if (emptyList && currentTab === "chains") {
    icon = "inboxes";
    message = t("sidepanel_noChains");
    button.textContent = t("guide_open");
    button.onclick = openQuickStart;
  } else if (emptyList) {
    const pinned = currentTab === "pinned";
    icon = pinned ? "pin-angle" : "clock-history";
    message = t(pinned ? "quick_pinHint" : "quick_noRecent");
    button.textContent = t("sidepanel_tab_chains");
    button.onclick = () => clearSearch("chains");
  } else {
    message = t(templates ? "sidepanel_noTemplatesMatches" : "sidepanel_noMatches");
    button.textContent = t("tmpl_gallery_empty_reset");
    button.onclick = () => {
      if (templates) currentTemplateCategory = "all";
      clearSearch();
    };
  }
  box.querySelector("i").className = `bi text-muted fs-1 mb-2 bi-${icon}`;
  box.querySelector("p").textContent = message;
  box.classList.remove("d-none");
}

function openQuickStart() {
  chrome.runtime.sendMessage({ action: "openQuickStart" }).catch(() => {});
}

let toastTimer = null;
function showToast(text, isError = false, warning = false, canManageDownloads = false) {
  const toast = document.getElementById("statusToast");
  const textEl = document.getElementById("statusText");
  if (!toast || !textEl) return;

  textEl.textContent = text;
  toast.querySelector("button").hidden = !canManageDownloads;
  toast.className = `status-toast ${isError ? "error" : warning ? "warning" : ""}`;
  toast.classList.remove("d-none");

  if (toastTimer) clearTimeout(toastTimer);
  toastTimer = setTimeout(() => {
    toast.classList.add("d-none");
  }, isError || warning || canManageDownloads ? 6000 : 2500);
}

async function runChainRequest(payload, chainName) {
  const key = runKey(payload);
  if (runningItems.has(key)) return;
  const selector = payload.templateKey
    ? '[data-template-key="' + CSS.escape(payload.templateKey) + '"]'
    : '[data-chain-key="' + CSS.escape(payload.chainKey) + '"]';
  const refresh = () => document.querySelectorAll(selector + " .btn-run, .quick-pin-tile" + selector)
    .forEach(button => updateRunButton(button, key));
  const request = payload.templateKey
    ? { action: "executeTemplate", templateKey: payload.templateKey }
    : { action: "executeChain", chainKey: payload.chainKey };
  runningItems.add(key);
  refresh();
  try {
    const response = await chrome.runtime.sendMessage({
      ...request,
      windowId: panelWindowId,
      activeTabOnly: true,
      expectWebTab: true,
      fireAndForget: isPopupMode,
    });
    if (isPopupMode && (response?.started || response?.success)) {
      window.close();
      return;
    }
    const notice = runNotice(response, chainName);
    if (notice) {
      showToast(notice.text, notice.failed, notice.warning, notice.canManageDownloads);
    } else {
      showToast(`${t("sidepanel_executedPrefix", "Executed:")} ${chainName}`);
    }
  } catch (e) {
    showToast(t("sidepanel_executionFailed", "Execution failed"), true);
  } finally {
    runningItems.delete(key);
    refresh();
  }
}

async function addTemplate(templateKey) {
  try {
    if (!await requestChainAddition({ action: "addTemplateToChains", templateKey })) return;
    showToast(t("sidepanel_templateAdded", "模板已添加至动作链"));
    clearSearch("chains");
  } catch (error) {
    showToast(t("toast_saveFailed", "保存失败: $1", error.message), true);
  }
}

function getVisibleRows() {
  return [...document.querySelectorAll(".sidepanel-main .chain-item")].filter(
    (row) => !row.closest(".d-none")
  );
}

function clearSearch(tab = currentTab) {
  document.getElementById("searchInput").value = "";
  switchTab(tab);
}

function switchTab(tab, focusSearch = true) {
  currentTab = tab;
  document.querySelector(".sidepanel-main").scrollTop = 0;
  const templates = tab === "templates";
  for (const button of document.querySelectorAll(".nav-tab")) {
    const selected = button.dataset.tab === tab;
    button.classList.toggle("active", selected);
    button.setAttribute("aria-selected", String(selected));
    button.tabIndex = selected ? 0 : -1;
    if (selected) document.getElementById("panelResults").setAttribute("aria-labelledby", button.id);
  }
  document.getElementById("chainsList").classList.toggle("d-none", templates);
  document.getElementById("templatesList").classList.toggle("d-none", !templates);
  document.getElementById("sidepanelCategories").classList.toggle("d-none", !templates);
  if (templates) {
    document.getElementById("suggestedTemplatesSection").classList.add("d-none");
    document.getElementById("quickPinDock")?.classList.add("d-none");
    renderTemplateCategories();
  }
  const searchInput = document.getElementById("searchInput");
  const placeholder = templates ? t("sidepanel_searchTemplatesPlaceholder", "Find templates")
    : isPopupMode ? t("quick_search", "Find a chain, action or shortcut") : t("sidepanel_searchPlaceholder", "Search chains…");
  searchInput.placeholder = placeholder;
  document.querySelector('label[for="searchInput"]').textContent = placeholder;
  renderCurrentView();
  if (focusSearch) searchInput.focus();
}

document.addEventListener("DOMContentLoaded", async () => {
  const openManager = async () => {
    await chrome.runtime.openOptionsPage();
    if (isPopupMode) window.close();
  };
  document.getElementById("openOptionsBtn").onclick = openManager;
  document.getElementById("brandHomeBtn").onclick = openManager;
  document.getElementById("newChainBtn").onclick = async () => {
    await chrome.runtime.sendMessage({ action: "openNewChain" });
    if (isPopupMode) window.close();
  };
  if (isPopupMode) {
    document.querySelector("#tabMyChains span").dataset.i18n = "sidepanel_filterAll";
    document.querySelector("#tabTemplates span").dataset.i18n = "quick_templates";
    document.getElementById("searchInput").dataset.i18nPlaceholder = "quick_search";
    document.querySelector('label[for="searchInput"]').dataset.i18n = "quick_search";
  }
  panelWindowId = (await chrome.windows.getCurrent()).id;
  await applyPanelLocale();
  document.querySelector("#statusToast button").onclick = openChromeDownloads;
  const guide = document.getElementById("panelGuide");
  guide.hidden = !(await chrome.storage.local.get("showQuickStart")).showQuickStart;
  document.getElementById("startGuide").onclick = openQuickStart;
  guide.querySelector(".btn-close").onclick = () => {
    chrome.storage.local.remove("showQuickStart");
    document.getElementById("searchInput").focus();
  };
  runHistory = await readRunHistory().catch(() => []);
  await loadChains();

  const searchInput = document.getElementById("searchInput");
  searchInput?.focus();
  void refreshActiveTabContext();

  const dockBtn = document.getElementById("dockSidePanelBtn");
  if (dockBtn && isPopupMode && chrome.sidePanel?.open) {
    dockBtn.classList.remove("d-none");
    dockBtn.addEventListener("click", async () => {
      try {
        await openCurrentSidePanel(panelWindowId);
        window.close();
      } catch (e) {
        showToast(e.message || t("toast_executeFailed", "Execution failed"), true);
      }
    });
  }

  document.addEventListener("keydown", (e) => {
    if (!isPlainKey(e) || e.repeat) return;
    if (!/^[1-9]$/.test(e.key)) return;
    if ((searchInput?.value || "").trim().length > 0) return;
    const active = document.activeElement;
    if (
      active &&
      active !== searchInput &&
      (active.tagName === "INPUT" || active.tagName === "TEXTAREA" || active.isContentEditable)
    ) {
      return;
    }
    const runBtn = getVisibleRows()[Number(e.key) - 1]?.querySelector(".btn-run");
    if (runBtn) {
      e.preventDefault();
      runBtn.click();
    }
  });

  // Rows execute on click outside action buttons; arrow keys move focus between row controls.
  document.getElementById("panelResults").addEventListener("keydown", (e) => {
    if (!isPlainKey(e)) return;
    const item = e.target.closest?.(".chain-item");
    if (!item) return;
    if (e.key === "Escape") {
      e.preventDefault();
      searchInput?.focus();
      return;
    }
    if (e.key === "ArrowLeft" || e.key === "ArrowRight") {
      e.preventDefault();
      const forward = (e.key === "ArrowRight") !== (document.documentElement.dir === "rtl");
      const sibling = forward ? e.target.nextElementSibling : e.target.previousElementSibling;
      sibling?.focus();
      return;
    }
    if (!["ArrowDown", "ArrowUp", "Home", "End"].includes(e.key)) return;
    e.preventDefault();
    const items = getVisibleRows();
    const index = items.indexOf(item);
    const destination = { ArrowDown: index + 1, ArrowUp: index - 1, Home: 0, End: items.length - 1 };
    const next = items[destination[e.key]];
    if (!next) {
      if (e.key === "ArrowUp") searchInput?.focus();
      return;
    }
    const selector = rowActionSelector(e.target);
    (next.querySelector(selector) || next.querySelector(".btn-run"))?.focus();
  });

  searchInput?.addEventListener("input", () => {
    document.querySelector(".sidepanel-main").scrollTop = 0;
    renderCurrentView();
  });

  searchInput?.addEventListener("keydown", (e) => {
    if (!isPlainKey(e)) return;
    if (e.key === "Enter") {
      e.preventDefault();
      // Execute the first visible item in the active view.
      const firstRunBtn = getVisibleRows()[0]?.querySelector(".btn-run");
      if (firstRunBtn && !e.repeat) firstRunBtn.click();
    } else if (e.key === "ArrowDown") {
      e.preventDefault();
      const first = getVisibleRows()[0]?.querySelector(".btn-run");
      (first || document.getElementById("emptyActionBtn")).focus();
    }
  });


  const tabs = [...document.querySelectorAll(".nav-tab")].filter(tab => tab.getClientRects().length);
  tabs.forEach((button, index) => {
    button.addEventListener("click", event => switchTab(button.dataset.tab, event.detail !== 0));
    button.addEventListener("keydown", e => {
      if (!isPlainKey(e)) return;
      const forward = document.documentElement.dir === "rtl" ? -1 : 1;
      const next = { ArrowRight: index + forward, ArrowLeft: index - forward, Home: 0, End: tabs.length - 1 };
      if (!Object.hasOwn(next, e.key)) return;
      e.preventDefault();
      const target = tabs[(next[e.key] + tabs.length) % tabs.length];
      switchTab(target.dataset.tab, false);
      target.focus();
    });
  });

  chrome.storage.onChanged.addListener((changes, area) => {
    if (area === "local") {
      (async () => {
        try {
          if (changes.showQuickStart) guide.hidden = !changes.showQuickStart.newValue;
          if (changes.localeOverride) {
            await applyPanelLocale(changes.localeOverride.newValue || "auto");
            switchTab(currentTab, false);
          }
          if (changes.hotkeyChainConfig) {
            await loadChains(changes.hotkeyChainConfig.newValue);
          }
          if (changes.hotkeyChainRunHistory) {
            const entries = changes.hotkeyChainRunHistory.newValue;
            runHistory = Array.isArray(entries) ? entries : [];
            chainIndex = null;
            if (currentTab !== "templates") renderCurrentView();
          }
        } catch (e) {}
      })();
    }
  });

  if (!isPopupMode) {
    chrome.tabs?.onActivated?.addListener(async ({ windowId }) => {
      if (windowId !== panelWindowId) return;
      void refreshActiveTabContext();
      if (await refreshCommandShortcuts()) {
        chainIndex = null;
        if (currentTab !== "templates") renderCurrentView();
      }
    });
    chrome.tabs?.onUpdated?.addListener((_tabId, changeInfo, tab) => {
      if (tab?.windowId === panelWindowId && tab.active && (changeInfo.status === "complete" || changeInfo.url)) {
        void refreshActiveTabContext();
      }
    });
  }
});
