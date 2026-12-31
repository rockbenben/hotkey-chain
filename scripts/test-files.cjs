const assert = require("node:assert/strict");
const { chromium } = require(process.env.PLAYWRIGHT_CORE || "playwright-core");
const ext = require("node:path").resolve(process.env.EXTENSION_PATH || "extension");

async function check(context, base, url, requests, finishDownload, slowRequest) {
  const page = await context.newPage();
  const web = await context.newPage();
  await web.goto(url);
  await page.bringToFront();
  await page.goto(new URL("options.html", base).href);
  await page.locator("#dismissGuide").click();
  await page.locator("#actionHelpBtn").click();
  assert.ok(await page.evaluate(() => {
    const template = document.createElement("template");
    template.innerHTML = '<label>Types<input placeholder="pdf"></label>';
    return actionLabelField(template.content.firstChild).placeholder === "pdf"
      && Object.values(ACTION_TYPES).every(type => actionParameterHelp(type).includes("<dt>"));
  }));
  await page.locator('#helpResults button[data-type="extract_file_links"]').click();
  assert.equal(await page.locator("#helpCreate").getAttribute("data-template"), "copyFileLinks");
  await page.locator("#helpSearch").fill("tar.gz");
  await page.locator('#helpResults button[data-type="batch_download"]').click();
  assert.equal(await page.locator("#helpCreate").getAttribute("data-template"), "downloadFiles");
  assert.match(await page.locator("#helpDetail dl").innerText(), /tar\.gz/);
  await page.locator("#helpCreate").click();
  const field = page.locator('.action-config input[data-param="defaultValue"]');
  await field.waitFor();
  assert.equal(await field.inputValue(), "pdf");
  const hints = await page.evaluate(() => [t("helpPurpose_batch_download"), t("fileSourceHint")]);
  const description = () => field.evaluate(el => document.getElementById(el.getAttribute("aria-describedby")).textContent);
  assert.equal(await description(), hints[0]);
  await page.locator(".move-action-up-btn").last().click();
  assert.equal(await description(), hints[1]);
  await page.locator(".move-action-down-btn").first().click();
  assert.equal(await description(), hints[0]);
  await field.fill("");
  assert.ok(await field.evaluate(input => input.validity.valueMissing));
  const value = "pdf, tar.gz";
  await field.fill(value);
  const saved = () => page.waitForFunction(() => !saveConfigDirty && !saveConfigInFlight);
  await saved();
  const key = await page.evaluate(() => editingChainId);
  const chain = await page.evaluate(async id =>
    (await chrome.storage.local.get("hotkeyChainConfig")).hotkeyChainConfig.chains[id], key);
  assert.deepEqual(chain.actions.map(a => a.type), ["extract_file_links", "batch_download"]);
  assert.equal(chain.actions[1].defaultValue, value);
  await page.reload();
  await page.locator(`.edit-chain-btn[data-chain-key="${key}"]`).click();
  assert.equal(await field.inputValue(), value);
  const opened = [];
  context.on("page", popup => opened.push(popup));
  await page.locator("#testChainBtn").click();
  const receipt = page.locator(".toast.show").filter({ hasText: /2 \/ 2/ });
  await receipt.waitFor();
  assert.equal(opened.length, 0);
  assert.ok(await page.evaluate(async () => (await chrome.downloads.search({ state: "in_progress" })).some(item => item.url.endsWith("b.tar.gz"))));
  const [downloads] = await Promise.all([context.waitForEvent("page"), receipt.locator(".toast-action-btn").click()]);
  await downloads.waitForURL("chrome://downloads/");
  await page.goto("about:blank");
  const worker = context.serviceWorkers()[0];
  const nativeAction = async (file, id) => {
    const item = downloads.locator("downloads-item").filter({ hasText: require("node:path").basename(file.filename) });
    await item.locator("#more-actions").click();
    await item.locator(id).click();
  };
  const waitForState = async (suffix, expected) => {
    const deadline = Date.now() + 12000;
    let file;
    while (Date.now() < deadline) {
      const items = await worker.evaluate(() => chrome.downloads.search({}));
      file = items.find(item => item.url.endsWith(suffix));
      if (file && expected(file)) return file;
      await new Promise(resolve => setTimeout(resolve, 100));
    }
    assert.fail(`${suffix}: state=${file?.state}, paused=${file?.paused}, error=${file?.error}`);
  };
  const archive = await waitForState("b.tar.gz", item => item.state === "in_progress" && item.filename);
  await nativeAction(archive, "#pause-or-resume");
  await waitForState("b.tar.gz", item => item.paused);
  await nativeAction(archive, "#pause-or-resume");
  await waitForState("b.tar.gz", item => !item.paused);
  finishDownload();
  await page.goto(new URL("options.html", base).href);
  await waitForState("b.tar.gz", item => item.state === "complete");
  const completed = await worker.evaluate(() => chrome.downloads.search({ state: "complete" }));
  assert.deepEqual(completed.map(item => item.url).sort(), [url + "a.pdf", url + "b.tar.gz"]);
  await page.bringToFront();
  await page.locator("#runHistoryBtn").click();
  const summary = page.locator(".history-downloads").first();
  assert.match(await summary.innerText(), /2 \/ 2/);
  const entry = await page.evaluate(async () => (await readRunHistory())[0]);
  assert.deepEqual(entry.downloads, { submitted: 2, matched: 2 });
  assert.ok(!JSON.stringify(entry).includes(url));
  await summary.click();
  await page.waitForFunction(async () => (await chrome.tabs.query({active: true, currentWindow: true}))[0]?.url === "chrome://downloads/");
  assert.equal(opened.length, 1);
  assert.deepEqual(requests.sort(), ["GET /a.pdf", "GET /b.tar.gz"]);

  await web.goto(url + "stop");
  await page.goto(new URL("sidepanel.html", base).href);
  // This fixture loads the panel as a tab. Keep its web target active, as in Chrome's side panel.
  await web.bringToFront();
  const run = page.locator(`.btn-run[data-chain-key="${key}"]`);
  await run.waitFor();
  await run.evaluate(button => button.click());
  const stop = page.locator(".live-run button");
  await stop.waitFor();
  const slow = await Promise.race([slowRequest, page.waitForTimeout(6000)]);
  assert.ok(slow, "First request reached the server");
  assert.equal(await stop.innerText(), await page.evaluate(() => t("downloadsStop")));
  await stop.click();
  const manage = page.locator("#statusToast button");
  await manage.waitFor();
  assert.ok((await page.locator("#statusText").textContent()).includes(
    await page.evaluate(() => t("downloadsUnconfirmed", "", ["0", "2"]))));
  slow.write("partial data");
  const delayed = await waitForState("slow.pdf", item => item.state === "in_progress" && item.filename);
  await manage.click();
  await page.waitForFunction(async () => (await chrome.tabs.query({active: true, currentWindow: true}))[0]?.url === "chrome://downloads/");
  assert.equal(opened.length, 1);
  await nativeAction(delayed, "#cancel");
  await waitForState("slow.pdf", item => item.error === "USER_CANCELED");
  assert.deepEqual(requests.sort(), ["GET /a.pdf", "GET /b.tar.gz", "GET /slow.pdf"]);
  console.log("Native pause, resume, cancellation and stopping further submissions passed");
}

