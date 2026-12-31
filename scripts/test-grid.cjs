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
  assert.equal(await box.inputValue(), "");
  await box.fill("copy_url");
  await box.press("Tab");
  assert.deepEqual(await ids(cards), order.filter((_, i) => i % 5));
  await box.press("Escape");
  assert.equal(await box.inputValue(), "");
  assert.ok(await box.evaluate(el => document.activeElement === el));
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
  const [deletion] = await Promise.all([
    page.waitForEvent("dialog").then(async dialog => {
      await dialog.accept();
      return dialog;
    }),
    cards.last().locator(".delete-chain-btn").click(),
  ]);
  assert.equal(deletion.type(), "confirm");
  assert.match(deletion.message(), /Demo 4/);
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
  await panel.waitForFunction(() => localeOverride === "zh_CN" && !!localeOverrideMap);
  await input.fill("复制");
  assert.deepEqual(await ids(rows), moved.filter(k => Number(k.slice(4)) % 5));
  await page.evaluate(() => chrome.storage.local.set({ localeOverride: "en" }));
  await panel.waitForFunction(() => localeOverride === "en" && actionLabel("copy_url") === "Copy URL");
  assert.equal(await rows.count(), 0);
  await input.fill("Copy URL");
  assert.deepEqual(await ids(rows), moved.filter(k => Number(k.slice(4)) % 5));
  await input.press("ArrowDown");
  assert.ok(await rows.first().locator(".btn-run").evaluate(el => el === document.activeElement));
  await page.evaluate(() => chrome.storage.local.set({ localeOverride: "auto" }));
  await panel.waitForFunction(() => localeOverride === "auto" && !localeOverrideMap);
  console.log("Side panel and localized matches passed");

  await page.bringToFront();
  const downloading = page.waitForEvent("download");
  await page.locator("#transferBtn").click();
  await page.locator("#transferDownload").click();
  const download = await downloading;
  const exported = JSON.parse(require("node:fs").readFileSync(await download.path(), "utf8"));
  assert.deepEqual(exported, stored);
  exported.chains.key_4.name = "Imported";
  exported.defaultChain = "key_4";
  await page.locator('#transferModal [data-mode="import"]').click();
  await page.locator("#importFileInput").setInputFiles({
    name: "chains.json", mimeType: "application/json", buffer: Buffer.from(JSON.stringify(exported)),
  });
  assert.ok(await page.locator('[name="importMode"][value="add"]').isChecked());
  await page.locator('[name="importMode"][value="replace"]').check();
  const safety = page.waitForEvent("download");
  await page.locator("#transferSafety").click();
  assert.deepEqual(JSON.parse(require("node:fs").readFileSync(await (await safety).path(), "utf8")), stored);
  await page.locator("#transferApply").click();
  await page.locator("#transferModal").waitFor({ state: "hidden" });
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

  await page.reload();
  await page.waitForSelector(".chain-card");
  await checkActionPicker(page);
  await checkAutomation(page);
  await checkActionHelp(page);
  await checkFeedback(context, page, panel);
  await checkShortcuts(context, page, panel);
  await checkTransfer(page);
  await checkPreferences(context, page, panel);
}

