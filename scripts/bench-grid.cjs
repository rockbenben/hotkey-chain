// Run from the repository root with Playwright and Chromium installed.
// PLAYWRIGHT_CORE may point to an existing playwright-core installation.
const { chromium } = require(process.env.PLAYWRIGHT_CORE || "playwright-core");
const path = require("node:path");
const assert = require("node:assert/strict");

// Set BASELINE_PATH to another unpacked extension to alternate both builds.
async function measure({ seed, size }) {
  const base = Object.values(seed.chains);
  const box = document.querySelector("#chainSearchInput");
  const grid = document.querySelector("#chains-container");
  const count = document.querySelector("#mainChainCount");
  const frame = () => new Promise(requestAnimationFrame);
  const queries = ["a", "ai", "a", "", "阅", "阅读", ""];
  const stored = () => chrome.storage.local.get("hotkeyChainConfig").then(JSON.stringify);
  const before = await stored();
  const ids = Array.from({ length: size }, (_, i) => "demo_" + i);
  currentConfig = size === base.length ? structuredClone(seed) : {
    chains: Object.fromEntries(ids.map((id, i) => {
      const chain = structuredClone(base[i % base.length]);
      return [id, { ...chain, name: chain.name + " " + i }];
    })),
    chainOrder: ids,
    defaultChain: ids[0],
  };
  const order = currentConfig.chainOrder || Object.keys(currentConfig.chains);
  const expected = queries.map(q => order.filter(key => {
    const chain = currentConfig.chains[key];
    return [displayNameOf(key, order), chain.description, ...chain.actions.flatMap(a =>
      [a.type, ACTION_NAMES[a.type]?.()])].some(x => String(x || "").toLowerCase().includes(q));
  }));
  await frame();
  const start = performance.now();
  renderMainView();
  initializeSortableDragDrop();
  void grid.offsetHeight;
  const build = performance.now() - start;
  const samples = [];
  for (const [i, q] of queries.entries()) {
    await frame();
    box.value = q;
    const event = new Event("input", { bubbles: true });
    const t = performance.now();
    box.dispatchEvent(event);
    const mid = performance.now();
    void grid.offsetHeight;
    const end = performance.now();
    const cards = [...grid.querySelectorAll(".chain-card")].filter(el => el.offsetHeight);
    const matches = expected[i];
    const label = q ? matches.length + " / " + size : String(size);
    if (!cards.length || count.textContent !== label || !!Sortable.get(grid) !== !q ||
        cards.some((el, j) => el.dataset.chainKey !== matches[j] || el.draggable !== !q) ||
        (cards.length < matches.length && (!grid.classList.contains("windowed") ||
          cards.at(-1).getBoundingClientRect().bottom < innerHeight))) {
      throw Error(JSON.stringify({ size, q, label, actual: count.textContent, mounted: cards.length }));
    }
    samples.push({ q, js: mid - t, total: end - t, mounted: cards.length, hits: matches.length });
  }
  box.value = "zz-no-such-chain-789";
  box.dispatchEvent(new Event("input"));
  const reset = document.querySelector("#resetMainSearchBtn");
  if (!reset || grid.querySelector(".chain-card")) throw Error("Empty search");
  reset.click();
  if (box.value || count.textContent !== String(size) || !Sortable.get(grid)) throw Error("Reset");
  if (before !== await stored()) throw Error("Search changed stored chains");
  return { build, samples };
}

function summarize({ size, runs }) {
  const totals = key => runs.map(r => key === "build" ? r.build :
    r.samples.reduce((sum, s) => sum + s[key], 0)).sort((a, b) => a - b).map(n => +n.toFixed(2));
  const times = totals("total");
  return { size, build: totals("build")[3], js: totals("js")[3], min: times[0], median: times[3], max: times[6] };
}

async function main() {
  const builds = [];
  const errors = [];
  try {
    for (const dir of [process.env.BASELINE_PATH, process.env.EXTENSION_PATH || "extension"].filter(Boolean)) {
      const ext = path.resolve(dir);
      const context = await chromium.launchPersistentContext("", {
        channel: "chromium", headless: true, locale: "en-US",
        args: ["--disable-extensions-except=" + ext, "--load-extension=" + ext],
      });
      const build = { context, data: { dir, results: [] } };
      builds.push(build);
      const worker = context.serviceWorkers()[0] || await context.waitForEvent("serviceworker");
      const page = await context.newPage();
      page.on("pageerror", e => errors.push(e.message));
      await page.goto(new URL("options.html", worker.url()).href);
      await page.waitForSelector("#chains-container .chain-card");
      await page.waitForTimeout(500);
      build.page = page;
      build.data.ua = await page.evaluate(() => navigator.userAgent);
      build.seed = await page.evaluate(() => currentConfig);
      assert.deepEqual(build.seed, builds[0].seed);
    }
    for (const size of [Object.keys(builds[0].seed.chains).length, 100, 500]) {
      for (const b of builds) b.data.results.push({ size, runs: [] });
      for (let round = -1; round < 7; round++) {
        for (const b of round % 2 ? [...builds].reverse() : builds) {
          const run = await b.page.evaluate(measure, { seed: b.seed, size });
          if (round >= 0) b.data.results.at(-1).runs.push(run);
        }
      }
    }
    assert.deepEqual(errors, []);
    const report = builds.map(({ data }) => ({ ...data, summary: data.results.map(summarize) }));
    console.log(JSON.stringify(report, null, 2));
  } finally {
    await Promise.all(builds.map(b => b.context.close()));
  }
}
main();
