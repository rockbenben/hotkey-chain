const assert = require("node:assert/strict");
const { chromium } = require(process.env.PLAYWRIGHT_CORE || "playwright-core");
const ext = require("node:path").resolve(process.env.EXTENSION_PATH || "extension");

async function check(context, base) {
  const page = await context.newPage();
  await page.goto(new URL("options.html", base).href);
  await page.locator("#dismissGuide").click();
  const order = ["a", "b", "c", "d", "e", "f"];
  await page.evaluate(async chainOrder => {
    const chains = Object.fromEntries(chainOrder.map((key, i) => [key, {
      name: key.toUpperCase(), groupName: i % 2 ? "Office" : "Read", actions: [{ type: "copy_url" }, { type: "scroll_to_top" }],
    }]));
    await chrome.storage.local.set({ hotkeyChainConfig: { chains, chainOrder, defaultChain: "a" } });
  }, order);
  await page.reload();
  const stored = () => page.evaluate(async () => (await chrome.storage.local.get("hotkeyChainConfig")).hotkeyChainConfig);
  const card = key => page.locator(`#chains-container .chain-card[data-chain-key="${key}"]`);
  const handle = key => card(key).locator(".drag-handle");
  const group = page.locator("#groupFilter");
  const dock = page.locator("#moveDock");
  const moved = page.locator(".toast.show .toast-action-btn");
  const undo = async () => {
    await moved.click();
    await moved.waitFor({ state: "hidden" });
    await page.reload();
    await card("a").waitFor();
    assert.deepEqual(await stored(), initial);
  };
  const drag = async (key, target, cancel = false, opensDialog = false) => {
    const source = await handle(key).boundingBox();
    await page.mouse.move(source.x + 9, source.y + 9);
    await page.mouse.down();
    await page.mouse.move(source.x + 33, source.y + 12, { steps: 6 });
    await dock.waitFor();
    const box = await target.boundingBox();
    await page.mouse.move(box.x + box.width * .78, box.y + box.height / 2, { steps: 16 });
    await page.mouse.move(box.x + box.width * .8, box.y + box.height / 2);
    if (cancel) await page.keyboard.press("Escape");
    else if (await target.evaluate(el => el.classList.contains("chain-card"))) {
      await page.waitForFunction(() => !!document.querySelector(".chain-card + .sortable-ghost"));
      await page.locator(".sortable-ghost").evaluate(el => Promise.all(el.getAnimations().map(a => a.finished)));
      await page.mouse.move(box.x + box.width * .85, box.y + box.height / 2, { steps: 4 });
      await page.waitForFunction(() => !!document.querySelector("#chains-container > .sortable-ghost:last-child"));
    } else await dock.locator(".current").waitFor();
    await page.mouse.up();
    await dock.waitFor({ state: "hidden" });
    if (!cancel && !opensDialog) await moved.waitFor();
  };
  await card("a").waitFor();
  const initial = await stored();
  await group.selectOption(":Read");
  await drag("a", card("e"));
  assert.deepEqual((await stored()).chainOrder, ["c", "b", "e", "d", "a", "f"]);
  await undo();

  await group.selectOption(":Read");
  await handle("a").press("Enter");
  await page.locator("#movePosition").selectOption("after");
  assert.deepEqual(await page.locator("#moveAnchor option").allTextContents(), ["C", "E"]);
  await page.locator("#moveAnchor").selectOption("e");
  await page.locator("#moveApply").press("Enter");
  await moved.waitFor();
  assert.deepEqual((await stored()).chainOrder, ["c", "b", "e", "d", "a", "f"]);
  await undo();

  await page.locator("#batchStart").click();
  await card("a").locator(".batch-check").check();
  await card("b").locator(".batch-check").check();
  await group.selectOption(":Read");
  await page.locator("#batchMove").click();
  assert.equal(await page.locator("#moveSummary").innerText(), await page.locator("#batchCount").innerText());
  await page.locator("#movePosition").selectOption("bottom");
  await page.locator("#moveApply").click();
  await moved.waitFor();
  assert.deepEqual((await stored()).chainOrder, ["c", "e", "a", "d", "b", "f"]);
  await undo();

  const office = dock.locator('[data-group-name="Office"]');
  await drag("a", office, true);
  assert.deepEqual(await stored(), initial);
  await page.locator("#batchStart").click();
  await card("a").locator(".batch-check").check();
  await card("c").locator(".batch-check").check();
  await drag("a", dock.locator('[data-position="bottom"]'));
  assert.deepEqual((await stored()).chainOrder, ["b", "d", "e", "f", "a", "c"]);
  await undo();
  await page.locator("#batchStart").click();
  await card("a").locator(".batch-check").check();
  await card("c").locator(".batch-check").check();
  await drag("a", office);
  const changed = await stored();
  assert.deepEqual(changed.chainOrder, order);
  assert.deepEqual(order.filter(k => changed.chains[k].groupName === "Read"), ["e"]);
  await undo();

  await page.locator("#batchStart").click();
  await card("c").locator(".batch-check").check();
  await card("e").locator(".batch-check").check();
  await page.locator("#batchMove").click();
  await page.locator("#moveGroup").selectOption(":Office");
  await page.locator("#movePosition").selectOption("before");
  await page.locator("#moveAnchor").selectOption("b");
  await page.locator("#moveApply").click();
  await moved.waitFor();
  assert.deepEqual((await stored()).chainOrder, ["a", "c", "e", "b", "d", "f"]);
  await undo();

  await drag("a", dock.locator('[data-position="new"]'), false, true);
  await page.locator("#moveNewGroup").fill("Reading list");
  await page.locator("#moveApply").click();
  await moved.waitFor();
  assert.equal((await stored()).chains.a.groupName, "Reading list");
  await undo();

  await page.emulateMedia({ colorScheme: "dark" });
  await page.setViewportSize({ width: 320, height: 580 });
  await handle("d").press("Enter");
  await page.locator("#moveDialog").waitFor();
  assert.ok(await page.locator("#moveDialog").evaluate(el => el.scrollWidth <= el.clientWidth));
  await page.locator("#movePosition").selectOption("top");
  await page.locator("#moveApply").press("Enter");
  await moved.waitFor();
  await page.reload();
  assert.deepEqual((await stored()).chainOrder, ["d", "a", "b", "c", "e", "f"]);
  await page.setViewportSize({ width: 1280, height: 800 });
  await card("a").locator(".edit-chain-btn").click();
  const steps = page.locator("#chainEditConfig .action-config");
  for (const expected of ["scroll_to_top", "copy_url"]) {
    const grip = steps.first().locator(".drag-handle");
    await grip.scrollIntoViewIfNeeded();
    const from = await grip.boundingBox();
    const to = await steps.last().boundingBox();
    await page.mouse.move(from.x + 4, from.y + 5);
    await page.mouse.down();
    await page.mouse.move(to.x + 44, to.y + to.height * .88, { steps: 18 });
    await page.waitForSelector("#chainEditConfig .sortable-ghost:last-child");
    await page.mouse.up();
    await page.waitForFunction(type => currentConfig.chains.a.actions[0].type === type && !saveConfigInFlight && !saveConfigDirty, expected);
    assert.equal((await stored()).chains.a.actions[0].type, expected);
  }
  console.log("Filtered drag, cancellation, group drop, bulk positioning, keyboard, undo and editor sorting passed");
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
