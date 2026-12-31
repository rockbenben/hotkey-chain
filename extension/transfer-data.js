function transferLinks(chain) {
  const links = [[chain, "nextChainKey"], [chain, "fallbackChainKey"]];
  for (const action of chain.actions) links.push([action, "chainKey"], [action, "elseChainKey"]);
  return links.filter(([owner, field]) => owner[field] != null && owner[field] !== "");
}

function transferOrder({ chains, chainOrder = [] }) {
  return [...new Set([...chainOrder, ...Object.keys(chains)])].filter(key => Object.hasOwn(chains, key));
}

function parseTransfer(text) {
  return validateTransfer(JSON.parse(text.trim()));
}

function validateTransfer(input) {
  const object = value => value !== null && typeof value === "object" && !Array.isArray(value);
  const safeId = value => typeof value === "string" && /^[\w-]+$/.test(value) &&
    !Object.hasOwn(Object.prototype, value) && value !== "prototype";
  const requireValid = valid => { if (!valid) throw new TypeError("Invalid Hotkey Chain file"); };
  requireValid(object(input));
  const wrapped = input.type === "hotkey-chain";
  let config = { ...input };
  let kind = "backup";
  if (wrapped && input.version === 2) {
    kind = "share";
    config = { chains: input.chains, chainOrder: input.chainOrder, defaultChain: input.defaultChain };
  } else if (wrapped || !Object.hasOwn(input, "chains")) {
    requireValid(!wrapped || input.version === undefined || input.version === 1);
    kind = "share";
    const chain = wrapped ? input.chain : input;
    requireValid(object(chain) && Array.isArray(chain.actions) && chain.actions.every(object));
    const refs = new Set(transferLinks(chain).map(([owner, field]) => owner[field]));
    let key = "single";
    while (refs.has(key)) key += "_";
    config = { chains: { [key]: chain }, chainOrder: [key], defaultChain: key };
  }

  const { chains, chainOrder, shortcutTargets } = config;
  requireValid(object(chains));
  requireValid(chainOrder === undefined || (Array.isArray(chainOrder) && chainOrder.every(safeId)));
  requireValid(Object.keys(chains).length > 0);
  if (shortcutTargets !== undefined) {
    requireValid(object(shortcutTargets));
    for (const [command, target] of Object.entries(shortcutTargets)) {
      requireValid(/^execute_chain_[1-9]$/.test(command) && (target === null || safeId(target)));
    }
  }
  let missing = 0;
  for (const [key, chain] of Object.entries(chains)) {
    requireValid(safeId(key) && object(chain) && typeof chain.name === "string" && Array.isArray(chain.actions));
    requireValid(chain.actions.every(action => object(action) && safeId(action.type)));
    requireValid(chain.autoRunPatterns == null || typeof chain.autoRunPatterns === "string");
    requireValid(chain.icon == null || typeof chain.icon === "string");
    requireValid(chain.pinToDock == null || typeof chain.pinToDock === "boolean");
    requireValid(chain.dockMatchOnly == null || typeof chain.dockMatchOnly === "boolean");
    for (const field of ["scheduleMinutes", "countdownSeconds"]) {
      const value = chain[field];
      requireValid(value == null || (["number", "string"].includes(typeof value) && Number.isFinite(Number(value))));
    }
    for (const [owner, field] of transferLinks(chain)) {
      requireValid(safeId(owner[field]));
      if (!Object.hasOwn(chains, owner[field])) missing++;
    }
  }
  config.chainOrder = transferOrder(config);
  if (!safeId(config.defaultChain) || !Object.hasOwn(chains, config.defaultChain)) {
    config.defaultChain = config.chainOrder[0];
  }
  return { kind, config, missing };
}

function sharePayload(config, key) {
  const root = config.chains[key];
  if (root && !transferLinks(root).length) {
    return { type: "hotkey-chain", version: 1, chain: root };
  }
  return selectionPayload(config, [key], true);
}

function selectionPayload(config, selected, includeLinks = false) {
  const keys = new Set(selected);
  if (!keys.size) throw new TypeError("Empty selection");
  for (const id of keys) {
    if (!Object.hasOwn(config.chains, id)) throw new TypeError("Unknown chain");
    if (!includeLinks) continue;
    for (const [owner, field] of transferLinks(config.chains[id])) {
      if (Object.hasOwn(config.chains, owner[field])) keys.add(owner[field]);
    }
  }
  return {
    type: "hotkey-chain",
    version: 2,
    defaultChain: selected.includes(config.defaultChain) ? config.defaultChain : selected[0],
    chainOrder: [...keys],
    chains: Object.fromEntries([...keys].map(id => [id, config.chains[id]])),
  };
}

function hasTransferTriggers(chain) {
  return Number(chain.scheduleMinutes) > 0 || Number(chain.countdownSeconds) > 0 || !!chain.autoRunPatterns?.trim();
}

function importedConfig(current, parsed, mode, enableTriggers) {
  if (mode !== "add" && !(mode === "replace" && parsed.kind === "backup")) throw new TypeError("Invalid import mode");
  const imported = JSON.parse(JSON.stringify(parsed.config));
  if (!enableTriggers) {
    for (const chain of Object.values(imported.chains)) {
      if (Number(chain.scheduleMinutes) > 0) delete chain.scheduleMinutes;
      if (Number(chain.countdownSeconds) > 0) delete chain.countdownSeconds;
      if (chain.autoRunPatterns?.trim()) delete chain.autoRunPatterns;
    }
  }
  if (mode === "replace") return imported;

  const chains = { ...current.chains };
  const chainOrder = transferOrder(current);
  const reserved = new Set([...chainOrder, ...imported.chainOrder, ...Object.values(current.shortcutTargets || {})]);
  const ids = new Map();
  let next = Date.now();
  for (const key of imported.chainOrder) {
    while (reserved.has(`chain_${next}`)) next--;
    ids.set(key, `chain_${next--}`);
  }
  for (const [key, copy] of ids) {
    const chain = imported.chains[key];
    for (const [owner, field] of transferLinks(chain)) {
      owner[field] = ids.get(owner[field]) || "";
    }
    chains[copy] = chain;
  }
  const defaultChain = chainOrder.includes(current.defaultChain) ? current.defaultChain : chainOrder[0] || ids.get(imported.defaultChain);
  return { ...current, defaultChain, chains, chainOrder: [...chainOrder, ...ids.values()] };
}
