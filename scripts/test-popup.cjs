const assert = require("node:assert/strict");
const { setTimeout: delay } = require("node:timers/promises");
const { chromium } = require(process.env.PLAYWRIGHT_CORE || "playwright-core");
const ext = require("node:path").resolve(process.env.EXTENSION_PATH || "extension");

async function until(read, expected) {
  const end = Date.now() + 5000;
  let value;
  do {
    value = await read();
    if (value === expected) return;
    await delay(40);
  } while (Date.now() < end);
  assert.equal(value, expected);
}

async function attachPopup(cdp, worker) {
  const url = new URL("sidepanel.html?mode=popup", worker.url()).href;
  await worker.evaluate(() => chrome.action.openPopup());
  let target;
  await until(async () => {
    const { targetInfos } = await cdp.send("Target.getTargets");
    target = targetInfos.find(t => t.url === url);
    return !!target;
  }, true);
  const { sessionId } = await cdp.send("Target.attachToTarget", { targetId: target.targetId });
  let sequence = 0;
  function send(method, params) {
    const id = ++sequence;
    return new Promise((resolve, reject) => {
      const event = "Target.receivedMessageFromTarget";
      const timer = setTimeout(() => finish(new Error(method + " timed out")), 4000);
      function finish(error, result) {
        clearTimeout(timer);
        cdp.off(event, receive);
        if (error) reject(error);
        else resolve(result);
      }
      function receive(e) {
        if (e.sessionId !== sessionId) return;
        const message = JSON.parse(e.message);
        if (message.id === id) finish(message.error, message.result);
      }
      cdp.on(event, receive);
      cdp.send("Target.sendMessageToTarget", {
        sessionId, message: JSON.stringify({ id, method, params }),
      }).catch(finish);
    });
  }
  async function read(expression) {
    const reply = await send("Runtime.evaluate", { expression, returnByValue: true });
    if (reply.exceptionDetails) throw new Error(reply.exceptionDetails.exception.description);
    return reply.result.value;
  }
  async function click(selector) {
    const point = await read(`(() => {
      const node = document.querySelector(${JSON.stringify(selector)});
      node.scrollIntoView({block:"nearest"});
      const box = node.getBoundingClientRect();
      const x = box.x + box.width / 2, y = box.y + box.height / 2;
      if (!node.contains(document.elementFromPoint(x, y))) throw Error("Button obscured");
      return { x, y, button: "left", clickCount: 1 };
    })()`);
    for (const type of ["mousePressed", "mouseReleased"]) {
      await send("Input.dispatchMouseEvent", { type, ...point });
    }
  }
  return { send, click, read };
}

