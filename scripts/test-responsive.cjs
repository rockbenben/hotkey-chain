const assert = require("node:assert/strict");
const { chromium } = require(process.env.PLAYWRIGHT_CORE || "playwright-core");
const ext = require("node:path").resolve(process.env.EXTENSION_PATH || "extension");

async function check(context, base) {
  const page = await context.newPage();
  const resize = (width, height) => page.setViewportSize({ width, height });
  const first = selector => page.locator(selector).first();
  const fits = async selector => {
    const el = first(selector);
    await el.waitFor();
    const clipped = await el.evaluate(node => {
      const rect = node.getBoundingClientRect();
      return rect.left < -1 || rect.right > innerWidth + 1 || node.scrollWidth > node.clientWidth + 1;
    });
    assert.equal(clipped, false, `${selector} at ${page.viewportSize().width}px`);
  };

  await page.emulateMedia({ colorScheme: "dark", reducedMotion: "reduce" });
  await page.goto(new URL("options.html", base).href);
  await page.locator("#dismissGuide").click();
  await page.locator("#preferencesDropdownBtn").click();
  await page.locator("#localeSelect").selectOption("de");
  await page.locator('html[lang="de"]').waitFor();
  await page.keyboard.press("Escape");
  await page.reload();
  await page.locator('html[lang="de"][data-bs-theme="dark"]').waitFor();
  for (const [width, columns] of [[1920, 5], [768, 2], [320, 1]]) {
    await resize(width, 700);
    await fits(".chains-grid");
    const count = await first(".chains-grid").evaluate(grid =>
      new Set(Array.from(grid.querySelectorAll(".chain-card"), card => card.offsetLeft)).size);
    assert.equal(count, columns);
    await fits(".chain-card-actions");
  }
  const buttons = page.locator(".header-util-btn");
  assert.equal(await buttons.evaluateAll(nodes => new Set(nodes.map(n => n.offsetTop)).size), 1);
  for (const button of await buttons.all()) {
    assert.ok(await button.getAttribute("aria-label"));
    assert.ok(await button.getAttribute("title"));
  }
  await resize(320, 360);
  await first("#preferencesDropdownBtn").click();
  await fits("#preferencesDialog");
  const choices = page.locator('#preferencesDialog input[name="actionClickBehavior"]');
  const positions = await choices.evaluateAll(inputs => inputs.map(input => {
    const box = input.getBoundingClientRect();
    return [box.x, box.width, getComputedStyle(input).colorScheme];
  }));
  assert.equal(new Set(positions.map(([x]) => x)).size, 1);
  assert.ok(positions.every(([, width, scheme]) => width >= 12 && scheme === "dark"));
  await first('#preferencesDialog [name="appearance"][value="light"]').locator("..").click();
  await page.emulateMedia({ colorScheme: "dark" });
  assert.equal(await choices.first().evaluate(input => getComputedStyle(input).colorScheme), "light");
  await first('#preferencesDialog [name="appearance"][value="system"]').locator("..").click();
  assert.equal(await choices.first().evaluate(input => getComputedStyle(input).colorScheme), "dark");
  const restore = first("#restoreDefaultsBtn");
  await restore.scrollIntoViewIfNeeded();
  assert.ok(await restore.evaluate(button => {
    const box = button.getBoundingClientRect();
    return [box.top + 2, box.bottom - 2].every(y => button.contains(document.elementFromPoint(box.x + box.width / 2, y)));
  }));
  await page.keyboard.press("Escape");
  assert.equal(await page.evaluate(() => SORTABLE_OPTIONS.animation), 0);
  await first(".edit-chain-btn").click();
  await fits(".edit-header-bar");
  await fits(".edit-actions");
  await first("#addActionBtn").click();
  await resize(768, 360);
  await fits("#actionPickerSearchInput");
  await first(".action-picker-item").click();
  await page.locator("#actionPickerModal").waitFor({ state: "hidden" });
  await resize(1024, 640);
  await first("#workflowDisclosure summary").click();
  await page.evaluate(() => window.scrollTo(0, document.body.scrollHeight));
  await first("#backBtn").waitFor();
  assert.ok((await first("#backBtn").boundingBox()).y >= 0);
  await first("#backBtn").click();
  await resize(640, 320);
  await first("#shortcutsBtn").click();
  await fits("#keyChrome");
  await fits("#keyRows .key-row");
  await first("#shortcutModal .modal-footer [data-bs-dismiss]").click();
  await page.emulateMedia({ colorScheme: "light" });
  await page.locator('html[data-bs-theme="light"]').waitFor();
  await fits(".toolbar");

  await resize(280, 320);
  await page.emulateMedia({ colorScheme: "dark" });
  for (const path of ["sidepanel.html", "sidepanel.html?mode=popup"]) {
    await page.goto(new URL(path, base).href);
    await fits(".chain-item[data-chain-key]");
    await fits(".sidepanel-nav-tabs");
    await first("#tabTemplates").click();
    await fits("#sidepanelCategories");
    await fits(".sidepanel-main");
    const last = page.locator("#sidepanelCategories button").last();
    await last.click();
    assert.equal(await last.getAttribute("aria-pressed"), "true");
    assert.ok(await last.evaluate(button => {
      const box = button.getBoundingClientRect();
      const parent = button.parentElement.getBoundingClientRect();
      return box.top >= parent.top - 1 && box.bottom <= parent.bottom + 1;
    }));
    const footer = await first(".sidepanel-footer").boundingBox();
    assert.ok(footer.y + footer.height <= page.viewportSize().height + 1);
  }
  await page.evaluate(() => chrome.storage.local.set({ localeOverride: "ar" }));
  await first('html[dir="rtl"]').waitFor();
  await fits(".sidepanel-container");
  assert.ok(await page.evaluate(() =>
    document.documentElement.getBoundingClientRect().left === 0 &&
    getComputedStyle(document.querySelector(".sidepanel-container")).direction === "rtl"
  ));
  await first("#tabMyChains").click();
  await fits(".chain-item[data-chain-key]");
  console.log("Responsive grid, editor, dialogs, theme switching, side panel and launcher passed");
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
