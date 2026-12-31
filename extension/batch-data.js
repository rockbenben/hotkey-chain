function duplicateSelectedChains(config, keys, suffix, translate) {
  const allocate = chainNameAllocator(config.chains);
  const order = transferOrder(config);
  const ids = new Map();
  for (const key of keys) {
    if (Object.hasOwn(config.chains, key)) ids.set(key, `chain_${crypto.randomUUID()}`);
  }
  for (const [source, key] of ids) {
    const copy = structuredClone(config.chains[source]);
    const name = copy.name?.trim() || chainDisplayNameWith(copy, source, order.indexOf(source), translate);
    copy.name = allocate(name + " " + suffix);
    delete copy.scheduleMinutes;
    delete copy.countdownSeconds;
    delete copy.autoRunPatterns;
    delete copy.pinToMenu;
    delete copy.pinToDock;
    delete copy.dockMatchOnly;
    for (const [owner, field] of transferLinks(copy)) {
      if (ids.has(owner[field])) owner[field] = ids.get(owner[field]);
    }
    config.chains[key] = copy;
  }
  const copies = [...ids.values()];
  if (copies.length === 1) order.splice(order.indexOf(keys[0]) + 1, 0, copies[0]);
  else order.push(...copies);
  config.chainOrder = order;
  return copies;
}

function moveSelectedChains(config, keys, { position, anchor, scope, groupName }) {
  const order = transferOrder(config);
  const visible = scope === undefined ? order : scope;
  if (!Array.isArray(visible) || !Array.isArray(keys) || !keys.length) {
    throw new Error("Selection changed");
  }
  const selected = new Set(keys);
  const slots = new Set(visible);
  const current = order.filter(key => slots.has(key));
  const moved = current.filter(key => selected.has(key));
  if (current.length !== visible.length || current.some((key, i) => key !== visible[i]) || moved.length !== keys.length) {
    throw new Error("Selection changed");
  }
  if (groupName !== undefined && (typeof groupName !== "string" || groupName.trim().length > 64)) {
    throw new Error("Invalid group");
  }
  const group = groupName?.trim();
  const previous = new Map();
  if (position !== "keep") {
    const reordered = current.filter(key => !selected.has(key));
    let index;
    if (position === "top") index = 0;
    else if (position === "bottom") index = reordered.length;
    else if (position === "before" || position === "after") {
      index = reordered.indexOf(anchor);
      if (index < 0) throw new Error("Selection changed");
      if (position === "after") index++;
    } else throw new Error("Invalid position");
    reordered.splice(index, 0, ...moved);
    for (const [i, key] of reordered.entries()) {
      if (current[i] !== key) previous.set(key, current[i]);
    }
    if (previous.size) {
      let i = 0;
      config.chainOrder = order.map(key => slots.has(key) ? reordered[i++] : key);
    }
  }
  const groups = new Map();
  if (group !== undefined) {
    for (const key of moved) {
      const chain = config.chains[key];
      if ((chain.groupName || "") === group) continue;
      groups.set(key, chain.groupName);
      if (group) chain.groupName = group;
      else delete chain.groupName;
    }
  }
  if (!previous.size && !groups.size) return null;

  const snapshot = {
    kind: "move",
    previous: [...previous.entries()],
    groups: [...groups.entries()],
    group,
  };
  const restore = latest => restoreBatchUndoSnapshot(latest, snapshot);
  restore.snapshot = snapshot;
  return restore;
}

function removeSelectedChains(config, keys) {
  const order = transferOrder(config);
  const selected = new Set(keys.filter(key => Object.hasOwn(config.chains, key)));
  const remaining = order.filter(key => !selected.has(key));
  if (!remaining.length) throw new RangeError("At least one chain must remain");

  const removed = new Map();
  const links = [];
  const shortcuts = [];
  const previousDefault = config.defaultChain;
  for (const key of order) {
    const chain = config.chains[key];
    if (selected.has(key)) {
      removed.set(key, chain);
      delete config.chains[key];
      continue;
    }
    for (const [owner, field] of transferLinks(chain)) {
      if (!selected.has(owner[field])) continue;
      const index = owner === chain ? -1 : chain.actions.indexOf(owner);
      links.push({ key, index, type: owner.type, field, target: owner[field] });
      if (index === -1) delete owner[field];
      else owner[field] = "";
    }
  }
  for (const [command, key] of Object.entries(config.shortcutTargets || {})) {
    if (!removed.has(key)) continue;
    shortcuts.push([command, key]);
    config.shortcutTargets[command] = null;
  }
  config.chainOrder = remaining;
  if (removed.has(previousDefault)) config.defaultChain = remaining[0];

  const snapshot = {
    kind: "delete",
    order,
    removed: [...removed.entries()],
    links,
    shortcuts,
    previousDefault,
    fallbackDefault: remaining[0],
  };
  const restore = latest => restoreBatchUndoSnapshot(latest, snapshot);
  restore.snapshot = snapshot;
  return restore;
}

function restoreBatchUndoSnapshot(latest, snapshot) {
  if (!snapshot || typeof snapshot !== "object") throw new Error("Undo expired");
  if (snapshot.kind === "move") {
    const previous = new Map(snapshot.previous || []);
    if (previous.size) {
      const latestOrder = transferOrder(latest);
      const changed = latestOrder.filter(key => previous.has(key));
      const expected = [...previous.keys()];
      if (changed.length !== expected.length || changed.some((key, i) => key !== expected[i])) {
        throw new Error("Selection changed");
      }
      latest.chainOrder = latestOrder.map(key => previous.get(key) ?? key);
    }
    for (const [key, name] of snapshot.groups || []) {
      const chain = latest.chains[key];
      if (!chain || (chain.groupName || "") !== snapshot.group) continue;
      if (name === undefined || name === null) delete chain.groupName;
      else chain.groupName = name;
    }
    return;
  }
  if (snapshot.kind === "delete") {
    const removed = new Map(snapshot.removed || []);
    const currentOrder = transferOrder(latest);
    const before = new Map();
    let pending = [];
    for (const key of snapshot.order || []) {
      if (Object.hasOwn(latest.chains, key)) {
        if (pending.length) before.set(key, pending);
        pending = [];
      } else if (removed.has(key)) {
        const saved = removed.get(key);
        latest.chains[key] = typeof structuredClone === "function" ? structuredClone(saved) : JSON.parse(JSON.stringify(saved));
        pending.push(key);
      }
    }
    latest.chainOrder = currentOrder.flatMap(key => [...(before.get(key) || []), key]).concat(pending);
    if (removed.has(snapshot.previousDefault) && latest.defaultChain === snapshot.fallbackDefault) {
      latest.defaultChain = snapshot.previousDefault;
    }
    for (const [command, key] of snapshot.shortcuts || []) {
      if (latest.shortcutTargets?.[command] === null) latest.shortcutTargets[command] = key;
    }
    for (const { key, index, type, field, target } of snapshot.links || []) {
      const chain = latest.chains[key];
      const owner = index === -1 ? chain : chain?.actions[index];
      if (owner && owner.type === type && !owner[field]) owner[field] = target;
    }
    return;
  }
  throw new Error("Undo expired");
}
