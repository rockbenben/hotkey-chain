const shortcutModal = document.getElementById("shortcutModal");
const keyRows = document.getElementById("keyRows");
let keyEditor = null;
let shortcutSource = null;

function shortcutCommands() {
  const order = getOrderedKeys();
  return Array.from({ length: 10 }, (_, n) => {
    const id = n ? `execute_chain_${n}` : "execute_default_chain";
    const target = n ? shortcutTarget(currentConfig, order, n)
      : defaultShortcutTarget(currentConfig, order);
    const label = commandLabels.get(id) || (n ? t(`cmd_execute_chain_${n}`, `#${n}`) : t("menu_executeDefault", "Run default chain"));
    return {
      id, n, label, target,
      name: target ? displayNameOf(target, order) : t("label_none", "None"),
      auto: n > 0 && !Object.hasOwn(currentConfig.shortcutTargets || {}, id),
      shortcut: commandShortcuts.get(id),
    };
  });
}

function showTargetEditor(row, cmd) {
  const select = document.createElement("select");
  select.className = "form-select form-select-sm";
  select.setAttribute("aria-label", `${cmd.label} · ${t("label_runChain", "Select a chain")}`);
  const order = getOrderedKeys();
  const automatic = shortcutTarget({ chains: currentConfig.chains }, order, cmd.n);
  const none = t("label_none", "None");
  if (cmd.n) {
    select.add(new Option(`${t("keys_auto", "Auto")} · ${automatic ? displayNameOf(automatic, order) : none}`, ":auto"));
    select.add(new Option(none, ""));
  }
  order.forEach((key, index) => select.add(new Option(chainDisplayNameWith(currentConfig.chains[key], key, index, t), key)));
  const original = cmd.auto ? ":auto" : cmd.target || "";
  select.value = keyEditor.value ?? original;
  row.querySelector(".key-target").replaceWith(select);
  const controls = document.createElement("div");
  controls.className = "key-confirm";
  controls.innerHTML = `<span role="status"></span>
    <button type="button" class="btn btn-outline-secondary btn-sm">${escapeHtmlAttr(t("content_cancel", "Cancel"))}</button>
    <button type="button" class="btn btn-primary btn-sm">${escapeHtmlAttr(t("keys_apply", "Apply"))}</button>`;
  row.append(controls);
  const [cancel, apply] = controls.querySelectorAll("button");
  select.onchange = () => {
    keyEditor.value = select.value;
    apply.disabled = !select.selectedOptions.length || select.value === original;
    const previous = cmd.auto ? `${t("keys_auto", "Auto")} · ${cmd.name}` : cmd.name;
    const change = apply.disabled ? "" : t("keys_reassign", "$1 → $2", [previous, select.selectedOptions[0].text]);
    controls.firstElementChild.textContent = [change, !cmd.shortcut && t("keys_unbound", "Set the shortcut in Chrome.")].filter(Boolean).join(" · ");
    const next = select.value === ":auto" ? automatic : select.value;
    controls.classList.toggle("key-warning", !!change && !!cmd.target && !!cmd.shortcut && next !== cmd.target);
  };
  select.onchange();
  const finish = () => {
    keyEditor = null;
    renderShortcuts(cmd.id);
    keyRows.querySelector(".is-current .key-target")?.focus();
  };
  cancel.onclick = finish;
  apply.onclick = async () => {
    apply.disabled = true;
    updateShortcutHelp();
    if (!cmd.n) {
      await setDefaultChain(select.value);
    } else {
      const targets = { ...currentConfig.shortcutTargets };
      if (select.value === ":auto") delete targets[cmd.id];
      else targets[cmd.id] = select.value || null;
      currentConfig.shortcutTargets = targets;
      await saveConfig({ full: true, immediate: true });
      renderMainView();
    }
    finish();
  };
}