async function checkActionHelp(page) {
  await page.locator("#backBtn").click();
  await page.locator("#actionHelpBtn").click();
  const search = page.locator("#helpSearch");
  const rows = page.locator("#helpResults button");
  const article = page.locator("#helpDetail");
  const types = await rows.evaluateAll(nodes => nodes.map(node => node.dataset.type));
  const expectedTypes = await page.evaluate(() => Object.values(ACTION_TYPES));
  assert.deepEqual([...types].sort(), expectedTypes.sort());
  await rows.first().click();
  for (const [index, type] of types.entries()) {
    if (index) await page.keyboard.press("ArrowDown");
    assert.equal(await page.locator("#helpResults [aria-current]").getAttribute("data-type"), type);
    assert.equal(await page.locator("#helpActionTitle").textContent(), await rows.nth(index).textContent());
    assert.ok(await article.locator(".help-example p").textContent());
    assert.ok(await article.locator("dt").count() > 0);
    if (type === "confirm" || type === "ai_summarize") {
      const message = await page.evaluate(key => t(key), type === "confirm" ? "helpPurpose_confirm" : "hint_aiRequirement");
      assert.ok(message);
      assert.equal((await article.textContent()).split(message).length - 1, 1, type);
    }
  }
  await search.fill(await page.evaluate(() => t("browserPage_clear_browsing_data")));
  await page.locator('#helpResults button[data-type="open_browser_page"]').click();
  const destinations = await page.evaluate(() => BROWSER_PAGE_OPTIONS.map(key => t("browserPage_" + key)));
  const parameters = await article.locator("dd").allTextContents();
  for (const label of destinations) assert.ok(label && parameters.some(text => text.includes(label)), label);
  await search.clear();
  await page.locator("#helpCategory").selectOption("flow");
  await search.fill("wait_for_navigation");
  assert.equal(await rows.count(), 1);
  assert.match(await article.innerText(), /500.*60000/);
  await search.fill("nothing-matches-xyz");
  await page.locator("#helpReset").click();
  assert.equal(await rows.count(), types.length);
  await search.fill("https://example.org/search?q={selection}");
  assert.equal(await rows.first().getAttribute("data-type"), "open_url");
  await page.locator("#helpCreate").click();
  const input = page.locator(".open-url-input");
  const value = "https://example.org/?q={selection}";
  await input.fill(value);
  const help = page.locator(".step-help");
  await help.click();
  assert.equal(await page.locator("#helpResults [aria-current]").getAttribute("data-type"), "open_url");
  assert.ok(await article.locator("code", { hasText: "{selection}" }).count());
  await page.setViewportSize({ width: 390, height: 650 });
  assert.ok(await article.evaluate(el => el.scrollWidth <= el.clientWidth));
  await page.keyboard.press("Escape");
  assert.equal(await input.inputValue(), value);
  assert.ok(await help.evaluate(el => document.activeElement === el));
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.locator("#backBtn").click();
  await page.waitForFunction(() => !saveConfigDirty && !saveConfigInFlight);
  console.log("Action reference, examples, parameter ranges, creation and editor help passed");
}

async function checkPreferences(context, page, panel) {
  await page.evaluate(async () => {
    await chrome.storage.local.remove("localeOverride");
    localStorage.setItem("hotkey_chain_locale", "ar");
  });
  await page.reload();
  await page.locator('html[lang="ar"][dir="rtl"]').waitFor();
  await panel.locator('html[lang="ar"][dir="rtl"]').waitFor();
  assert.equal(await page.evaluate(() => localStorage.getItem("hotkey_chain_locale")), null);
  await page.evaluate(() => chrome.storage.local.set({ localeOverride: "auto" }));
  await page.locator('html[dir="ltr"]').waitFor();
  await panel.locator('html[dir="ltr"]').waitFor();
  await panel.emulateMedia({ colorScheme: "dark" });
  await panel.bringToFront();
  const beforeOpen = context.pages().length;
  await panel.locator("#openOptionsBtn").click();
  await page.waitForFunction(async () => (await chrome.tabs.getCurrent()).active);
  assert.equal(context.pages().length, beforeOpen);
  await page.emulateMedia({ colorScheme: "dark" });
  const dialog = page.locator("#preferencesDialog");
  const open = async () => {
    await page.waitForSelector(".chain-card");
    await page.locator("#preferencesDropdownBtn").click();
    await dialog.waitFor();
  };
  const choose = (name, value) => dialog.locator(`label:has(input[name="${name}"][value="${value}"])`).click();
  const theme = mode => page.locator(`html[data-bs-theme="${mode}"]`).waitFor();
  const config = () => page.evaluate(async () => (await chrome.storage.local.get("hotkeyChainConfig")).hotkeyChainConfig);
  await open();
  const before = await config();
  const key = before.chainOrder.find(k => k !== before.defaultChain);
  await theme("dark");
  await choose("appearance", "light");
  await theme("light");
  await panel.locator('html[data-bs-theme="light"]').waitFor();
  for (const mode of ["sidePanel", "popup", "options", "defaultChain"]) {
    await choose("actionClickBehavior", mode);
    await page.waitForFunction(() => !saveConfigDirty && !saveConfigInFlight);
    assert.equal((await config()).actionClickBehavior, mode);
    await page.waitForFunction(async popup => {
      const url = await chrome.action.getPopup({});
      return url === (popup ? chrome.runtime.getURL("sidepanel.html?mode=popup") : "");
    }, mode === "popup");
    await page.waitForFunction(async enabled =>
      !!(await chrome.sidePanel.getPanelBehavior()).openPanelOnActionClick === enabled, mode === "sidePanel");
  }
  await dialog.locator("#defaultChainSelect").selectOption(key);
  await page.waitForFunction(() => !saveConfigDirty && !saveConfigInFlight);
  assert.equal((await config()).defaultChain, key);
  await dialog.locator("#localeSelect").selectOption("ar");
  await page.locator('html[lang="ar"][dir="rtl"]').waitFor();
  await panel.locator('html[lang="ar"][dir="rtl"]').waitFor();
  await dialog.locator("#localeSelect").selectOption("de");
  await panel.locator('html[lang="de"][dir="ltr"]').waitFor();
  await page.evaluate(() => localStorage.setItem("hotkey_chain_locale", "ja"));
  await dialog.getByText("Sprache", { exact: true }).waitFor();
  await page.keyboard.press("Escape");
  await dialog.waitFor({ state: "hidden" });
  await page.setViewportSize({ width: 390, height: 600 });
  await page.reload();
  await open();
  await theme("light");
  assert.equal(await dialog.locator("#localeSelect").inputValue(), "de");
  await dialog.getByText("Sprache", { exact: true }).waitFor();
  assert.equal(await dialog.locator("#defaultChainSelect").inputValue(), key);
  assert.equal(await dialog.locator('[name="actionClickBehavior"]:checked').inputValue(), "defaultChain");
  assert.ok(await dialog.evaluate(el => el.scrollWidth <= el.clientWidth && el.getBoundingClientRect().right <= innerWidth));
  await choose("appearance", "system");
  await theme("dark");
  await page.emulateMedia({ colorScheme: "light" });
  await theme("light");
  await choose("appearance", "dark");
  await theme("dark");
  await dialog.locator("#checkAiStatusBtn").click();
  const report = dialog.locator("#aiReport");
  await report.locator("summary").click();
  await report.locator("pre").waitFor();
  assert.match(await report.innerText(), /extension page[\s\S]+service worker[\s\S]+page isolated[\s\S]+page main/);
  assert.equal(await page.locator(".modal.show").count(), 0);
  assert.ok(await dialog.evaluate(el => el.scrollWidth <= el.clientWidth));
  await report.locator("summary").click();
  const saved = await config();
  await Promise.all([
    page.waitForEvent("dialog").then(prompt => prompt.dismiss()),
    dialog.locator("#restoreDefaultsBtn").click(),
  ]);
  assert.deepEqual(await config(), saved);
  console.log("Preferences, toolbar behavior, default chain, theme, language, narrow dialog and reset cancellation passed");
}

