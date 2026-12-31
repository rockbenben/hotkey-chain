import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import vm from "node:vm";

const api = vm.createContext({ Date: { now: () => 123456 } });
vm.runInContext(readFileSync(new URL("../extension/transfer-data.js", import.meta.url), "utf8"), api);
const json = value => JSON.parse(JSON.stringify(value));
const parse = value => api.parseTransfer(JSON.stringify(value));
const chain = (name, fields = {}) => ({ name, actions: [], ...fields });
const empty = { chains: {}, chainOrder: [] };
const timers = { scheduleMinutes: 17, countdownSeconds: 42, autoRunPatterns: "example.org" };

test("preview normalizes the order without changing the source backup", () => {
  const backup = { chains: { a: chain("A"), b: chain("A") }, chainOrder: ["b", "b"] };
  const before = JSON.stringify(backup);
  const preview = api.validateTransfer(backup);
  assert.deepEqual(json(preview), json(api.parseTransfer(before)));
  assert.deepEqual(json(preview.config.chainOrder), ["b", "a"]);
  assert.equal(JSON.stringify(backup), before);
});

test("standalone shares export v1 and accept bare and legacy files", () => {
  const item = chain("Reader", { actions: [{ type: "scroll_to_top" }] });
  const payload = api.sharePayload({ chains: { a: item, b: chain("Private") } }, "a");
  assert.deepEqual(json(payload), { type: "hotkey-chain", version: 1, chain: item });
  for (const source of [item, payload, { type: "hotkey-chain", chain: item }]) {
    const parsed = api.parseTransfer("\uFEFF" + JSON.stringify(source));
    assert.equal(parsed.kind, "share");
    const result = api.importedConfig(empty, parsed, "add", false);
    assert.deepEqual(json(result.chains[result.defaultChain]), item);
    assert.throws(() => api.importedConfig(empty, parsed, "replace", false));
  }
});

test("shared workflow includes reachable chains once and imports cycles and branches as local copies", () => {
  const source = {
    chains: {
      root: chain("A", { nextChainKey: "next", fallbackChainKey: "fallback", actions: [{ type: "run_chain", chainKey: "next" }] }),
      next: chain("A", { actions: [{ type: "if_url_matches", elseChainKey: "last" }] }),
      fallback: chain("A #2", { nextChainKey: "root" }),
      last: chain("Last", { ...timers, nextChainKey: "last" }),
      hidden: chain("Private"),
    },
    defaultChain: "hidden",
    shortcutTargets: { execute_chain_1: "hidden" },
  };
  const payload = api.sharePayload(source, "root");
  assert.equal(payload.version, 2);
  assert.deepEqual(Object.keys(payload.chains).sort(), ["fallback", "last", "next", "root"]);
  assert.equal(payload.shortcutTargets, undefined);
  const parsed = parse(payload);
  assert.equal(parsed.missing, 0);
  const current = {
    chains: { chain_123456: chain("Local", timers), root: chain("Local 2") },
    chainOrder: ["root", "chain_123456"],
    defaultChain: "chain_123456",
    shortcutTargets: { execute_chain_3: "chain_123455" },
    actionClickBehavior: "options",
  };
  const before = json(current);
  const result = api.importedConfig(current, parsed, "add", false);
  assert.deepEqual(current, before);
  assert.deepEqual(json(result.chainOrder.slice(0, 2)), current.chainOrder);
  assert.equal(result.defaultChain, current.defaultChain);
  assert.deepEqual(result.shortcutTargets, current.shortcutTargets);
  assert.equal(result.actionClickBehavior, "options");
  assert.equal(result.chains.chain_123455, undefined);
  assert.equal(new Set(result.chainOrder).size, 6);
  const root = result.chainOrder[2];
  const copied = result.chains[root];
  assert.equal(copied.name, "A");
  assert.equal(copied.actions[0].chainKey, copied.nextChainKey);
  assert.equal(result.chains[copied.fallbackChainKey].nextChainKey, root);
  const last = result.chains[copied.nextChainKey].actions[0].elseChainKey;
  assert.deepEqual(json(result.chains[last]), chain("Last", { nextChainKey: last }));
  assert.deepEqual(json(result.chains.chain_123456), current.chains.chain_123456);
  assert.deepEqual(json(parsed.config.chains.last), source.chains.last);
});

test("dangling references cannot run unrelated local chains", () => {
  const current = { chains: { single: chain("Local") } };
  const parsed = parse(chain("Shared", { fallbackChainKey: "single", actions: [{ type: "run_chain", chainKey: "single" }] }));
  assert.equal(parsed.missing, 2);
  const result = api.importedConfig(current, parsed, "add", true);
  const added = result.chains[result.chainOrder[1]];
  assert.equal(added.fallbackChainKey, "");
  assert.equal(added.actions[0].chainKey, "");
});

test("restore normalizes order and preserves shortcut overrides, default and optional timers", () => {
  const backup = {
    chains: { a: chain("First", timers), b: chain("Second") },
    chainOrder: ["b", "stale", "b"],
    defaultChain: "a",
    shortcutTargets: { execute_chain_2: "b", execute_chain_5: null },
  };
  const parsed = parse(backup);
  assert.equal(parsed.kind, "backup");
  const restored = api.importedConfig(empty, parsed, "replace", true);
  assert.deepEqual(json(restored), { ...backup, chainOrder: ["b", "a"] });
  assert.deepEqual(json(api.importedConfig(empty, parsed, "replace", false).chains.a), chain("First"));
  assert.throws(() => parse(empty), { name: "TypeError" });
  const copies = api.importedConfig(empty, parsed, "add", true);
  assert.deepEqual(json(copies.chains[copies.defaultChain]), backup.chains.a);
  assert.equal(copies.shortcutTargets, undefined);
});

test("invalid backups and shares fail before import", () => {
  assert.throws(() => api.parseTransfer("{"));
  for (const value of [
    null, [], {}, { chains: {} }, { chains: [] }, { type: "hotkey-chain", version: 3, chain: chain("Broken") },
    { name: "Bad", actions: [null] }, { name: "Bad", actions: [{ type: "constructor" }] },
    chain("Bad", { nextChainKey: "__proto__" }), chain("Bad", { actions: [{ type: 'bad"key' }] }),
    { chains: { ["__proto__"]: chain("Bad") } }, { chains: { "x y": chain("Bad") } },
    { chains: { a: chain("Bad") }, chainOrder: ["toString"] },
    { chains: { a: chain("Bad") }, shortcutTargets: { execute_chain_1: "constructor" } },
  ]) assert.throws(() => parse(value), { name: "TypeError" });
});
