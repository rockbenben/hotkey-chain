function moveKeys(key) {
  return batchSelection?.has(key) ? selectedChainKeys() : [key];
}

function moveScope(keys, results) {
  if (results === mainIndex.keys) return results;
  const included = new Set([...results, ...keys]);
  return mainIndex.keys.filter(key => included.has(key));
}

function moveSummary(keys) {
  return keys.length === 1 ? mainIndex.names.get(keys[0]) : document.getElementById("batchCount").textContent;
}

function moveGroups() {
  return [...document.getElementById("groupFilter").options].slice(1);
}

async function commitMove(keys, target) {
  const result = await writeBatch("move", { keys, ...target });
  if (result?.token) showBatchUndo(t("move_done", "Moved: $1", String(keys.length)), result.token);
  return result;
}

function setupMoveControls() {
  const dialog = document.getElementById("moveDialog");
  const group = document.getElementById("moveGroup");
  const newGroup = document.getElementById("moveNewGroup");
  const position = document.getElementById("movePosition");
  const relative = document.getElementById("moveRelative");
  const anchor = document.getElementById("moveAnchor");
  const apply = document.getElementById("moveApply");
  const error = document.getElementById("moveError");
  let keys;
  let others;
  let scope;

  function update() {
    relative.hidden = !["before", "after"].includes(position.value);
    if (!relative.hidden && !anchor.options.length) {
      anchor.replaceChildren(...others.map(key => new Option(mainIndex.names.get(key), key)));
    }
    newGroup.hidden = group.value !== "new";
    apply.disabled = newGroup.hidden ? position.value === "keep" && !group.value : !newGroup.value.trim();
  }

  function open(selected, create = false) {
    keys = selected;
    const excluded = new Set(keys);
    scope = moveScope(keys, libraryResults());
    others = scope.filter(key => !excluded.has(key));
    document.getElementById("moveSummary").textContent = moveSummary(keys);
    group.replaceChildren(new Option(t("move_keepGroup"), ""),
      ...moveGroups().map(option => new Option(option.text, option.value)));
    group.add(new Option(t("library_groupHint"), "new"));
    newGroup.value = "";
    if (create) group.value = "new";
    position.value = "keep";
    position.disabled = !others.length;
    anchor.replaceChildren();
    error.textContent = "";
    update();
    dialog.showModal();
    (create ? newGroup : group).focus();
  }
  group.onchange = () => {
    update();
    if (!newGroup.hidden) newGroup.focus();
  };
  newGroup.oninput = position.onchange = update;
  document.getElementById("moveClose").onclick = document.getElementById("moveCancel").onclick = () => dialog.close();
  document.getElementById("moveForm").onsubmit = async event => {
    event.preventDefault();
    apply.disabled = true;
    const target = { position: position.value, anchor: anchor.value, scope };
    if (group.value) target.groupName = group.value === "new" ? newGroup.value.trim() : group.value.slice(1);
    const result = await commitMove(keys, target);
    if (result) dialog.close();
    else {
      error.textContent = t("move_changed");
      update();
    }
  };
  const grid = document.getElementById("chains-container");
  if (window.Sortable) installChainSort(grid, open);
  document.getElementById("batchMove").onclick = () => open(selectedChainKeys());
  grid.addEventListener("click", event => {
    const handle = event.target.closest(".drag-handle");
    if (handle) open(moveKeys(handle.closest(".chain-card").dataset.chainKey));
  });
}

function installChainSort(grid, open) {
  const dock = document.getElementById("moveDock");
  const destinations = document.getElementById("moveDestinations");
  let drag;

  function destination(icon, text, target) {
    const chip = document.createElement("span");
    const glyph = document.createElement("i");
    glyph.className = "bi bi-" + icon;
    chip.append(glyph, text);
    chip.dataset.position = target.position;
    if (target.groupName !== undefined) chip.dataset.groupName = target.groupName;
    return chip;
  }

  function hit(event) {
    const point = event.changedTouches?.[0] || event;
    return document.elementFromPoint(point.clientX, point.clientY);
  }
  function highlight(event) {
    const chip = hit(event)?.closest("#moveDestinations span");
    if (chip && event.dataTransfer) event.preventDefault();
    if (drag.chip === chip) return;
    drag.chip?.classList.remove("current");
    chip?.classList.add("current");
    drag.chip = chip;
  }
  function escape(event) {
    if (event.key !== "Escape") return;
    event.preventDefault();
    drag.cancelled = true;
    dock.hidden = true;
  }
  function start({ item, oldIndex }) {
    const keys = moveKeys(item.dataset.chainKey);
    const results = libraryResults();
    drag = { keys, results, scope: moveScope(keys, results), oldIndex, listeners: new AbortController() };
    document.getElementById("moveCount").textContent =
      moveSummary(keys) + " · " + t("move_drop");
    destinations.replaceChildren(
      destination("arrow-bar-up", t("move_top"), { position: "top" }),
      destination("arrow-bar-down", t("move_bottom"), { position: "bottom" }),
      destination("folder-plus", t("library_groupHint"), { position: "new" }),
      ...moveGroups().map(option =>
        destination("folder2", option.text, { position: "keep", groupName: option.value.slice(1) })));
    dock.hidden = false;
    destinations.scrollTop = 0;
    const options = { capture: true, signal: drag.listeners.signal };
    for (const type of ["dragenter", "dragover", "touchmove"]) document.addEventListener(type, highlight, options);
    document.addEventListener("keydown", escape, options);
  }

  async function end({ item, newIndex, originalEvent }) {
    drag.listeners.abort();
    const drop = hit(originalEvent);
    const chip = drop?.closest("#moveDestinations span");
    dock.hidden = true;
    const { keys, results, scope, oldIndex, cancelled } = drag;
    drag = null;
    const changed = oldIndex !== newIndex;
    if (changed && item.isConnected) {
      const sibling = grid.children[oldIndex + (newIndex < oldIndex ? 1 : 0)];
      grid.insertBefore(item, sibling || null);
    }
    if (cancelled || originalEvent.type === "dragend" || originalEvent.type.endsWith("cancel")) return;
    if (!item.isConnected || item.dataset.chainKey !== results[oldIndex]) return;
    if (chip) {
      if (chip.dataset.position === "new") return open(keys, true);
      await commitMove(keys, { ...chip.dataset, scope });
      return;
    }
    if (!changed || !grid.contains(drop)) return;
    const moved = new Set(keys);
    const direction = newIndex > oldIndex ? 1 : -1;
    let index = newIndex;
    while (index !== oldIndex && moved.has(results[index])) index -= direction;
    if (index === oldIndex || !results[index]) return;
    await commitMove(keys, { position: direction > 0 ? "after" : "before", anchor: results[index], scope });
  }

  new Sortable(grid, {
    ...SORTABLE_OPTIONS,
    draggable: ".chain-card",
    fallbackOnBody: true,
    fallbackTolerance: 5,
    onStart: start,
    onEnd: end,
  });
}
