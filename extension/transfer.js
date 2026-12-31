(() => {
  const modal = document.getElementById("transferModal");
  const dialog = bootstrap.Modal.getOrCreateInstance(modal);
  const body = document.getElementById("transferBody");
  const footer = document.getElementById("transferFooter");
  const error = document.getElementById("transferError");
  const fileInput = document.getElementById("importFileInput");
  const modes = modal.querySelector(".transfer-modes");
  const esc = escapeHtmlAttr;
  let state;
  let opener;
  let saving = false;

  function button(id, label, icon, style = "outline-secondary") {
    return `<button id="${id}" type="button" class="btn btn-${style} btn-sm"><i class="bi bi-${icon}" aria-hidden="true"></i>${esc(label)}</button>`;
  }

  function note(text, icon = "info-circle", warning = false) {
    return `<div class="transfer-note${warning ? " attention" : ""}"><i class="bi bi-${icon}" aria-hidden="true"></i><span>${esc(text)}</span></div>`;
  }

  function summary(config, filename) {
    const keys = config.chainOrder;
    const count = keys.reduce((sum, k) => sum + config.chains[k].actions.length, 0);
    return `<div class="transfer-summary">
      <i aria-hidden="true" class="bi bi-filetype-json"></i>
      <div><strong dir="auto">${esc(filename)}</strong>
      <div>${keys.length} ${esc(t("sidepanel_chainsSuffix", "chains"))} · ${esc(formatActionCount(count))}</div></div>
    </div>`;
  }

  function contents(config, json) {
    const rows = config.chainOrder.map((key, i) => {
      const chain = config.chains[key];
      const tiles = chain.actions.slice(0, 4).map(action => actionTile(action.type, "tiny")).join("");
      const name = chainDisplayNameWith(chain, key, i, t);
      const row = `<bdi title="${esc(name)}">${esc(name)}</bdi>
        ${hasTransferTriggers(chain) ? `<span class="bi bi-alarm" role="img" aria-label="${esc(t("transfer_triggers", "Automatic triggers"))}"></span>` : ""}
        <span class="transfer-tiles" aria-hidden="true">${tiles}</span><span>${esc(formatActionCount(chain.actions.length))}</span>`;
      if (!chain.actions.length) return `<div class="transfer-row">${row}</div>`;
      return `<details><summary class="transfer-row"><i class="bi bi-chevron-down" aria-hidden="true"></i>${row}</summary>
        <ol>${chain.actions.map(action => `<li>${esc(ACTION_NAMES[action.type]?.() || action.type)}</li>`).join("")}</ol></details>`;
    }).join("");
    return `<div class="transfer-list" tabindex="0">${rows}</div>
      <details class="transfer-review"><summary>${esc(t("transfer_review", "Review JSON"))}</summary>
      <textarea dir="ltr" readonly spellcheck="false" aria-label="JSON">${esc(json)}</textarea></details>`;
  }

  function downloadLink(id, label, json, filename, style = "outline-secondary") {
    const url = URL.createObjectURL(new Blob([json], { type: "application/json" }));
    return `<a id="${id}" class="btn btn-${style} btn-sm" href="${url}" download="${esc(filename)}"><i class="bi bi-download" aria-hidden="true"></i>${esc(label)}</a>`;
  }

  function setFooter(html = "") {
    const previous = footer.querySelector("a[download]");
    if (previous) URL.revokeObjectURL(previous.href);
    footer.innerHTML = html;
    error.textContent = "";
  }

  function backupName() {
    return `hotkey-chain-config-${new Date().toISOString().slice(0, 10)}.json`;
  }

  function showExport(includeLinks = state.mode === "share") {
    const sharing = state.mode === "share";
    const selection = state.mode === "selection";
    const root = state.key;
    if (sharing && !currentConfig.chains[root]) return switchMode("backup");
    let payload = currentConfig;
    let linked = false;
    let filename = backupName();
    if (selection) {
      const bundle = selectionPayload(currentConfig, state.selected, true);
      linked = bundle.chainOrder.length > state.selected.length;
      payload = linked && !includeLinks ? selectionPayload(currentConfig, state.selected) : bundle;
      filename = "hotkey-chain-selection.json";
    } else if (sharing) {
      payload = sharePayload(currentConfig, root);
      linked = payload.chainOrder?.length > 1;
      if (linked && !includeLinks) payload = { type: "hotkey-chain", version: 1, chain: currentConfig.chains[root] };
      filename = `hotkey-chain-${(currentConfig.chains[root].name || "chain").replace(/[\\/:*?"<>|]/g, "_").slice(0, 50)}.json`;
    }
    const json = JSON.stringify(payload, null, 2);
    const { config, missing } = validateTransfer(payload);
    const picker = sharing && !editingChainId ? `<label class="transfer-picker">${esc(t("label_runChain", "Choose chain"))}
      <select id="transferChain" class="form-select form-select-sm">
        ${getOrderedKeys().map((key, index) => `<option value="${esc(key)}" ${key === root ? "selected" : ""}>${esc(chainDisplayNameWith(currentConfig.chains[key], key, index, t))}</option>`).join("")}
      </select></label>` : "";
    body.innerHTML = picker + summary(config, filename) +
      (linked ? `<label class="transfer-trigger"><input id="transferLinks" type="checkbox" ${includeLinks ? "checked" : ""}>${esc(t("transfer_linked", "Include linked chains"))}</label>` : "") +
      (missing ? note(t("transfer_missing", "Check missing chains"), "exclamation-triangle", true) : "") +
      (sharing || selection ? note(t("transfer_private", "Check private data before sharing."), "shield-lock", true)
        : note(t("transfer_scope", "Includes chains, order and shortcut assignments."))) +
      contents(config, json);
    body.querySelector("#transferLinks")?.addEventListener("change", event => {
      showExport(event.target.checked);
      body.querySelector("#transferLinks").focus();
    });
    body.querySelector("#transferChain")?.addEventListener("change", event => {
      switchMode("share", event.target.value);
      body.querySelector("#transferChain").focus();
    });
    setFooter(button("transferCopy", t("transfer_copy", "Copy JSON"), "copy") +
      downloadLink("transferDownload", t("transfer_download", "Download JSON"), json, filename, "primary"));
    footer.querySelector("#transferCopy").onclick = async () => {
      try {
        error.textContent = "";
        await navigator.clipboard.writeText(json);
        showMessage(t("content_textCopied", "Copied"));
      } catch {
        body.querySelector(".transfer-review").open = true;
        body.querySelector("textarea").select();
        error.textContent = t("transfer_failed", "Please try again.");
      }
    };
  }

  function showImport() {
    body.innerHTML = `<button id="transferDrop" type="button"><i class="bi bi-cloud-arrow-up" aria-hidden="true"></i>
      ${esc(t("transfer_drop", "Choose or drop a JSON file"))}</button>
      <label for="transferPaste" class="fw-semibold">${esc(t("transfer_paste", "Paste JSON"))}</label>
      <textarea id="transferPaste" dir="ltr" spellcheck="false" placeholder="{ … }"></textarea>`;
    setFooter(button("transferPreview", t("transfer_preview", "Preview import"), "eye", "primary"));
    const drop = body.querySelector("#transferDrop");
    const paste = body.querySelector("#transferPaste");
    const preview = footer.querySelector("button");
    preview.disabled = true;
    paste.oninput = () => {
      preview.disabled = !paste.value.trim();
      error.textContent = "";
    };
    preview.onclick = () => previewImport(paste.value, "JSON");
    drop.onclick = () => fileInput.click();
    drop.ondragover = event => {
      event.preventDefault();
      drop.classList.add("dragging");
    };
    drop.ondragleave = () => drop.classList.remove("dragging");
    drop.ondrop = event => {
      event.preventDefault();
      drop.classList.remove("dragging");
      readFile(event.dataTransfer.files);
    };
  }

  function invalidFile() {
    error.textContent = t("toast_importFailed", "Import failed: $1", t("error_invalidConfigFile", "Invalid configuration"));
  }

  async function readFile(files) {
    state = { mode: "import" };
    const active = state;
    try {
      if (files.length !== 1 || (!/\.json$/i.test(files[0].name) && files[0].type !== "application/json")) return invalidFile();
      const file = files[0];
      const text = await file.text();
      if (active === state) previewImport(text, file.name);
    } catch {
      if (active === state) invalidFile();
    }
  }

  function previewImport(text, filename) {
    let parsed, input;
    try {
      input = JSON.parse(text.trim());
      parsed = validateTransfer(input);
    } catch {
      return invalidFile();
    }
    state = { mode: "import", parsed, text };
    const { config, missing, kind } = parsed;
    const backup = kind === "backup";
    const triggers = Object.values(config.chains).some(hasTransferTriggers);
    const add = t("transfer_add", "Add copies");
    const replace = t("transfer_replace", "Replace all");
    body.innerHTML = summary(config, filename) +
      (backup ? `<div class="transfer-choice">
        <label><input type="radio" name="importMode" value="add" checked>${esc(add)}</label>
        <label><input type="radio" name="importMode" value="replace">${esc(replace)}</label>
      </div>` : "") +
      `<div id="transferEffect"></div>` +
      (missing ? note(t("transfer_missing", "Check missing chains"), "exclamation-triangle", true) : "") +
      (triggers ? `<label class="transfer-trigger"><input id="transferTriggers" type="checkbox">${esc(t("transfer_triggers", "Enable automatic triggers"))}</label>` : "") +
      contents(config, JSON.stringify(input, null, 2));
    const effect = body.querySelector("#transferEffect");
    function updateEffect() {
      const replacing = !!body.querySelector('[value="replace"]:checked');
      const counts = `\u2066${Object.keys(currentConfig.chains).length} → ${config.chainOrder.length}\u2069 ${t("sidepanel_chainsSuffix", "chains")}`;
      effect.innerHTML = replacing
        ? note(`${t("confirm_importOverwrite", "Replace all settings?")}  ${counts}`, "exclamation-triangle", true)
        : note(t("transfer_keep", "Keep existing chains and settings"), "check-circle");
      setFooter(button("transferRetry", t("transfer_retry", "Choose again"), "arrow-counterclockwise") +
        (replacing ? downloadLink("transferSafety", t("transfer_backup", "Backup"), JSON.stringify(currentConfig, null, 2), backupName()) : "") +
        button("transferApply", replacing ? replace : add, replacing ? "arrow-repeat" : "plus-lg", replacing ? "danger" : "primary"));
      footer.querySelector("#transferRetry").onclick = () => switchMode("import");
      const apply = footer.querySelector("#transferApply");
      apply.onclick = () => applyImport(replacing ? "replace" : "add");
    }
    body.querySelectorAll('[name="importMode"]').forEach(input => input.onchange = updateEffect);
    updateEffect();
    body.scrollTop = 0;
    body.querySelector("input, .transfer-list").focus({ preventScroll: true });
  }

  async function applyImport(mode) {
    if (saving) return;
    saving = true;
    const { parsed, text } = state;
    const enableTriggers = !!body.querySelector("#transferTriggers")?.checked;
    modal.querySelector(".modal-content").inert = true;
    try {
      await flushSaveConfig();
      if (saveConfigDirty || saveConfigInFlight) throw new Error();
      const result = await chrome.runtime.sendMessage({ action: "importChains", text, mode, enableTriggers });
      if (!result?.success) throw new Error(result?.error);
      dismissQuickStart();
      await loadConfig();
      knownChainKeys = new Set(Object.keys(currentConfig.chains));
      renderMainView();
      if (libraryFiltered()) clearLibraryFilters();
      saving = false;
      dialog.hide();
      const name = parsed.config.chains[parsed.config.defaultChain]?.name;
      showMessage(parsed.kind === "share" && name ? t("toast_chainImported", "Imported $1", name) : t("toast_configImported", "Configuration imported"));
    } catch {
      error.textContent = t("transfer_failed", "Please try again.");
    } finally {
      saving = false;
      modal.querySelector(".modal-content").inert = false;
    }
  }

  function switchMode(mode, key = currentConfig.defaultChain || getOrderedKeys()[0]) {
    state = mode === "selection" ? { mode, selected: key } : { mode, key };
    body.scrollTop = 0;
    modes.querySelectorAll("button").forEach(btn => {
      btn.setAttribute("aria-pressed", String(btn.dataset.mode === mode));
      btn.disabled = btn.dataset.mode === "share" && !Object.keys(currentConfig.chains).length;
    });
    if (mode === "import") return showImport();
    try {
      showExport();
    } catch {
      body.replaceChildren();
      setFooter();
      error.textContent = t("error_invalidConfigFile", "Invalid configuration");
    }
  }

  function open(mode, key) {
    opener = document.activeElement;
    modes.hidden = !!editingChainId || mode === "selection";
    document.getElementById("transferTitle").textContent = mode === "selection" ? t("batch_export", "Export selected")
      : editingChainId ? t("transfer_share", "Share chain") : t("transfer_title", "Backup & sharing");
    switchMode(mode, key);
    dialog.show();
  }

  modal.addEventListener("hide.bs.modal", e => { if (saving) e.preventDefault(); });
  modal.addEventListener("hidden.bs.modal", () => {
    state = null;
    body.replaceChildren();
    setFooter();
    (opener?.isConnected && opener.offsetWidth ? opener : document.getElementById("transferBtn")).focus({ preventScroll: true });
  });
  modes.querySelectorAll("button").forEach(btn => btn.onclick = () => switchMode(btn.dataset.mode));
  window.openSelectionExport = keys => open("selection", keys);
  document.getElementById("transferBtn").onclick = () => open("backup");
  document.getElementById("emptyImportBtn").onclick = () => open("import");
  document.getElementById("exportChainBtn").onclick = () => open("share", editingChainId);
  document.getElementById("chains-container").addEventListener("click", e => {
    const share = e.target.closest(".share-chain-btn");
    if (share) open("share", share.dataset.chainKey);
  });
  fileInput.onchange = () => {
    if (fileInput.files.length) readFile(fileInput.files);
    fileInput.value = "";
  };
})();
