const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { chromium } = require(process.env.PLAYWRIGHT_CORE || "playwright-core");
const ext = path.resolve(process.env.EXTENSION_PATH || "extension");
const packs = path.join(ext, "_locales");

async function main() {
  const context = await chromium.launchPersistentContext("", {
    channel: "chromium", headless: true, locale: "en-US",
    args: ["--disable-extensions-except=" + ext, "--load-extension=" + ext],
  });
  const errors = [];
  context.on("page", page => page.on("pageerror", e => errors.push(e.message)));
  context.setDefaultTimeout(8000);
  try {
    const worker = context.serviceWorkers()[0] || await context.waitForEvent("serviceworker");
    const url = new URL("options.html", worker.url()).href;
    async function options() {
      const page = await context.newPage();
      await page.goto(url);
      await page.waitForSelector(".chain-card");
      return page;
    }
    const help = await options();
    await help.setViewportSize({ width: 390, height: 680 });
    await help.locator("#actionHelpBtn").click();
    const editor = await options();
    await editor.locator(".edit-chain-btn").first().click();
    await editor.locator("#addActionBtn").click();
    await editor.locator("#actionPickerSearchInput").waitFor();
    const settings = await options();
    await settings.locator("#preferencesDropdownBtn").click();
    const select = settings.locator("#localeSelect");
    async function checkMessages(pack) {
      const [actual, native] = await help.evaluate(() => {
        const args = ["$2", "bad"];
        return [t("actions_more", "", args), chrome.i18n.getMessage("actions_more", args)];
      });
      const expected = pack ? pack.actions_more.message.replace("$1", () => "$2") : native;
      assert.ok(expected.includes("$2"));
      assert.equal(actual, expected);
      const keys = ["content_textCopied", "confirm_defaultText", "menu_executeDefault", "picker_bannerHint"];
      const messages = pack && Object.fromEntries(keys.map(key => [key, pack[key].message]));
      const response = await help.waitForFunction(async expected => {
        const result = await chrome.runtime.sendMessage({ action: "getLocaleMessages" });
        const ready = expected ? Object.entries(expected).every(([key, value]) => result?.override?.[key] === value)
          : result?.override === null;
        return ready && result;
      }, messages, { polling: 100 });
      const { override } = await response.jsonValue();
      await response.dispose();
      if (!pack) return assert.equal(override, null);
      assert.ok(!Object.hasOwn(override, "helpPurpose_open_url"));
      assert.ok(!Object.hasOwn(override, "appTitle"));
    }
    const web = await context.newPage();
    await web.route("https://example.org/**", route => route.fulfill({ contentType: "text/html", body: "<main>Test</main>" }));
    await web.goto("https://example.org/");
    const tabId = await worker.evaluate(async () => (await chrome.tabs.query({ url: "https://example.org/*" }))[0].id);
    async function checkPageNotification() {
      const expected = await settings.evaluate(() => t("content_noMedia"));
      await worker.evaluate(id => sendToContent(id, { action: "media_play_pause" }), tabId);
      await web.getByRole("alert").filter({ hasText: expected }).waitFor();
    }
    const locales = fs.readdirSync(packs).filter(name => fs.statSync(path.join(packs, name)).isDirectory());
    for (const lang of locales) {
      const pack = JSON.parse(fs.readFileSync(path.join(packs, lang, "messages.json"), "utf8"));
      await select.selectOption(lang);
      const language = lang.replace("_", "-");
      for (const page of [settings, editor, help]) {
        await page.locator(`html[lang="${language}"]`).waitFor();
      }
      await checkMessages(pack);
      if (lang === "ar" || lang === "fr") await checkPageNotification();
      assert.equal(await help.locator("html").getAttribute("dir"), lang === "ar" ? "rtl" : "ltr");
      assert.equal(await help.locator("#helpActionTitle").textContent(), pack.actionName_open_url.message);
      assert.equal(await help.locator(".help-example p").textContent(), pack.helpExample_open_url.message);
      assert.equal(await help.locator(".help-example bdi").textContent(), "https://example.org/search?q={selection}");
      assert.ok(await help.locator("#helpDetail").evaluate(el => el.scrollWidth <= el.clientWidth), lang);
      const rows = await editor.locator(".action-picker-item").evaluateAll(nodes => nodes.map(node => [
        node.dataset.actionType, node.querySelector(".picker-purpose").textContent,
      ]));
      const expectedTypes = await editor.evaluate(() => Object.values(ACTION_TYPES));
      assert.deepEqual(rows.map(([type]) => type).sort(), expectedTypes.sort());
      for (const [type, purpose] of rows) assert.equal(purpose, pack["helpPurpose_" + type].message, lang + " " + type);
      const examples = await help.evaluate(() => Object.fromEntries(findActions("", "all").matches.map(({ type, example }) =>
        [type, example])));
      for (const [type] of rows) assert.equal(examples[type], pack["helpExample_" + type].message, lang + " " + type);
      await help.locator("#helpSearch").fill("");
      for (const type of ["extract_file_links", "batch_download"]) {
        await help.locator(`#helpResults button[data-type="${type}"]`).click();
        assert.equal(await help.locator("#helpActionTitle").textContent(), pack["actionName_" + type].message);
        assert.equal(await help.locator(".help-example p").textContent(), pack["helpExample_" + type].message);
        assert.equal(await help.locator(".file-example-flow > span").count(), 2);
        assert.ok(await help.locator("#helpDetail").evaluate(el => el.scrollWidth <= el.clientWidth), lang);
      }
      await help.locator('#helpResults button[data-type="open_url"]').click();
      if (lang === "fr") {
        const query = help.locator("#helpSearch");
        await query.fill("selection sans quitter");
        await help.locator('#helpResults button[data-type="open_url"]').click();
        await query.fill("open_url");
      }
      console.log(lang, rows.length, "localized action pairs");
    }
    await help.reload();
    await help.locator("#actionHelpBtn").click();
    assert.equal(await help.locator("html").getAttribute("lang"), locales.at(-1).replace("_", "-"));
    await select.selectOption("auto");
    const [nativeLang, nativeExample] = await help.evaluate(() => [
      chrome.i18n.getMessage("@@ui_locale").replaceAll("_", "-"),
      chrome.i18n.getMessage("helpExample_open_url"),
    ]);
    await help.locator(`html[lang="${nativeLang}"]`).waitFor();
    await checkMessages();
    await checkPageNotification();
    assert.equal(await help.locator(".help-example p").textContent(), nativeExample);
    const retry = await context.newPage();
    await retry.addInitScript(() => {
      const original = window.fetch;
      window.fetch = (input, ...args) => {
        if (String(input).endsWith("_locales/fr/messages.json")) {
          window.fetch = original;
          document.documentElement.dataset.blocked = "fr";
          return Promise.resolve(new Response("", { status: 503 }));
        }
        return original(input, ...args);
      };
    });
    await retry.goto(url);
    await retry.locator("#actionHelpBtn").click();
    await select.selectOption("fr");
    await retry.locator('html[data-blocked="fr"]').waitFor();
    assert.equal(await retry.locator(".help-example p").textContent(), nativeExample);
    await select.selectOption("auto");
    await retry.waitForFunction(() => document.querySelector("#localeSelect").value === "auto");
    await select.selectOption("fr");
    await retry.locator('html[lang="fr"]').waitFor();
    const french = JSON.parse(fs.readFileSync(path.join(packs, "fr/messages.json")));
    assert.equal(await retry.locator(".help-example p").textContent(), french.helpExample_open_url.message);
    assert.deepEqual(errors, []);
    console.log("Reload, automatic locale, failed pack fallback and retry passed");
  } finally {
    await context.close();
  }
}
main();