async function checkTransfer(page) {
  await page.bringToFront();
  await page.reload();
  const config = () => page.evaluate(async () => (await chrome.storage.local.get("hotkeyChainConfig")).hotkeyChainConfig);
  const original = await config();
  original.chains.optional.nextChainKey = "failed";
  original.chains.optional.scheduleMinutes = 17;
  await page.evaluate(c => chrome.storage.local.set({ hotkeyChainConfig: c }), original);
  await page.reload();
  const modal = page.locator("#transferModal");
  await page.locator('.chain-card[data-chain-key="optional"] .share-chain-btn').click();
  const json = modal.locator(".transfer-review textarea");
  const links = modal.locator("#transferLinks");
  const download = modal.locator("a#transferDownload[download]");
  const previousUrl = await download.getAttribute("href");
  await links.uncheck();
  assert.notEqual(await download.getAttribute("href"), previousUrl);
  assert.deepEqual(JSON.parse(await json.inputValue()).chain, original.chains.optional);
  await modal.locator(".attention").first().waitFor();
  await links.check();
  await page.evaluate(() => Object.defineProperty(navigator, "clipboard", {
    configurable: true,
    value: { writeText: async text => { window.copiedJson = text; } },
  }));
  await modal.locator("#transferCopy").click();
  assert.equal(await page.evaluate(() => window.copiedJson), await json.inputValue());
  const downloading = page.waitForEvent("download");
  await download.press("Enter");
  const text = require("node:fs").readFileSync(await (await downloading).path(), "utf8");
  assert.equal(await page.evaluate(() => window.copiedJson), text);
  const bundle = JSON.parse(text);
  assert.deepEqual(bundle.chainOrder, ["optional", "failed"]);
  assert.deepEqual(Object.keys(bundle.chains).sort(), ["failed", "optional"]);
  assert.equal(bundle.version, 2);
  await modal.locator('[data-mode="import"]').click();
  const drop = modal.locator("#transferDrop");
  const dropFile = (name, content) => drop.evaluate((target, { name, content }) => {
    const dataTransfer = new DataTransfer();
    dataTransfer.items.add(new File([content], name));
    target.dispatchEvent(new DragEvent("drop", { bubbles: true, cancelable: true, dataTransfer }));
  }, { name, content });
  await dropFile("broken.json", "{");
  await modal.locator("#transferError").waitFor();
  await modal.locator("#transferPaste").fill("[]");
  await modal.locator("#transferPreview").click();
  await modal.locator("#transferError").waitFor();
  await dropFile("test.json", text);
  await modal.locator("#transferApply").waitFor();
  assert.equal(await modal.locator('[value="replace"]').count(), 0);
  assert.equal(await modal.locator("#transferTriggers").isChecked(), false);
  await modal.locator(".btn-close").click();
  await modal.waitFor({ state: "hidden" });
  assert.deepEqual(await config(), original);
  await page.locator("#transferBtn").click();
  await modal.locator('[data-mode="import"]').click();
  await modal.locator("#transferPaste").fill(text);
  await modal.locator("#transferPreview").click();
  await modal.locator("#transferApply").click();
  await modal.waitFor({ state: "hidden" });
  const merged = await config();
  const [root, child] = merged.chainOrder.slice(-2);
  assert.equal(merged.chainOrder.length, original.chainOrder.length + 2);
  assert.deepEqual(merged.chainOrder.slice(0, -2), original.chainOrder);
  assert.equal(merged.chains[root].nextChainKey, child);
  assert.equal(merged.chains[root].scheduleMinutes, undefined);
  assert.equal(merged.chains.optional.scheduleMinutes, 17);
  assert.deepEqual(merged.chains[child], original.chains.failed);
  assert.deepEqual(merged.shortcutTargets, original.shortcutTargets);
  await page.reload();
  await page.locator(`[data-chain-key="${root}"] .edit-chain-btn`).click();
  await page.locator("#exportChainBtn").click();
  assert.deepEqual(JSON.parse(await json.inputValue()).chainOrder, [root, child]);
  console.log("Workflow sharing, standalone export, file drop, invalid input, cancel, paste, safe copies and editor reload passed");
}

