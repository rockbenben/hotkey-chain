const assert = require("node:assert/strict");
const { chromium } = require(process.env.PLAYWRIGHT_CORE || "playwright-core");
const ext = require("node:path").resolve(process.env.EXTENSION_PATH || "extension");

async function check(context, base) {
  const page = await context.newPage();
  await page.goto(new URL("options.html", base).href);
  await page.locator("#dismissGuide").click();
  const order = Array.from({ length: 120 }, (_, i) => `sample_${i}`);
  await page.evaluate(async chainOrder => {
    const chains = Object.fromEntries(chainOrder.map((key, i) => [key, {
      name: `Café ${i}`, description: i % 2 ? "Research" : "Admin",
      actions: [{ type: "copy_url" }], pinToMenu: i % 3 === 0,
      autoRunPatterns: i === 1 ? "https://example.org/*" : "",
    }]));
    await chrome.storage.local.set({ hotkeyChainConfig: { chains, chainOrder, defaultChain: chainOrder[0] } });
  }, order);
  await page.reload();
  const search = page.locator("#chainSearchInput");
  const group = page.locator("#groupFilter");
  const status = page.locator("#statusFilter");
  const cards = page.locator(".chain-card");
  const stored = () => page.evaluate(async () => (await chrome.storage.local.get("hotkeyChainConfig")).hotkeyChainConfig);
  const count = n => page.waitForFunction(n => document.querySelector("#mainChainCount").textContent === `${n} / 120`, n);
  const move = page.locator("#batchMove");
  const selectAll = page.locator("#batchAll");
  const destination = page.locator("#moveGroup");
  const name = "Work & <Focus>";
  await cards.first().waitFor();
  await search.fill("Ctrl + Shift + H");
  await count(1);
  assert.equal(await cards.first().getAttribute("data-chain-key"), "sample_0");
  await status.selectOption("unassigned");
  await count(0);
  await status.selectOption("");
  await search.fill("ＣＡＦＥ research copy_url");
  await count(60);
  assert.ok(await cards.count() < 60);
  await page.locator("#batchStart").click();
  await selectAll.check();
  assert.ok(await move.evaluate(button => button.innerText.includes(document.querySelector("label[for=moveGroup]").textContent)));
  await move.click();
  assert.match(await page.locator("#moveSummary").innerText(), /60/);
  assert.equal(await page.locator("#moveAnchor option").count(), 0);
  await destination.selectOption("new");
  await page.locator("#moveNewGroup").fill(name);
  await page.locator("#moveApply").click();
  await page.locator(".group-chip").first().waitFor();
  const snapshot = await stored();
  assert.deepEqual(snapshot.chainOrder, order);
  order.forEach((key, i) => assert.equal(snapshot.chains[key].groupName, i % 2 ? name : undefined));
  await page.reload();
  await page.locator(".group-chip").first().click();
  await count(60);
  await status.selectOption("shortcut");
  const assigned = await page.locator("#mainChainCount").innerText();
  await status.selectOption("unassigned");
  const unassigned = await page.locator("#mainChainCount").innerText();
  assert.equal(parseInt(assigned) + parseInt(unassigned), 60);
  await status.selectOption("pinned");
  await count(20);
  assert.ok(await cards.first().locator(".drag-handle").isVisible());
  await status.selectOption("triggers");
  await count(1);
  assert.equal(await cards.first().getAttribute("data-chain-key"), "sample_1");
  await search.fill("impossible");
  await count(0);
  await page.locator("#resetMainSearchBtn").click();
  assert.equal(await group.inputValue(), "");
  assert.equal(await status.inputValue(), "");
  assert.ok(await cards.first().locator(".drag-handle").isVisible());
  await search.fill("Focus 119");
  await count(1);
  await page.locator("#batchStart").click();
  await selectAll.check();
  await move.click();
  await destination.selectOption(":");
  await page.keyboard.press("Escape");
  assert.equal((await stored()).chains.sample_119.groupName, name);
  await move.click();
  await destination.selectOption(":");
  await page.locator("#moveApply").click();
  await count(0);
  assert.equal((await stored()).chains.sample_119.groupName, undefined);
  await page.locator("#batchClose").click();
  await search.fill("Cafe 119");
  await cards.locator(".edit-chain-btn").click();
  await page.locator("#chainGroupInput").fill("Review");
  await page.locator("#backBtn").click();
  await page.waitForFunction(async () => (await chrome.storage.local.get("hotkeyChainConfig")).hotkeyChainConfig.chains.sample_119.groupName === "Review");
  await page.reload();
  await group.selectOption({ label: "Review (1)" });
  await count(1);
  assert.equal(await cards.locator(".group-chip").innerText(), "Review");
  assert.deepEqual((await stored()).chainOrder, order);
  await page.setViewportSize({ width: 320, height: 520 });
  await page.emulateMedia({ colorScheme: "dark" });
  await page.locator("#preferencesDropdownBtn").click();
  await page.locator("#localeSelect").selectOption("de");
  await page.locator('html[lang="de"]').waitFor();
  await page.keyboard.press("Escape");
  await count(1);
  await page.locator("#batchStart").click();
  await selectAll.check();
  await page.locator("#batchMove").click();
  for (const selector of [".toolbar", "#batchBar", "#moveDialog"]) {
    assert.ok(await page.locator(selector).evaluate(el => el.scrollWidth <= el.clientWidth), selector);
  }
  await page.keyboard.press("Escape");
  await page.goto(new URL("sidepanel.html", base).href);
  await page.locator("#searchInput").fill("ctrl+shift+h");
  await page.locator('#chainsList [data-chain-key="sample_0"].chain-item').waitFor();
  assert.equal(await page.locator("#chainsList .chain-item").count(), 1);
  console.log("Cross-field search, hidden results, group edits, filters, cancellation and persistence passed");
}

async function main() {
  const context = await chromium.launchPersistentContext("", {
    channel: "chromium", headless: true, locale: "en-US",
    args: ["--disable-extensions-except=" + ext, "--load-extension=" + ext],
  });
  context.setDefaultTimeout(6000);
  const errors = [];
  context.on("page", p => p.on("pageerror", e => errors.push(e.message)));
  try {
    const worker = context.serviceWorkers()[0] || await context.waitForEvent("serviceworker");
    await check(context, worker.url());
    assert.deepEqual(errors, []);
  } finally {
    await context.close();
  }
}
main();
