function isPlainKey(event) {
  if (event.defaultPrevented || event.isComposing || event.ctrlKey || event.altKey || event.metaKey) return false;
  return !event.shiftKey || event.key.length === 1;
}

let commandShortcuts = new Map();
let commandLabels = new Map();

async function refreshCommandShortcuts() {
  try {
    const all = await chrome.commands.getAll();
    if (all.length === commandShortcuts.size && all.every(cmd =>
      commandShortcuts.get(cmd.name) === (cmd.shortcut || "") && commandLabels.get(cmd.name) === cmd.description)) return false;
    commandShortcuts = new Map(all.map(cmd => [cmd.name, cmd.shortcut || ""]));
    commandLabels = new Map(all.map(cmd => [cmd.name, cmd.description]));
    return true;
  } catch (error) {
    console.warn("Failed to read registered shortcuts:", error);
    return false;
  }
}

const pendingAdditions = new Set();
async function requestChainAddition(request) {
  const key = request.templateKey ?? request.action;
  if (pendingAdditions.has(key)) return null;
  pendingAdditions.add(key);
  try {
    const result = await chrome.runtime.sendMessage(request);
    if (!result?.success) throw new Error(result?.error || t("transfer_failed", "Please try again."));
    return result;
  } finally {
    pendingAdditions.delete(key);
  }
}

function createChainList(container, createItem, limit = Infinity) {
  const cache = new Map();
  return keys => {
    const wanted = new Set();
    for (const key of keys) {
      const cached = cache.get(key);
      const node = cached && !wanted.has(cached) ? cached : createItem(key);
      cache.delete(key);
      cache.set(key, node);
      wanted.add(node);
    }
    while (cache.size > Math.max(limit, keys.length)) cache.delete(cache.keys().next().value);
    for (const child of [...container.children]) {
      if (!wanted.has(child)) child.remove();
    }
    let cursor = container.firstElementChild;
    for (const node of wanted) {
      if (node === cursor) cursor = cursor.nextElementSibling;
      else container.insertBefore(node, cursor);
    }
  };
}

function createChainGrid(grid) {
  const maxUnwindowedCards = 18;
  let keys = [];
  let render;
  let windowed = false;
  let width = 0;
  let columns = 1;
  let gap = 0;
  let first = 0;
  let last = 0;
  let heights = [];
  let offsets = [0];

  function padding(top, bottom) {
    grid.style.paddingTop = top ? top + "px" : "";
    grid.style.paddingBottom = bottom ? bottom + "px" : "";
  }

  function layout() {
    if (!windowed || !grid.clientWidth) return;
    if (width !== grid.clientWidth) {
      width = grid.clientWidth;
      const style = getComputedStyle(grid);
      columns = style.gridTemplateColumns.split(" ").length;
      gap = parseFloat(style.rowGap);
      heights = [];
      offsets = [0];
      first = last = 0;
    }
    for (let row = first; row < last; row++) {
      const height = grid.children[(row - first) * columns].offsetHeight;
      if (height !== heights[row]) {
        heights[row] = height;
        offsets.length = Math.min(offsets.length, row + 1);
      }
    }
    const rows = Math.ceil(keys.length / columns);
    const top = -grid.getBoundingClientRect().top;
    const estimatedRowHeight = heights[0] || 300;
    for (let i = offsets.length - 1; i < rows; i++) offsets.push(offsets[i] + (heights[i] || estimatedRowHeight) + gap);
    let start = 0;
    let high = rows;
    while (start + 1 < high) {
      const mid = Math.floor((start + high) / 2);
      if (offsets[mid] <= top) start = mid;
      else high = mid;
    }
    let end = start + 1;
    while (end < rows && offsets[end] < top + innerHeight) end++;
    start = Math.max(0, start - 1);
    end = Math.min(rows, end + 1);
    if (start !== first || end !== last) {
      first = start;
      last = end;
      render(keys.slice(first * columns, last * columns));
    }
    padding(offsets[first], offsets[rows] - offsets[last]);
  }

  // Sortable and keyboard traversal require real neighbors across the entire
  // list. Preserve the screen position of the current row when expanding.
  function expand() {
    if (!windowed) return;
    windowed = false;
    observer.disconnect();
    const anchor = grid.firstElementChild;
    const before = anchor?.getBoundingClientRect().top;
    padding(0, 0);
    render(keys);
    if (anchor) window.scrollBy(0, anchor.getBoundingClientRect().top - before);
  }

  const observer = new ResizeObserver(layout);
  window.addEventListener("scroll", layout, { passive: true });
  window.addEventListener("resize", layout);
  window.addEventListener("beforeprint", expand);
  grid.addEventListener("focusin", e => {
    if (e.target.matches(":focus-visible")) expand();
  });
  grid.addEventListener("pointerdown", e => {
    if (e.target.closest(".drag-handle")) expand();
  }, true);
  document.addEventListener("keydown", e => {
    if (!windowed || !grid.clientWidth) return;
    if (e.key === "Tab" || ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "f")) expand();
  }, true);

  function update(matches, show) {
    if (matches.length && render === show &&
        matches.length === keys.length && matches.every((key, i) => key === keys[i])) return;
    keys = matches;
    render = show;
    windowed = keys.length > maxUnwindowedCards;
    grid.classList.toggle("windowed", windowed);
    first = last = width = 0;
    observer.disconnect();
    if (windowed) {
      observer.observe(grid);
      layout();
    } else {
      padding(0, 0);
      render(keys);
    }
  }

  return { update, expand };
}