async function main() {
  const context = await chromium.launchPersistentContext("", {
    channel: "chromium", headless: true, locale: "en-US",
    args: ["--disable-extensions-except=" + ext, "--load-extension=" + ext],
  });
  context.setDefaultTimeout(12000);
  const requests = [];
  let pending, onSlow;
  const slowRequest = new Promise(resolve => { onSlow = resolve; });
  const server = require("node:http").createServer((req, res) => {
    if (req.url === "/stop") {
      res.setHeader("Content-Type", "text/html");
      return res.end('<a href="/slow.pdf">Slow</a><a href="/skip.pdf">Skip</a>');
    }
    if (req.url === "/") {
      res.setHeader("Content-Type", "text/html");
      return res.end('<a href="/a.pdf">A</a><a href="/a.pdf#p">A</a><a href="/b.tar.gz">B</a><a href="/c.png">C</a><a href="/report">D</a>');
    }
    if (req.url !== "/favicon.ico") requests.push(req.method + " " + req.url);
    res.setHeader("Content-Type", "application/octet-stream");
    if (req.url === "/slow.pdf") return onSlow(res);
    if (req.url === "/b.tar.gz") {
      res.setHeader("Content-Length", 16);
      pending = res;
      res.write("local fixture");
    } else res.end("local fixture");
  });
  const errors = [];
  context.on("page", p => p.on("pageerror", e => errors.push(e.message)));
  try {
    const worker = context.serviceWorkers()[0] || await context.waitForEvent("serviceworker");
    await new Promise(resolve => server.listen(0, "127.0.0.1", resolve));
    await check(context, worker.url(), `http://127.0.0.1:${server.address().port}/`, requests, () => pending.end("end"), slowRequest);
    assert.deepEqual(errors, []);
  } finally {
    server.close();
    server.closeAllConnections();
    await context.close();
  }
}
main();
