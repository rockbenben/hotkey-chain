const assert = require("node:assert/strict");
const { chromium } = require(process.env.PLAYWRIGHT_CORE || "playwright-core");
const ext = require("node:path").resolve(process.env.EXTENSION_PATH || "extension");

async function check(page) {
  await page.locator("#dismissGuide").click();
  const order = Array.from({ length: 88 }, (_, i) => "key_" + i);
  await page.evaluate(async chainOrder => {
    const chains = Object.fromEntries(chainOrder.map((key, i) => [key, {
      name: "Demo " + i, description: i % 2 ? "odd" : "even", actions: [{ type: "copy_url" }],
    }]));
    chains.key_0.nextChainKey = "key_1";
    chains.key_0.autoRunPatterns = "https://example.org/*";
    chains.key_1.fallbackChainKey = "key_4";
    chains.key_4.nextChainKey = "key_0";
    await chrome.storage.local.set({ hotkeyChainConfig: {
      chains, chainOrder, defaultChain: "key_0", shortcutTargets: { execute_chain_1: "key_1" },
    } });
  }, order);
  await page.reload();
  const stored = () => page.evaluate(async () => (await chrome.storage.local.get("hotkeyChainConfig")).hotkeyChainConfig);
  await page.locator("#preferencesDropdownBtn").click();
  await page.locator("#localeSelect").selectOption("de");
  await page.locator('html[lang="de"]').waitFor();
  await page.keyboard.press("Escape");
  const start = page.getByRole("button", { name: "Auswählen", exact: true });
  const bar = page.locator("#batchBar");
  const action = name => bar.getByRole("button", { name, exact: true }).click();
  const count = bar.locator("#batchCount");
  const search = page.locator("#chainSearchInput");
  const all = bar.locator("#batchAll");
  const checks = page.locator(".batch-check");
  await start.click();
  await checks.first().check();
  await search.fill("no-match-here");
  await bar.locator("#batchClear").click();
  assert.ok(await search.evaluate(el => document.activeElement === el));
  await search.press("Escape");
  await all.check();
  assert.equal(await count.innerText(), "Ausgewählt: 88");
  await action("Löschen");
  assert.equal(await page.locator("dialog[open] .batch-review").count(), 0);
  assert.deepEqual((await stored()).chainOrder, order);
  await all.uncheck();
  await page.locator(".chain-title").first().click();
  await checks.nth(2).click({ modifiers: ["Shift"] });
  await search.fill("odd");
  assert.equal(await count.innerText(), "Ausgewählt: 3 · Ausgefiltert: 2");
  await all.check();
  assert.match(await count.innerText(), /46/);
  await all.uncheck();
  assert.match(await count.innerText(), /Ausgewählt: 2/);
  await search.press("Escape");
  assert.equal(await search.inputValue(), "");
  assert.equal(await count.innerText(), "Ausgewählt: 2");
  await search.press("Escape");
  await start.click();
  await search.press("ArrowDown");
  await page.keyboard.press("Space");
  await page.keyboard.press("ArrowDown");
  await page.keyboard.press("Enter");
  assert.equal(await count.innerText(), "Ausgewählt: 2");
  await page.locator("#batchMove").click();
  assert.equal(await page.locator("#moveSummary").innerText(), "Ausgewählt: 2");
  await page.locator("#moveGroup").selectOption("new");
  await page.locator("#moveNewGroup").fill("Archive");
  await page.locator("#moveApply").click();
  await page.locator(".group-chip").first().waitFor();
  const grouped = await stored();
  assert.deepEqual(order.filter(k => grouped.chains[k].groupName === "Archive"), order.slice(0, 2));
  await action("Auswahl exportieren");
  const download = page.waitForEvent("download");
  await page.locator("#transferDownload").click();
  const exported = JSON.parse(require("node:fs").readFileSync(await (await download).path(), "utf8"));
  assert.deepEqual(Object.keys(exported.chains), order.slice(0, 2));
  await page.keyboard.press("Escape");
  await page.locator("#transferModal").waitFor({ state: "hidden" });
  await action("Duplizieren");
  await start.waitFor();
  const copied = await stored();
  const [first, second] = copied.chainOrder.slice(-2);
  assert.equal(copied.chains[first].nextChainKey, second);
  assert.ok(!copied.chains[first].autoRunPatterns);
  assert.ok(copied.chains.key_0.autoRunPatterns);
  await start.click();
  await search.fill("Archive");
  await checks.first().check();
  await checks.nth(1).check();
  await search.fill("odd");
  await page.setViewportSize({ width: 320, height: 680 });
  await page.emulateMedia({ colorScheme: "dark" });
  assert.ok(await bar.evaluate(el => el.scrollWidth <= el.clientWidth));
  await action("Löschen");
  const dialog = page.locator("#batchDeleteDialog[open]");
  await dialog.waitFor();
  assert.match(await dialog.locator("p").innerText(), /Ausgefiltert: 1/);
  assert.deepEqual(await dialog.locator("li").allTextContents(), ["Demo 0", "Demo 1"]);
  await dialog.locator('[value="cancel"]:focus').waitFor();
  await page.keyboard.press("Escape");
  await dialog.waitFor({ state: "detached" });
  assert.deepEqual(await stored(), copied);
  await action("Löschen");
  await dialog.getByRole("button", { name: "Löschen", exact: true }).click();
  await page.getByText(/^Gelöscht: 2 · /).waitFor();
  const deleted = await stored();
  assert.deepEqual(deleted.chainOrder, copied.chainOrder.slice(2));
  assert.equal(deleted.chains.key_4.nextChainKey, undefined);
  assert.equal(deleted.shortcutTargets.execute_chain_1, null);
  await page.locator(".toast", { hasText: "Gelöscht: 2" }).locator(".toast-action-btn").click();
  await page.locator("#mainChainCount").getByText(/\/ 90$/).waitFor();
  await page.reload();
  assert.deepEqual(await stored(), copied);
  await page.locator('.delete-chain-btn[data-chain-key="key_1"]').waitFor();
  const [confirmation] = await Promise.all([
    page.waitForEvent("dialog").then(async dialog => {
      await dialog.accept();
      return dialog;
    }),
    page.locator('.delete-chain-btn[data-chain-key="key_1"]').click(),
  ]);
  assert.equal(confirmation.type(), "confirm");
  assert.match(confirmation.message(), /Demo 1/);
  const undo = page.locator(".toast-action-btn");
  await undo.waitFor();
  assert.equal((await stored()).chains.key_0.nextChainKey, undefined);
  await undo.click();
  await page.locator('.delete-chain-btn[data-chain-key="key_1"]').waitFor();
  assert.deepEqual(await stored(), copied);
  console.log("Selection across filters, grouping, JSON download, duplication, deletion and undo passed");
}

async function main() {
  const context = await chromium.launchPersistentContext("", {
    channel: "chromium", headless: true, locale: "en-US",
    args: ["--disable-extensions-except=" + ext, "--load-extension=" + ext],
  });
  context.setDefaultTimeout(6000);
  try {
    const worker = context.serviceWorkers()[0] || await context.waitForEvent("serviceworker");
    const page = await context.newPage();
    const errors = [];
    page.on("pageerror", e => errors.push(e.message));
    await page.goto(new URL("options.html", worker.url()).href);
    await check(page);
    assert.deepEqual(errors, []);
  } finally {
    await context.close();
  }
}
main();