function renderShortcuts(highlight = keyEditor?.id, commands = shortcutCommands()) {
  const esc = escapeHtmlAttr;
  keyRows.replaceChildren();
  for (const cmd of commands) {
    const row = document.createElement("div");
    row.dataset.command = cmd.id;
    row.className = "key-row";
    row.classList.toggle("is-current", highlight === cmd.id);
    const title = `${cmd.label} · ${t("keys_open", "Open Chrome shortcuts")}`;
    const caps = cmd.shortcut ? cmd.shortcut.split("+").map(key => `<kbd>${esc(key)}</kbd>`).join("")
      : esc(t("shortcut_badge_unset", "Not set"));
    row.innerHTML = `<div class="key-command"><i aria-hidden="true" class="bi ${cmd.n ? "bi-keyboard" : "bi-star-fill"}"></i>${esc(cmd.label)}</div>
      <button type="button" class="key-target" title="${esc(cmd.name)}" aria-label="${esc(cmd.label)} · ${esc(cmd.name)} · ${esc(t("card_edit", "Edit"))}">
        <bdi>${esc(cmd.name)}</bdi>${cmd.auto ? `<small>${esc(t("keys_auto", "Auto"))}</small>` : ""}
        <i class="bi bi-chevron-down" aria-hidden="true"></i>
      </button>
      <button type="button" class="key-change" title="${esc(title)}" aria-label="${esc(title)} · ${esc(cmd.shortcut || t("shortcut_badge_unset", "Not set"))}">
        <span dir="ltr">${caps}</span><i class="bi bi-box-arrow-up-right" aria-hidden="true"></i>
      </button>`;
    row.querySelector(".key-change").onclick = openChromeShortcuts;
    row.querySelector(".key-target").onclick = () => {
      keyEditor = { id: cmd.id };
      renderShortcuts();
      keyRows.querySelector("select").focus();
    };
    if (keyEditor?.id === cmd.id) showTargetEditor(row, cmd);
    keyRows.append(row);
  }
}

function refreshShortcutSettings() {
  if (!shortcutModal.classList.contains("show")) return;
  const focused = document.activeElement;
  const command = focused.closest(".key-row")?.dataset.command;
  renderShortcuts(keyEditor?.id || command);
  if (command) {
    const row = keyRows.querySelector(`[data-command="${command}"]`);
    row?.querySelector(focused.matches(".key-change") ? ".key-change" : "select, .key-target")?.focus({ preventScroll: true });
  }
}

function updateShortcutHelp(previous) {
  const help = document.getElementById("shortcutHelp");
  const changes = [];
  if (previous) {
    const commands = shortcutCommands();
    const describe = cmd => `${cmd.label} (${cmd.name})`;
    for (const cmd of commands) {
      const oldKey = previous.get(cmd.id);
      if (!oldKey || cmd.shortcut) continue;
      const owner = commands.find(other => other.shortcut === oldKey);
      const destination = owner ? describe(owner) : t("shortcut_badge_unset", "Not set");
      changes.push(`${oldKey} · ${describe(cmd)} → ${destination}`);
    }
  }
  help.classList.toggle("text-muted", !changes.length);
  help.classList.toggle("key-warning", !!changes.length);
  help.textContent = changes.join("\n") || t("keys_help");
}

async function syncShortcutBindings() {
  const previous = commandShortcuts;
  if (!await refreshCommandShortcuts()) return;
  if (shortcutModal.classList.contains("show")) updateShortcutHelp(previous);
  for (const selector of document.querySelectorAll(".command-extension-selector")) {
    if (selector.value !== chrome.runtime.id) continue;
    const command = selector.closest(".action-config").querySelector(".command-selector");
    populateCommandSelector(command, buildOwnCommands(), command.value);
  }
  renderMainView();
  refreshShortcutSettings();
}

function openChromeShortcuts() {
  return openChromePage("shortcuts");
}

async function openShortcutSettings(chainKey) {
  shortcutSource = chainKey;
  keyEditor = null;
  await syncShortcutBindings();
  updateShortcutHelp();
  const commands = shortcutCommands();
  const matched = chainKey && hotkeyChainCommandName(chainKey, getOrderedKeys(), currentConfig, commandShortcuts);
  let cmd = commands.find(c => c.id === matched);
  if (chainKey && !cmd) {
    cmd = commands.find(c => c.n && !c.target && c.shortcut)
      || commands.find(c => c.n && !c.target)
      || commands.find(c => c.auto && !c.shortcut)
      || commands.find(c => c.n && !c.shortcut)
      || commands[1];
    keyEditor = { id: cmd.id, value: chainKey };
  }
  renderShortcuts(cmd?.id, commands);
  bootstrap.Modal.getOrCreateInstance(shortcutModal).show();
}

shortcutModal.addEventListener("shown.bs.modal", () => {
  const row = keyRows.querySelector(".is-current");
  shortcutModal.querySelector(".modal-body").scrollTop = 0;
  if (row) row.scrollIntoView({ block: "center" });
  (row?.querySelector("select, .key-change") || document.getElementById("keyChrome")).focus({ preventScroll: true });
});
shortcutModal.addEventListener("hidden.bs.modal", () => {
  const card = shortcutSource && document.querySelector(`.chain-card[data-chain-key="${CSS.escape(shortcutSource)}"] .hotkey`);
  (card || document.getElementById("shortcutsBtn")).focus();
});
document.getElementById("keyChrome").onclick = openChromeShortcuts;
