// Real MV3 regression check. Same Playwright setup as bench-grid.cjs.
const assert = require("node:assert/strict");
const { chromium } = require(process.env.PLAYWRIGHT_CORE || "playwright-core");
const ext = require("node:path").resolve(process.env.EXTENSION_PATH || "extension");

async function check(context, base) {
  const page = await context.newPage();
  await page.goto(new URL("options.html", base).href);
  await page.waitForSelector(".chain-card");
  const order = Array.from({ length: 125 }, (_, i) => "key_" + i);
  await page.evaluate(async keys => {
    const chains = Object.fromEntries(keys.map((key, i) => [key, {
      name: "Demo " + i,
      description: i === 4 ? "only-here" : "",
      actions: Array.from({ length: i % 5 }, () => ({ type: "copy_url" })),
    }]));
    chains.key_0.nextChainKey = "key_1";
    await chrome.storage.local.set({ hotkeyChainConfig: { chains, chainOrder: keys, defaultChain: keys[0] } });
  }, order);
  await page.waitForFunction(() => document.querySelector("#mainChainCount").textContent === "125");
  const grid = page.locator("#chains-container");
  const cards = grid.locator(".chain-card");
  const box = page.locator("#chainSearchInput");
  const ids = locator => locator.evaluateAll(nodes => nodes.map(n => n.dataset.chainKey));
  assert.equal(await grid.locator(".workflow-incoming").count(), 1);
  assert.ok(await cards.count() < 30);
  await box.fill("only-here");
  assert.deepEqual(await ids(cards), ["key_4"]);
  await box.fill("  DeMo 12 ");
  assert.deepEqual(await ids(cards), ["key_12", ...order.slice(120)]);
  await box.press("Escape");
  await box.fill("copy_url");
  await box.press("Tab");
  assert.deepEqual(await ids(cards), order.filter((_, i) => i % 5));
  await page.locator("#clearChainSearchBtn").click();
  console.log("Search, workflow badges, Tab, Escape and clear passed");

  for (const width of [1280, 590, 970]) {
    await page.setViewportSize({ width, height: 720 });
    await page.evaluate(() => window.scrollTo(0, 0));
    const seen = new Set();
    for (let i = 0; i < 110; i++) {
      const visible = await page.evaluate(async () => {
        await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
        const nodes = [...document.querySelectorAll(".chain-card")];
        const ids = nodes.filter(el => {
          const rect = el.getBoundingClientRect();
          return rect.top < innerHeight && rect.bottom > 0;
        }).map(el => el.dataset.chainKey);
        window.scrollBy(0, 450);
        return ids;
      });
      assert.ok(visible.length, "blank viewport at " + width + " / " + i);
      visible.forEach(id => seen.add(id));
      if (seen.has(order.at(-1))) break;
    }
    assert.deepEqual([...seen], order);
    console.log("Scrolled through all cards at width", width);
  }

  await page.evaluate(() => window.scrollTo(0, 0));
  await page.waitForSelector('.chain-card[data-chain-key="key_0"]');
  const handle = await cards.first().locator(".drag-handle").boundingBox();
  await page.mouse.move(handle.x + 5, handle.y + 5);
  await page.mouse.down();
  await page.mouse.move(handle.x + 25, handle.y + 10, { steps: 5 });
  await page.waitForSelector(".sortable-ghost", { state: "attached" });
  await page.mouse.wheel(0, 1500);
  await page.waitForTimeout(400);
  await page.mouse.move(430, 420, { steps: 12 });
  await page.waitForTimeout(250);
  await page.mouse.up();
  await page.waitForFunction(() => currentConfig.chainOrder[0] !== "key_0" && !saveConfigDirty && !saveConfigInFlight);
  const moved = await page.evaluate(() => currentConfig.chainOrder);
  assert.ok(moved.indexOf("key_0") >= 4);
  assert.deepEqual(moved.filter(k => k !== "key_0"), order.slice(1));
  assert.equal(moved.length, order.length);
  await page.reload();
  await page.waitForSelector(".chain-card");
  assert.deepEqual(await page.evaluate(() => currentConfig.chainOrder), moved);
  console.log("Cross-screen drag persisted at index", moved.indexOf("key_0"));

  await box.fill("only-here");
  await cards.locator(".duplicate-chain-btn").click();
  await page.waitForFunction(() => document.querySelectorAll(".chain-card").length === 2);
  await cards.last().locator(".delete-chain-btn").click();
  await page.locator('[data-answer="yes"]').click();
  await page.waitForFunction(() => document.querySelectorAll(".chain-card").length === 1);
  await cards.locator(".edit-chain-btn").click();
  await page.locator("#chainNameInput").fill("Renamed");
  await page.locator("#backBtn").click();
  await box.fill("Renamed");
  assert.deepEqual(await ids(cards), ["key_4"]);
  await page.waitForFunction(() => !saveConfigDirty && !saveConfigInFlight);
  const stored = await page.evaluate(async () => (await chrome.storage.local.get("hotkeyChainConfig")).hotkeyChainConfig);
  assert.equal(stored.chains.key_4.name, "Renamed");
  assert.deepEqual(stored.chainOrder, moved);
  console.log("Duplicate, delete, rename and storage passed");

  const panel = await context.newPage();
  await panel.goto(new URL("sidepanel.html", base).href);
  const rows = panel.locator("#chainsList .chain-item");
  await rows.first().waitFor();
  const input = panel.locator("#searchInput");
  await input.fill("renamed");
  assert.deepEqual(await ids(rows), ["key_4"]);
  await input.fill("xyz-no-such");
  assert.equal(await rows.count(), 0);
  await input.press("Escape");
  assert.deepEqual(await ids(rows), moved);
  await page.evaluate(() => chrome.storage.local.set({ localeOverride: "zh_CN" }));
  await panel.waitForFunction(() => panelLocale === "zh_CN" && !!localeOverrideMap);
  await input.fill("复制");
  assert.deepEqual(await ids(rows), moved.filter(k => Number(k.slice(4)) % 5));
  await page.evaluate(() => chrome.storage.local.set({ localeOverride: "en" }));
  await panel.waitForFunction(() => panelLocale === "en" && actionLabel("copy_url") === "Copy URL");
  assert.equal(await rows.count(), 0);
  await input.fill("Copy URL");
  assert.deepEqual(await ids(rows), moved.filter(k => Number(k.slice(4)) % 5));
  await input.press("ArrowDown");
  assert.ok(await rows.first().locator(".btn-run").evaluate(el => el === document.activeElement));
  await page.evaluate(() => chrome.storage.local.set({ localeOverride: "auto" }));
  await panel.waitForFunction(() => panelLocale === "auto" && !localeOverrideMap);
  console.log("Side panel and localized matches passed");

  await page.bringToFront();
  const downloading = page.waitForEvent("download");
  await page.locator("#exportBtn").evaluate(el => el.click());
  const download = await downloading;
  const exported = JSON.parse(require("node:fs").readFileSync(await download.path(), "utf8"));
  assert.deepEqual(exported, stored);
  exported.chains.key_4.name = "Imported";
  exported.defaultChain = "key_4";
  page.once("dialog", dialog => dialog.accept());
  await page.locator("#importFileInput").setInputFiles({
    name: "chains.json", mimeType: "application/json", buffer: Buffer.from(JSON.stringify(exported)),
  });
  await page.waitForFunction(() => currentConfig.chains.key_4.name === "Imported" && !saveConfigDirty && !saveConfigInFlight);
  await box.fill("imported");
  assert.deepEqual(await ids(grid.locator(".is-default")), ["key_4"]);
  await input.fill("imported");
  await rows.first().waitFor();
  assert.deepEqual(await ids(rows), ["key_4"]);
  await page.reload();
  await page.waitForSelector(".chain-card");
  assert.deepEqual(await page.evaluate(() => currentConfig), exported);
  console.log("Export, import, default, panel sync and reload passed");

  const big = Array.from({ length: 1000 }, (_, i) => "stress_" + i);
  await page.evaluate(keys => {
    currentConfig = {
      chainOrder: keys,
      chains: Object.fromEntries(keys.map(k => [k, { name: k, actions: [] }])),
      defaultChain: keys[0],
    };
    renderMainView();
  }, big);
  await page.evaluate(() => window.scrollTo(0, document.body.scrollHeight));
  await page.waitForSelector('.chain-card[data-chain-key="stress_999"]');
  assert.ok(await cards.count() < 30);
  await page.evaluate(() => window.scrollTo(0, 0));
  await page.waitForSelector('.chain-card[data-chain-key="stress_0"]');
  await box.fill("stress_998");
  assert.deepEqual(await ids(cards), ["stress_998"]);
  console.log("1,000 chains, jump to bottom and back passed");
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
