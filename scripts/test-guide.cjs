const assert = require("node:assert/strict");
const { chromium } = require(process.env.PLAYWRIGHT_CORE || "playwright-core");
const ext = require("node:path").resolve(process.env.EXTENSION_PATH || "extension");

async function check(context, base) {
  const optionsUrl = new URL("options.html", base).href;
  let page;
  const deadline = Date.now() + 5000;
  while (Date.now() < deadline) {
    page = context.pages().find(p => p.url() === optionsUrl);
    if (page) break;
    await new Promise(r => setTimeout(r, 40));
  }
  assert.ok(page, "First install should open options.html");
  const panel = await context.newPage();
  await panel.goto(new URL("sidepanel.html", base).href);
  await panel.locator("#startGuide").waitFor();
  await panel.locator("#startGuide").click();
  await page.waitForFunction(async () => (await chrome.tabs.getCurrent()).active);
  const config = () => page.evaluate(async () => (await chrome.storage.local.get("hotkeyChainConfig")).hotkeyChainConfig);
  const guide = page.locator("#quickStart");
  const importButton = guide.locator("#emptyImportBtn");
  async function reopenOptions(selector) {
    const count = context.pages().length;
    await panel.bringToFront();
    await panel.locator(selector).click();
    await page.waitForFunction(async () => (await chrome.tabs.getCurrent()).active);
    assert.equal(context.pages().length, count);
    await guide.waitFor();
  }
  const cards = page.locator(".chain-card");
  const steps = page.locator("#chainEditConfig .action-config");
  const web = await context.newPage();
  await web.route("https://example.org/**", route => route.fulfill({
    contentType: "text/html", body: '<main style="height:4000px">Example</main>',
  }));
  await web.goto("https://example.org/");
  await web.evaluate(() => window.scrollTo(0, 900));
  await page.bringToFront();
  await guide.waitFor();
  await cards.first().waitFor();
  await page.reload();
  await guide.waitFor();
  const initial = await config();
  assert.equal(await importButton.isVisible(), false);
  await page.locator("#chainSearchInput").fill("no-such-chain-xyz");
  await guide.waitFor({ state: "hidden" });
  await reopenOptions("#startGuide");
  await page.locator("#createExample:focus").waitFor();
  await page.locator("#dismissGuide").click();
  await guide.waitFor({ state: "hidden" });
  await panel.locator("#panelGuide").waitFor({ state: "hidden" });
  await page.reload();
  await cards.first().waitFor();
  assert.equal(await guide.isVisible(), false);

  await page.locator("#batchStart").click();
  await page.locator("#preferencesDropdownBtn").click();
  await page.locator("#openGuide").click();
  await guide.waitFor();
  await page.locator("#batchBar").waitFor({ state: "hidden" });
  await page.locator("#createExample").click();
  await steps.nth(1).waitFor();
  assert.equal(await steps.count(), 2);
  const before = await page.evaluate(async () => {
    const [tab] = await chrome.tabs.query({ url: "https://example.org/*" });
    return chrome.tabs.getZoom(tab.id);
  });
  assert.ok(await web.evaluate(() => window.scrollY > 0));
  await page.locator("#testChainBtn").click();
  await web.waitForFunction(() => window.scrollY === 0);
  await page.waitForFunction(async initial => {
    const [tab] = await chrome.tabs.query({ url: "https://example.org/*" });
    return await chrome.tabs.getZoom(tab.id) > initial;
  }, before);
  await page.bringToFront();
  await page.reload();
  await cards.first().waitFor();
  const saved = await config();
  const [example, ...rest] = saved.chainOrder;
  assert.deepEqual(rest, initial.chainOrder);
  assert.equal(saved.defaultChain, initial.defaultChain);
  for (const key of rest) assert.deepEqual(saved.chains[key], initial.chains[key]);
  assert.deepEqual(saved.chains[example].actions.map(a => a.type), ["scroll_to_top", "zoom_in"]);

  const search = page.locator("#chainSearchInput");
  await search.fill("no-such-chain-xyz");
  await page.locator("#resetMainSearchBtn").click();
  assert.equal(await search.inputValue(), "");
  await cards.first().waitFor();
  await page.setViewportSize({ width: 390, height: 700 });
  await page.emulateMedia({ colorScheme: "dark" });
  await page.evaluate(() => chrome.storage.local.set({
    hotkeyChainConfig: { chains: {}, chainOrder: [], defaultChain: null },
  }));
  await cards.first().waitFor({ state: "hidden" });
  await guide.waitFor();
  assert.ok(await guide.evaluate(el => el.scrollWidth <= el.clientWidth && el.getBoundingClientRect().right <= innerWidth));
  await panel.locator("#emptyActionBtn").waitFor();
  await reopenOptions("#emptyActionBtn");
  await importButton.click();
  await page.locator("#transferModal:focus-within").waitFor();
  await page.keyboard.press("Escape");
  await page.locator("#transferModal").waitFor({ state: "hidden" });
  await page.locator("#emptyAddBtn").click();
  const first = page.locator("#firstStep");
  await first.waitFor();
  assert.ok(await first.evaluate(el => el.scrollWidth <= el.clientWidth && el.getBoundingClientRect().right <= innerWidth));
  await first.locator('[data-first-action="scroll_to_top"]').click();
  await steps.first().waitFor();
  assert.equal(await first.isVisible(), false);
  await page.waitForFunction(async () => {
    const { hotkeyChainConfig: cfg } = await chrome.storage.local.get("hotkeyChainConfig");
    return cfg.chains[cfg.chainOrder[0]]?.actions.length === 1;
  });
  await page.reload();
  await cards.first().waitFor();
  const blank = await config();
  assert.equal(await importButton.isVisible(), false);
  assert.deepEqual(blank.chainOrder, [blank.defaultChain]);
  assert.deepEqual(blank.chains[blank.defaultChain].actions.map(a => a.type), ["scroll_to_top"]);
  await panel.bringToFront();
  const input = panel.locator("#searchInput");
  const reset = panel.locator("#emptyActionBtn");
  for (const tab of ["#tabMyChains", "#tabTemplates"]) {
    await panel.locator(tab).click();
    await input.fill("no-such-chain-xyz");
    await input.press("ArrowDown");
    await panel.locator("#emptyActionBtn:focus").waitFor();
    await reset.press("Enter");
    await reset.waitFor({ state: "hidden" });
    assert.equal(await input.inputValue(), "");
    await panel.locator("#searchInput:focus").waitFor();
  }
  await page.evaluate(() => chrome.storage.local.set({
    hotkeyChainConfig: { chains: {}, chainOrder: [], defaultChain: null }, showQuickStart: true,
  }));
  await cards.first().waitFor({ state: "hidden" });
  await panel.locator("#templatesList .btn-add-template").first().click();
  await panel.locator("#chainsList .chain-item").first().waitFor();
  await cards.first().waitFor();
  await guide.waitFor({ state: "hidden" });
  const fromTemplate = await config();
  assert.deepEqual(fromTemplate.chainOrder, [fromTemplate.defaultChain]);
  console.log("Guide reuse, dismissal, example, keyboard reset, empty library and first actions passed");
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