async function main() {
  const context = await chromium.launchPersistentContext("", {
    channel: "chromium", headless: true, locale: "zh-CN",
    args: ["--disable-extensions-except=" + ext, "--load-extension=" + ext],
  });
  try {
    const worker = context.serviceWorkers()[0] || await context.waitForEvent("serviceworker");
    await until(() => worker.evaluate(async () => !!(await chrome.storage.local.get("hotkeyChainConfig")).hotkeyChainConfig), true);
    const page = await context.newPage();
    await page.route("https://example.org/**", route => route.fulfill({
      contentType: "text/html", body: `<button id="run" onclick="this.textContent='Done'">Run</button>`,
    }));
    await page.goto("https://example.org/");
    const cdp = await context.newCDPSession(page);
    await worker.evaluate(async () => {
      await chrome.storage.local.set({
        hotkeyChainConfig: {
          chains: {
            a: { name: "阅读模式".repeat(20), actions: [{ type: "scroll_to_top" }] },
            b: { name: "Quick action", actions: [{ type: "click_element", selector: "#run" }] },
          },
          chainOrder: ["a", "b"], defaultChain: "a", actionClickBehavior: "popup",
        },
        hotkeyChainRunHistory: ["b", "b", "removed", "a"].map(chainKey => ({ chainKey, ts: Date.now() })),
      });
    });
    const { send, click, read } = await attachPopup(cdp, worker);
    const rows = () => read(`[...document.querySelectorAll("#chainsList .chain-item")].filter(r => r.offsetHeight).map(r => r.dataset.chainKey).join()`);
    await until(rows, "a,b");
    await until(() => read("document.querySelector('footer').getBoundingClientRect().bottom <= innerHeight && document.body.scrollWidth <= innerWidth"), true);
    await send("Input.insertText", { text: "Ctrl + Shift + H" });
    await until(rows, "a");
    await send("Input.dispatchKeyEvent", { type: "rawKeyDown", key: "Escape", code: "Escape", windowsVirtualKeyCode: 27 });
    await click("#tabPinned");
    await until(rows, "");
    await click("#tabMyChains");
    await click('[data-chain-key="b"] .btn-pin-chain');
    await until(() => read(`document.querySelector('[data-chain-key="b"] .btn-pin-chain')?.ariaPressed`), "true");
    assert.ok(await worker.evaluate(async () => (await chrome.storage.local.get("hotkeyChainConfig")).hotkeyChainConfig.chains.b.pinToMenu));
    await click("#tabMyChains");
    await until(() => read("document.activeElement?.id"), "searchInput");
    await click("#tabPinned");
    await until(rows, "b");
    await click("#tabTemplates");
    await until(() => read("document.querySelectorAll('[data-template-key]').length > 0"), true);
    await click("#tabRecent");
    await until(rows, "b,a");
    await send("Input.insertText", { text: "Quick" });
    await until(rows, "b");
    await send("Input.dispatchKeyEvent", { type: "rawKeyDown", key: "Escape", code: "Escape", windowsVirtualKeyCode: 27 });
    await until(rows, "b,a");
    await send("Input.dispatchKeyEvent", { type: "rawKeyDown", key: "1", code: "Digit1", windowsVirtualKeyCode: 49 });
    await page.getByText("Done").waitFor({ timeout: 5000 });
    await until(() => worker.evaluate(async () => (await chrome.runtime.getContexts({ contextTypes: ["POPUP"] })).length), 0);
    await until(() => worker.evaluate(() => chrome.action.getBadgeText({})), "");
    await worker.evaluate(() => {
      void executeChain("a", { chain: { name: "Stop test", actions: [{ type: "scroll_to_top", delay: 20000 }] } });
    });
    await until(() => worker.evaluate(() => chrome.action.getBadgeText({})), "1/1");
    const reopened = await attachPopup(cdp, worker);
    await until(() => reopened.read("document.activeElement?.id"), "searchInput");
    await until(() => reopened.read("document.querySelector('footer .live-run strong')?.textContent"), "Stop test");
    await reopened.click(".live-run button");
    await until(() => worker.evaluate(async () =>
      (await chrome.storage.local.get("hotkeyChainRunHistory")).hotkeyChainRunHistory[0].status), "cancelled");
    await until(() => reopened.read("document.querySelector('.live-run') === null"), true);
    await until(() => reopened.read("document.activeElement?.id"), "searchInput");
    await reopened.click("#tabPinned");
    await until(() => reopened.read("document.querySelector('#chainsList .chain-item')?.dataset.chainKey"), "b");
    const optionsUrl = new URL("options.html", worker.url()).href;
    let settings;
    await until(async () => {
      settings = context.pages().find(p => p.url() === optionsUrl);
      return !!settings;
    }, true);
    await reopened.click("#openOptionsBtn");
    await settings.waitForFunction(async () => (await chrome.tabs.getCurrent()).active);
    await settings.locator("#preferencesDropdownBtn").click({ timeout: 5000 });
    await settings.locator("#preferencesDialog[open]").waitFor({ timeout: 5000 });
    assert.equal(await settings.locator("#defaultChainSelect").inputValue(), "a");
    await settings.keyboard.press("Escape");
    await settings.locator("#chainSearchInput").fill("absent-example-xyz");
    await settings.locator("#resetMainSearchBtn").waitFor({ timeout: 5000 });
    await page.bringToFront();
    const guidePopup = await attachPopup(cdp, worker);
    await until(() => guidePopup.read("!!document.querySelector('#startGuide')?.offsetHeight"), true);
    await guidePopup.click("#startGuide");
    await settings.locator("#createExample:focus").waitFor({ timeout: 5000 });
    assert.equal(await settings.locator("#chainSearchInput").inputValue(), "");
    // The editor is active and a real web page is still open behind it.
    await settings.bringToFront();
    const blocked = await attachPopup(cdp, worker);
    await until(() => blocked.read("document.activeElement?.id"), "searchInput");
    await blocked.click('#chainsList [data-chain-key="b"] .btn-run');
    await until(() => blocked.read("document.querySelector('#statusToast').textContent.includes(t('toast_noWebTarget'))"), true);
    await page.bringToFront();
    const createPopup = await attachPopup(cdp, worker);
    await until(() => createPopup.read("document.activeElement?.id"), "searchInput");
    await createPopup.click("#newChainBtn");
    await settings.locator("#edit-view").waitFor({ state: "visible", timeout: 5000 });
    await settings.locator("#chainNameInput:focus").waitFor({ timeout: 5000 });
    console.log("Popup order, pin persistence, templates, recent search, keyboard execution, stop, preferences, new chain and guide reuse passed");
  } finally {
    await context.close();
  }
}
main();
