const assert = require("node:assert/strict");
const { chromium } = require(process.env.PLAYWRIGHT_CORE || "playwright-core");
const ext = require("node:path").resolve(process.env.EXTENSION_PATH || "extension");

async function check(context, base) {
  const page = await context.newPage();
  const web = await context.newPage();
  await web.route("https://example.org/**", route => route.fulfill({
    contentType: "text/html", body: '<main style="height:4000px">Test</main>',
  }));
  await web.goto("https://example.org/");
  await web.evaluate(() => scrollTo(0, 900));
  await page.bringToFront();
  await page.goto(new URL("options.html", base).href);
  await page.evaluate(async () => {
    const chainOrder = Array.from({ length: 80 }, (_, i) => `chain_${i}`);
    const chains = Object.fromEntries(chainOrder.map((key, i) => [key, {
      name: `Sample ${i}`, actions: i === 1 ? [] : [{ type: "scroll_to_top" }, { type: "scroll_to_top" }],
    }]));
    await chrome.storage.local.set({ hotkeyChainConfig: { chains, chainOrder, defaultChain: chainOrder[0] } });
  });
  await page.reload();
  await page.locator(".chain-card").first().waitFor();
  const press = key => page.keyboard.press(key);
  const focused = selector => page.locator(`${selector}:focus`).waitFor();
  const tabTo = async selector => {
    for (let i = 0; i < 25; i++) {
      if (await page.locator(`${selector}:focus`).count()) return;
      await press("Tab");
    }
    assert.fail("Tab did not reach " + selector);
  };
  await press("/");
  await focused("#chainSearchInput");
  await page.locator("#chainKeyboardHint").waitFor();
  await press("ArrowDown");
  await focused('.execute-btn[data-chain-key="chain_0"]');
  await press("ArrowDown");
  await focused('.edit-chain-btn[data-chain-key="chain_1"]');
  await press("End");
  await focused('.edit-chain-btn[data-chain-key="chain_79"]');
  await press("Enter");
  await focused("#chainNameInput");
  await press("Escape");
  await focused('.edit-chain-btn[data-chain-key="chain_79"]');
  await press("Home");
  await press("Escape");
  await focused("#chainSearchInput");
  await page.keyboard.type("Sample 57");
  await press("ArrowDown");
  await focused('.execute-btn[data-chain-key="chain_57"]');
  const runLabel = (await page.locator(".execute-btn").innerText()).trim();
  await page.getByRole("button", { name: `${runLabel} · Sample 57`, exact: true }).waitFor();
  await tabTo(".delete-chain-btn");
  const [deletion] = await Promise.all([
    page.waitForEvent("dialog").then(async dialog => {
      await dialog.dismiss();
      return dialog;
    }),
    press("Enter"),
  ]);
  assert.equal(deletion.type(), "confirm");
  assert.match(deletion.message(), /Sample 57/);
  await focused(".delete-chain-btn");
  await press("ArrowRight");
  await press("Enter");
  await focused("#chainNameInput");
  await press("End");
  await page.keyboard.type(" / edited");
  await tabTo("#addActionBtn");
  await press("Enter");
  await focused("#actionPickerSearchInput");
  await page.keyboard.type("scroll");
  await press("Shift+ArrowDown");
  await focused("#actionPickerSearchInput");
  await press("ArrowDown");
  await focused(".action-picker-item");
  await press("ArrowUp");
  await focused("#actionPickerSearchInput");
  await press("Escape");
  await focused("#actionPickerSearchInput");
  assert.equal(await page.locator("#actionPickerSearchInput").inputValue(), "");
  await press("Escape");
  await focused("#addActionBtn");
  await tabTo(".move-action-down-btn");
  await press("Space");
  await focused('.edit-tile-btn[data-action-index="1"]');
  await press("Escape");
  await focused(".edit-chain-btn");
  await press("ArrowLeft");
  await focused(".execute-btn");
  await press("Enter");
  await web.waitForFunction(() => scrollY === 0);
  await page.reload();
  await page.locator(".chain-card").first().waitFor();
  await press("/");
  await page.keyboard.type("edited");
  await page.getByText("Sample 57 / edited", { exact: true }).waitFor();

  await page.goto(new URL("sidepanel.html", base).href);
  await focused("#searchInput");
  const numbered = page.locator('.btn-run[aria-keyshortcuts]');
  assert.equal(await numbered.count(), 9);
  await page.keyboard.type("Sample 57");
  assert.equal(await page.locator("#chainsList .btn-run[aria-keyshortcuts]").count(), 0);
  await press("Escape");
  await focused("#searchInput");
  assert.equal(await numbered.first().getAttribute("aria-keyshortcuts"), "1");
  await tabTo("#tabMyChains");
  await press("ArrowRight");
  await focused('#tabTemplates[aria-selected="true"]');
  await press("Home");
  await focused('#tabMyChains[aria-selected="true"]');
  await press("Shift+Tab");
  await focused("#searchInput");
  await press("ArrowDown");
  await focused(".btn-run");
  await press("End");
  await focused('.chain-item[data-chain-key="chain_79"] .btn-run');
  await press("Escape");
  await focused("#searchInput");
  console.log("Keyboard search, traversal, editing, focus restoration, execution and sidebar tabs passed");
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