async function checkShortcuts(context, page, panel) {
  await page.reload();
  await page.waitForSelector('.chain-card[data-chain-key="failed"]');
  await panel.locator("#searchInput").fill("");
  const commands = await page.evaluate(() => chrome.commands.getAll());
  const shortcut = commands.find(c => c.name === "execute_chain_2").shortcut;
  assert.ok(shortcut);
  const config = () => page.evaluate(async () => (await chrome.storage.local.get("hotkeyChainConfig")).hotkeyChainConfig);
  const original = await config();
  const modal = page.locator("#shortcutModal");
  const row = modal.locator('[data-command="execute_chain_2"]');
  const target = row.locator(".key-target");
  const select = row.locator("select");
  const apply = row.locator(".btn-primary");
  const saved = async () => {
    await apply.click();
    await target.waitFor();
    await page.waitForFunction(() => !saveConfigDirty && !saveConfigInFlight);
  };
  await page.locator('.chain-card[data-chain-key="failed"] .hotkey').click();
  await row.locator(".key-change:focus").waitFor();
  assert.ok(await target.getByText("Failed <b>test</b>", { exact: true }).isVisible());
  assert.equal(await modal.locator("#keyCheck, #keyRefresh, #keyResult").count(), 0);
  assert.deepEqual(await row.locator(".key-change kbd").allTextContents(), shortcut.split("+"));
  await target.click();
  await select.selectOption("failed");
  assert.equal(await row.locator(".key-confirm.key-warning").count(), 0);
  await select.selectOption("optional");
  const warning = await row.locator(".key-confirm.key-warning").innerText();
  assert.ok(warning.includes("Failed <b>test</b>"));
  assert.ok(warning.includes("Optional"));
  await row.locator(".btn-outline-secondary").click();
  assert.deepEqual(await config(), original);
  await target.click();
  await select.selectOption("optional");
  await saved();
  assert.equal((await config()).shortcutTargets.execute_chain_2, "optional");
  await panel.locator('.chain-item[data-chain-key="optional"] .chain-kbd', { hasText: shortcut }).waitFor();
  await page.reload();
  await page.locator('.chain-card[data-chain-key="optional"] .hotkey', { hasText: shortcut }).waitFor();
  await page.locator("#shortcutsBtn").click();
  await target.click();
  assert.equal(await select.inputValue(), "optional");
  await select.selectOption("");
  await saved();
  assert.equal((await config()).shortcutTargets.execute_chain_2, null);
  await target.click();
  await select.selectOption(":auto");
  await saved();
  assert.deepEqual((await config()).shortcutTargets, {});
  assert.deepEqual((await config()).chains, original.chains);
  assert.equal(commands.find(c => c.name === "execute_chain_9").shortcut, "");
  const unbound = modal.locator('[data-command="execute_chain_9"]');
  await unbound.locator(".key-target").click();
  const hint = await page.evaluate(() => chrome.i18n.getMessage("keys_unbound"));
  assert.ok(hint && (await unbound.locator(".key-confirm").innerText()).includes(hint));
  await unbound.locator(".btn-outline-secondary").click();
  const opened = context.waitForEvent("page");
  await row.locator(".key-change").click();
  const chromeKeys = await opened;
  const url = "chrome://extensions/shortcuts";
  await chromeKeys.waitForURL(url);
  await page.bringToFront();
  const shortcutTabs = () => page.evaluate(async url =>
    (await chrome.tabs.query({ currentWindow: true })).filter(tab => tab.url === url).map(tab => tab.id), url);
  const [tabId] = await shortcutTabs();
  assert.ok(Number.isInteger(tabId));
  await modal.locator("#keyChrome").click();
  await page.waitForFunction(async id =>
    (await chrome.tabs.query({ currentWindow: true, active: true }))[0]?.id === id, tabId);
  assert.deepEqual(await shortcutTabs(), [tabId]);
  const destination = commands.find(c => c.name === "execute_chain_9");
  await chromeKeys.getByRole("button", { name: destination.description }).click();
  await chromeKeys.keyboard.press(shortcut.replace("Ctrl", "Control").replace("Command", "Meta"));
  await page.waitForFunction(async key =>
    (await chrome.commands.getAll()).some(cmd => cmd.name === "execute_chain_9" && cmd.shortcut === key), shortcut);
  await page.bringToFront();
  const notice = await modal.locator("#shortcutHelp.key-warning").innerText();
  assert.ok(notice.includes(shortcut) && notice.includes("Failed <b>test</b>") && notice.includes(destination.description));
  assert.equal(await row.locator(".key-change kbd").count(), 0);
  assert.deepEqual(await unbound.locator(".key-change kbd").allTextContents(), shortcut.split("+"));
  assert.deepEqual((await config()).shortcutTargets, {});
  await chromeKeys.close();
  console.log("Chrome bindings, cancel, assign, panel, reload, detach, automatic mapping and Chrome settings passed");
}

