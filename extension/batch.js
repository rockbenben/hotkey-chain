let batchSelection = null;
let batchAnchor = null;

function selectedChainKeys() {
  return mainIndex.keys.filter(key => batchSelection.has(key));
}

function syncBatchChecks() {
  for (const check of document.querySelectorAll("#chains-container .batch-check")) {
    check.checked = batchSelection.has(check.closest(".chain-card").dataset.chainKey);
  }
}

function refreshBatchBar(results = libraryResults()) {
  for (const key of batchSelection) {
    if (!mainIndex.names.has(key)) batchSelection.delete(key);
  }
  const total = batchSelection.size;
  const visible = results.filter(key => batchSelection.has(key)).length;
  const all = document.getElementById("batchAll");
  all.checked = visible > 0 && visible === results.length;
  all.indeterminate = visible > 0 && visible < results.length;
  all.disabled = !results.length;
  const hidden = total - visible;
  const count = t("batch_selected", "Selected: $1", String(total));
  document.getElementById("batchCount").textContent = hidden
    ? count + " · " + t("batch_hidden", "Hidden by filters: $1", String(hidden)) : count;
  for (const button of document.querySelectorAll(".batch-actions button, #batchClear")) button.disabled = !total;
  syncBatchChecks();
}

function setBatchMode(active) {
  batchSelection = active ? new Set() : null;
  batchAnchor = null;
  document.getElementById("main-view").classList.toggle("selecting", active);
  document.getElementById("batchBar").hidden = !active;
  const start = document.getElementById("batchStart");
  start.setAttribute("aria-expanded", String(active));
  renderMainView();
  if (active) focusBatchSelection();
  else start.focus();
}

async function writeBatch(operation, details) {
  try {
    const response = await chrome.runtime.sendMessage({ action: "batchChains", operation, ...details });
    if (!response?.success) throw new Error(response?.error || "");
    return response;
  } catch (error) {
    const message = error.message === "Selection changed" ? t("move_changed") : t("toast_saveFailed", "Save failed: $1", error.message);
    showMessage(message, true);
  }
}

function showBatchUndo(message, token) {
  showMessage(message, false, {
    label: t("toast_undo", "Undo"),
    delay: 10000,
    onClick: () => writeBatch("undo", { token }),
  });
}

function focusBatchSelection() {
  const all = document.getElementById("batchAll");
  (all.disabled ? document.getElementById("chainSearchInput") : all).focus();
}

function setupBatchControls() {
  const grid = document.getElementById("chains-container");
  document.getElementById("batchStart").onclick = () => setBatchMode(true);
  document.getElementById("batchClose").onclick = () => setBatchMode(false);
  document.getElementById("batchClear").onclick = () => {
    batchSelection.clear();
    batchAnchor = null;
    refreshBatchBar();
    focusBatchSelection();
  };
  function select(keys, checked, results, anchor = null) {
    for (const key of keys) {
      if (checked) batchSelection.add(key);
      else batchSelection.delete(key);
    }
    batchAnchor = anchor;
    refreshBatchBar(results);
  }
  document.getElementById("batchAll").onchange = event => {
    const results = libraryResults();
    select(results, event.target.checked, results);
  };
  grid.addEventListener("click", event => {
    const card = event.target.closest(".chain-card");
    if (!batchSelection || !card || event.target.closest(".drag-handle")) return;
    const key = card.dataset.chainKey;
    const checked = event.target.matches(".batch-check") ? event.target.checked : !batchSelection.has(key);
    const results = libraryResults();
    const anchor = event.shiftKey && batchAnchor ? results.indexOf(batchAnchor) : -1;
    const index = results.indexOf(key);
    const keys = anchor < 0 ? [key] : results.slice(Math.min(anchor, index), Math.max(anchor, index) + 1);
    select(keys, checked, results, key);
  });
  grid.addEventListener("keydown", event => {
    if (isPlainKey(event) && event.key === "Enter" && event.target.matches(".batch-check") && !event.repeat) {
      event.preventDefault();
      event.target.click();
    }
  });
  document.getElementById("batchExport").onclick = () => openSelectionExport(selectedChainKeys());
  document.getElementById("batchDuplicate").onclick = event => duplicateChains(selectedChainKeys(), event.currentTarget);
  document.getElementById("batchDelete").onclick = () => deleteChains(selectedChainKeys());
}

async function duplicateChains(keys, button) {
  button.disabled = true;
  const result = await writeBatch("duplicate", { keys, suffix: t("suffix_copy", "(copy)") });
  button.disabled = false;
  if (!result) return;
  if (batchSelection) setBatchMode(false);
  showMessage(t("batch_copied", "Duplicated: $1", String(keys.length)));
}

async function deleteChains(keys) {
  if (keys.length >= mainIndex.keys.length) {
    showMessage(t("toast_atLeastOne", "Keep at least one chain"), true);
    return;
  }
  const count = String(keys.length);
  const names = keys.map(key => mainIndex.names.get(key));
  const single = keys.length === 1;
  if (single) {
    if (!window.confirm(t("confirm_deleteChain", "Delete chain “$1”?", names[0]))) return;
  } else {
    const dialog = document.getElementById("batchDeleteDialog");
    const visible = new Set(libraryResults());
    const hidden = keys.filter(key => !visible.has(key)).length;
    dialog.querySelector("p").textContent = t("batch_deleteConfirm", "Delete selected chains ($1)?", count)
      + (hidden ? " · " + t("batch_hidden", "Hidden by filters: $1", String(hidden)) : "");
    const list = dialog.querySelector("ol");
    list.replaceChildren(...names.map(name => {
      const item = document.createElement("li");
      item.dir = "auto";
      item.textContent = name;
      return item;
    }));
    dialog.returnValue = "";
    dialog.showModal();
    await new Promise(resolve => dialog.addEventListener("close", resolve, { once: true }));
    list.replaceChildren();
    if (dialog.returnValue !== "delete") return;
  }
  const previousDefault = currentConfig.defaultChain;
  const result = await writeBatch("delete", { keys });
  if (!result) return;
  if (batchSelection) setBatchMode(false);
  let message = single ? t("toast_deletedChain", "Deleted “$1”", names[0]) : t("batch_deleted", "Deleted: $1", count);
  if (keys.includes(previousDefault)) {
    message += " · " + t("toast_defaultMoved", "Default chain is now $1", mainIndex.names.get(result.defaultChain) || result.defaultChain);
  }
  showBatchUndo(message, result.token);
}