async function checkFeedback(context, page, panel) {
  const web = await context.newPage();
  await web.route("https://example.org/**", route => route.fulfill({ contentType: "text/html", body: "<p>Test</p>" }));
  await web.goto("https://example.org/");
  await page.evaluate(async () => {
    const scroll = { type: "scroll_to_top" };
    const click = { type: "click_element", selector: "#missing" };
    const chains = {
      partial: { name: "Partial", actions: [{ type: "run_chain", chainKey: "child" }, { ...scroll, delay: 15000 }] },
      failed: { name: "Failed <b>test</b>", actions: [scroll, click] },
      optional: { name: "Optional", actions: [{ ...click, continueOnError: true }, scroll] },
      child: { name: "Child", actions: [scroll] },
    };
    await chrome.storage.local.set({
      hotkeyChainConfig: { chains, chainOrder: Object.keys(chains), defaultChain: "partial" },
      hotkeyChainRunHistory: [],
    });
  });
  await page.bringToFront();
  await page.reload();
  const run = key => page.locator(`.execute-btn[data-chain-key="${key}"]`).click();
  const hasPageScript = () => page.evaluate(async () => {
    const [tab] = await chrome.tabs.query({ url: "https://example.org/*" });
    const [state] = await chrome.scripting.executeScript({
      target: { tabId: tab.id }, func: () => !!window.__hotkeyChainContentLoaded,
    });
    return state.result;
  });
  assert.equal(await hasPageScript(), false);
  const badge = text => page.waitForFunction(async expected =>
    await chrome.action.getBadgeText({}) === expected, text);
  const history = page.locator("#runHistoryList");
  await run("partial");
  await panel.locator(".live-run bdi", { hasText: "2 / 2" }).waitFor();
  await badge("2/2");
  assert.equal(await hasPageScript(), true);
  assert.match(await page.evaluate(() => chrome.action.getTitle({})), /2\/2/);
  assert.equal(await web.locator("#hotkey-chain-progress").count(), 0);
  await panel.reload();
  await panel.locator(".live-run bdi", { hasText: "2 / 2" }).waitFor();
  await page.locator(".live-run button").click();
  await badge("");
  await panel.locator(".live-run").waitFor({ state: "detached" });
  await run("optional");
  await page.locator(".toast.run-warning", { hasText: "#1" }).waitFor();
  await run("failed");
  await badge("!");
  await page.locator(".toast.text-bg-danger .toast-action-btn").click();
  await history.locator(".run-history-item:visible").nth(2).waitFor();
  assert.equal(await history.locator(".run-history-heading b").count(), 0);
  assert.ok(await history.getByText("Failed <b>test</b>", { exact: true }).isVisible());
  await page.locator('#historyFilters [data-filter="continued"]').click();
  assert.equal(await history.locator(".run-history-item:visible").count(), 1);
  await history.locator("summary:visible").click();
  await history.locator(".run-trace-row .is-continued").waitFor();
  await history.locator(".run-trace-row .is-success:visible").waitFor();
  await page.locator('#historyFilters [data-filter="error"]').click();
  assert.match(await history.locator(".run-history-err:visible").innerText(), /#2/);
  await page.locator('#historyFilters [data-filter="continued"]').click();
  await history.locator("details[open]:visible").waitFor();
  await page.locator('#historyFilters [data-filter="error"]').click();
  await history.locator(".history-rerun-btn:visible").click();
  const deadline = Date.now() + 6000;
  let records;
  do {
    records = await page.evaluate(async () => (await chrome.storage.local.get("hotkeyChainRunHistory")).hotkeyChainRunHistory);
    if (records.length === 4) break;
    await page.waitForTimeout(50);
  } while (Date.now() < deadline);
  assert.deepEqual(records.map(entry => entry.status), ["error", "error", "success", "cancelled"]);
  assert.equal(records[0].failedStep, 2);
  assert.equal(records[3].stepsDone, 1);
  await page.reload();
  await page.waitForSelector('.chain-card[data-chain-key="failed"]');
  await page.locator("#runHistoryBtn").click();
  await history.locator(".run-history-item:visible").nth(3).waitFor();
  const stopped = history.locator('[data-status="cancelled"]');
  await stopped.locator("summary").click();
  await stopped.locator(".run-trace-row .is-cancelled").waitFor();
  await page.evaluate(() => chrome.runtime.sendMessage({ action: "executeTemplate", templateKey: "autoRefreshWatch" }));
  const preview = history.locator('[data-template-key="autoRefreshWatch"]');
  await preview.waitFor();
  await stopped.locator("details[open] summary:focus").waitFor();
  await preview.click();
  await page.waitForFunction(async () => {
    const { hotkeyChainRunHistory } = await chrome.storage.local.get("hotkeyChainRunHistory");
    return hotkeyChainRunHistory.filter(item => item.templateKey === "autoRefreshWatch").length === 2;
  });
  await page.locator("#runHistoryBtn").click();
  await page.locator('#historyFilters [data-filter="cancelled"]').click();
  const original = await panel.evaluate(async () => {
    const { hotkeyChainConfig } = await chrome.storage.local.get("hotkeyChainConfig");
    const updated = structuredClone(hotkeyChainConfig);
    delete updated.chains.partial;
    updated.chainOrder = updated.chainOrder.filter(key => key !== "partial");
    await chrome.storage.local.set({ hotkeyChainConfig: updated });
    return hotkeyChainConfig;
  });
  await stopped.locator(".history-rerun-btn").waitFor({ state: "hidden" });
  await panel.evaluate(hotkeyChainConfig => chrome.storage.local.set({ hotkeyChainConfig }), original);
  await stopped.locator(".history-rerun-btn").waitFor();
  const clear = page.locator("#clearRunHistoryBtn");
  let prompt;
  page.once("dialog", dialog => { prompt = dialog.message(); return dialog.dismiss(); });
  await clear.click();
  assert.equal(prompt, await page.evaluate(() => t("history_confirmClear")));
  assert.equal(await history.locator("article").count(), 6);
  assert.equal(await history.locator("article:visible").count(), 1);
  page.once("dialog", dialog => dialog.accept());
  await clear.click();
  await page.locator("#runHistoryEmpty").waitFor();
  await page.locator("#runHistoryModal .btn-close:focus").waitFor();
  assert.deepEqual(await page.evaluate(async () => (await chrome.storage.local.get("hotkeyChainRunHistory")).hotkeyChainRunHistory), []);
  console.log("Live progress, stop, failure, continued steps, history filters, rerun and clear passed");
}

async function checkAutomation(page) {
  const trigger = page.locator("#triggersDisclosure");
  assert.equal(await page.evaluate(() => {
    const select = document.createElement("select");
    select.add(new Option("None", ""));
    fillChainSelect(select, "key_0", "deleted");
    if (!select.selectedOptions[0].disabled || select.value !== "deleted") return false;
    fillChainSelect(select, "key_0", "key_0");
    if (!select.selectedOptions[0].disabled || select.value !== "key_0") return false;
    fillChainSelect(select, "key_0", "key_1");
    return select.value === "key_1" && !select.selectedOptions[0].disabled;
  }), true);
  const workflow = page.locator("#workflowDisclosure");
  const success = workflow.locator("#chainNextStepSelect");
  const fallback = workflow.locator("#chainFallbackStepSelect");
  const passOutput = workflow.locator("#chainPassOutputCheck");
  const interval = trigger.locator("#chainScheduleInput");
  const once = trigger.locator("#chainCountdownInput");
  const patterns = trigger.locator("#chainAutoRunInput");
  const sample = trigger.locator("#triggerTestUrl");
  const result = trigger.locator("#triggerTestResult");
  const preview = workflow.locator("#workflowMiniPipeline");
  const saved = () => page.waitForFunction(() => !saveConfigDirty && !saveConfigInFlight);
  await trigger.locator("summary").click();
  for (const [input, preset] of [[interval, "15"], [once, "30"]]) {
    const values = await input.evaluate(el => Array.from(el.list.options, option => option.value));
    assert.ok(values.includes("0") && values.includes(preset));
  }
  await interval.fill("17");
  await once.fill("125");
  assert.ok(await sample.isHidden());
  await patterns.fill("https://example.org/docs/*, example.net");
  await sample.fill("https://example.org/private");
  assert.equal(await result.innerText(), await page.evaluate(() => chrome.i18n.getMessage("trigger_noMatch")));
  await sample.fill("https://example.org/docs/test");
  assert.equal(await result.innerText(), await page.evaluate(() => chrome.i18n.getMessage("trigger_match")));
  await sample.fill("");
  assert.equal(await result.textContent(), "");
  await sample.fill("https://example.org/docs/test");

  await workflow.locator("summary").click();
  assert.ok(await preview.isHidden());
  assert.ok(await passOutput.isDisabled());
  assert.ok(await passOutput.isHidden());
  await fallback.selectOption("key_3");
  assert.ok(await passOutput.isHidden());
  assert.ok(await preview.isVisible());
  assert.equal(await preview.locator("[data-goto-chain]").count(), 1);
  await success.selectOption("key_0");
  await passOutput.uncheck();
  const targets = preview.locator("[data-goto-chain]");
  assert.deepEqual(await targets.evaluateAll(nodes => nodes.map(n => n.dataset.gotoChain)), ["key_0", "key_1", "key_3"]);
  await saved();
  const [key, chain] = await page.evaluate(async () => {
    const config = (await chrome.storage.local.get("hotkeyChainConfig")).hotkeyChainConfig;
    return Object.entries(config.chains).find(([, c]) => c.name === "Picker test");
  });
  assert.equal(chain.scheduleMinutes, 17);
  assert.equal(chain.countdownSeconds, 125);
  assert.equal(chain.autoRunPatterns, "https://example.org/docs/*, example.net");
  assert.deepEqual(await page.evaluate(rules => [
    urlMatchesAny("https://example.org/private", rules),
    urlMatchesAny("https://example.org/docs/test", rules),
  ], chain.autoRunPatterns), [false, true]);
  assert.equal(chain.passOutput, false);
  await page.waitForFunction(async id =>
    (await chrome.alarms.get("chain:" + id))?.periodInMinutes === 17 &&
    !!(await chrome.alarms.get("countdown:" + id)), key);
  const countdown = await page.evaluate(id => chrome.alarms.get("countdown:" + id), key);
  assert.equal(countdown.periodInMinutes, undefined);
  await page.reload();
  await page.waitForSelector(".chain-card");
  await page.locator("#chainSearchInput").fill("Picker test");
  await page.waitForFunction(() => document.querySelectorAll(".chain-card").length === 1);
  await page.locator(".edit-chain-btn").click();
  assert.ok(await interval.isVisible());
  assert.equal(await patterns.inputValue(), chain.autoRunPatterns);
  assert.equal(await sample.inputValue(), "");
  assert.equal(await success.inputValue(), "key_0");
  assert.equal(await fallback.inputValue(), "key_3");
  assert.equal(await passOutput.isChecked(), false);
  await interval.fill("0");
  assert.equal(await interval.inputValue(), "0");
  assert.equal(await once.inputValue(), "125");
  await saved();
  await page.waitForFunction(async id => !(await chrome.alarms.get("chain:" + id)), key);
  const remaining = await page.evaluate(id => chrome.alarms.get("countdown:" + id), key);
  assert.equal(remaining.scheduledTime, countdown.scheduledTime);
  await targets.first().click();
  await success.selectOption({ label: "Picker test" });
  await preview.locator(".workflow-warning").waitFor();
  await success.selectOption("");
  assert.equal(await preview.locator(".workflow-warning").count(), 0);
  await saved();
  console.log("Native timer suggestions, Chrome alarms, URL matching, workflow order, cycle warning and reload passed");
}

async function checkActionPicker(page) {
  await page.locator("#addChainBtn").click();
  await page.locator("#chainNameInput").fill("Picker test");
  const search = page.locator("#actionPickerSearchInput");
  const category = page.locator("#actionPickerCategorySelect");
  const results = page.locator(".action-picker-item");
  const steps = page.locator("#chainEditConfig .action-config");
  await page.locator("#addActionBtn").click();
  await page.locator("dialog#actionPickerModal[open] #actionPickerSearchInput:focus").waitFor();
  await category.selectOption("execute_command");
  assert.equal(await results.count(), 1);
  assert.equal(await results.getAttribute("data-action-type"), "execute_command");
  await search.fill("missing-action-xyz");
  await page.locator("#actionPickerResetBtn").click();
  assert.equal(await search.inputValue(), "");
  assert.equal(await category.inputValue(), "all");
  await search.fill("open url");
  await search.press("ArrowDown");
  await page.keyboard.press("Enter");
  const url = steps.locator(".open-url-input");
  await url.waitFor();
  assert.ok(await url.evaluate(el => el === document.activeElement));
  await url.fill("https://example.org/?q=");
  await steps.locator('[data-var="{selection}"]').click();
  await steps.locator(".open-url-target").selectOption("current");

  await page.locator("#addActionBtn").click();
  await search.fill("wait_for_navigation");
  assert.equal(await results.count(), 1);
  await search.press("Enter");
  const last = steps.last();
  const timeout = last.locator(".wait-nav-timeout-input");
  await timeout.fill("90000");
  await timeout.press("Tab");
  assert.equal(await timeout.inputValue(), "60000");
  await timeout.fill("7500");
  await last.locator(".action-delay-input").fill("1700");
  const keepGoing = last.locator(".continue-on-error-btn");
  await keepGoing.click();
  await last.locator(".edit-tile-btn").click();
  await search.press("Escape");
  await page.locator("#actionPickerModal").waitFor({ state: "hidden" });
  assert.ok(await last.locator(".edit-tile-btn").evaluate(el => el === document.activeElement));
  const reopen = async () => {
    await page.locator("#backBtn").click();
    await page.waitForFunction(() => !saveConfigDirty && !saveConfigInFlight);
    await page.reload();
    await page.waitForSelector(".chain-card");
    await page.locator("#chainSearchInput").fill("Picker test");
    await page.waitForFunction(() => document.querySelectorAll(".chain-card").length === 1);
    await page.locator(".edit-chain-btn").click();
  };
  await reopen();
  assert.equal(await steps.count(), 2);
  assert.equal(await url.inputValue(), "https://example.org/?q={selection}");
  assert.equal(await steps.locator(".open-url-target").inputValue(), "current");
  assert.equal(await last.locator(".wait-nav-timeout-input").inputValue(), "7500");
  assert.equal(await last.locator(".action-delay-input").inputValue(), "1700");
  await last.locator(".edit-tile-btn").click();
  await search.fill("fill_input");
  await results.click();
  await last.locator(".dom-selector-input").waitFor();
  assert.equal(await steps.count(), 2);
  assert.equal(await last.locator(".action-delay-input").inputValue(), "1700");
  const value = last.locator("textarea");
  await value.fill("");
  await last.locator('[data-var="{title}"]').click();
  await value.press("End");
  await last.locator('[data-var="{url}"]').click();
  assert.equal(await value.inputValue(), "{title}{url}");
  await reopen();
  assert.equal(await value.inputValue(), "{title}{url}");
  assert.equal(await keepGoing.getAttribute("aria-pressed"), "true");
  assert.equal(await last.locator(".action-delay-input").inputValue(), "1700");
  const saved = await page.evaluate(async () => {
    const { hotkeyChainConfig } = await chrome.storage.local.get("hotkeyChainConfig");
    return Object.values(hotkeyChainConfig.chains).find(chain => chain.name === "Picker test").actions[1];
  });
  assert.equal(saved.type, "fill_input");
  assert.ok(!Object.hasOwn(saved, "timeoutMs"));
  console.log("Picker search, add, cancel, persistence and replacement passed");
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
