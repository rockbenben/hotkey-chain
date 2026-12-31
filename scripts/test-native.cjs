const assert = require("node:assert/strict");
const http = require("node:http");
const { chromium } = require(process.env.PLAYWRIGHT_CORE || "playwright-core");
const ext = require("node:path").resolve(process.env.EXTENSION_PATH || "extension");

async function checkNativeBrowserActions(context, worker) {
  const page = await context.newPage();
  await page.goto("https://example.org/native-check");
  await page.bringToFront();
  await worker.evaluate(async () => {
    const [tab] = await chrome.tabs.query({url: "https://example.org/native-check"});
    if (!tab) throw Error("Native fixture tab unavailable");
    const tabId = tab.id, windowId = tab.windowId;
    let stage = "zoom", neighborId;
    try {
      await chrome.tabs.setZoom(tabId, 1.1);
      const run = async (type, ctx = {}) => {
        const result = await executeAction(await chrome.tabs.get(tabId), { type }, ctx);
        if (result.error) throw Error(String(result.error));
      };
      await run("zoom_in");
      if (Math.abs(await chrome.tabs.getZoom(tabId) - 1.25) > 0.0001) throw Error("Native zoom step drifted");
      await run("zoom_reset");
      if (Math.abs(await chrome.tabs.getZoom(tabId) - (await chrome.tabs.getZoomSettings(tabId)).defaultZoomFactor) > 0.0001) throw Error("Native zoom reset drifted");
      stage = "new tab";
      await run("new_tab", { setCurrentTabId: id => { neighborId = id; } });
      if ((await chrome.tabs.get(neighborId)).windowId !== windowId) throw Error("New tab left source window");
      stage = "discard";
      await chrome.tabs.update(tabId, { active: true });
      let target;
      await run("discard_current_tab", { setCurrentTabId: id => { target = id; } });
      const [discarded] = await chrome.tabs.query({windowId, discarded: true, url: "https://example.org/native-check"});
      if (!discarded || !(await chrome.tabs.get(target)).active) throw Error("Native tab discard did not switch/discard");
    } catch (error) {
      throw Error(stage + ": " + error.message);
    } finally {
      if (neighborId != null) await chrome.tabs.remove(neighborId).catch(() => {});
      const remaining = await chrome.tabs.query({windowId, url: "https://example.org/native-check"});
      if (remaining.length) await chrome.tabs.remove(remaining.map(t => t.id)).catch(() => {});
    }
  });
}

async function checkActionControls(context, worker) {
  const options = await context.newPage();
  try {
    await options.goto(new URL("options.html", worker.url()).href);
    await options.waitForFunction(() => typeof currentConfig !== "undefined" && currentConfig?.chains);
    // Verify every action's configuration renders from its own default object.
    const actionForms = await options.evaluate(() => Object.values(ACTION_TYPES).map(type => {
      const action = createAction(type);
      const form = document.createElement("div");
      form.innerHTML = generateActionSpecificControls("test", 0, action);
      return {
        type,
        defaults: Object.keys(action).filter(key => !["type", "delay"].includes(key)),
        params: [...new Set([...form.querySelectorAll("[data-param]")].map(field => field.dataset.param))],
        invalid: [...form.querySelectorAll("input,select,textarea")].some(field => field.value === "undefined" || field.value === "null"),
      };
    }));
    assert.equal(new Set(actionForms.map(row => row.type)).size, actionForms.length);
    assert.deepEqual(actionForms.filter(row => row.invalid), []);
    assert.deepEqual(actionForms.find(row => row.type === "run_chain").params, ["chainKey", "passOutput"]);
    const switches = await options.evaluate(() => {
      return [["run_chain", "passOutput"], ["copy_all_tabs", "deduplicate"], ["if_output_matches", "negate"], ["open_incognito_window", "openCurrentUrl"]].map(([type, param]) => {
        const form = document.createElement("div");
        form.innerHTML = generateActionSpecificControls("test", 0, createAction(type));
        const field = form.querySelector(`[data-param="${param}"]`);
        const before = field.checked;
        field.closest("label").querySelector("span").click();
        return field.checked !== before;
      });
    });
    assert.deepEqual(switches, [true, true, true, true]);
    console.log("Rendered configuration for all", actionForms.length, "actions");
    if (process.env.HC_AUDIT_PARAMS) console.log("HC_ACTION_FORMS " + JSON.stringify(actionForms));
  } finally {
    await options.close();
  }
}

async function checkTabGroups(worker) {
  await worker.evaluate(async () => {
    const url = "https://example.org/";
    const [target] = await chrome.windows.getAll({windowTypes: ["normal"]});
    const tab = await chrome.tabs.create({ windowId: target.id, url: url + "active" });
    const source = await chrome.windows.create({ url: url + "z" });
    const add = (path, pinned = false) => chrome.tabs.create({
      windowId: source.id, url: url + path, active: false, pinned,
    });
    try {
      const pinned = await add("active", true);
      const first = await add("b");
      const second = await add("d");
      const a = await add("a");
      const deadline = Date.now() + 5000;
      while ((await chrome.tabs.query({})).some(t => t.pendingUrl?.startsWith(url))) {
        if (Date.now() > deadline) throw Error("Tabs did not load");
        await new Promise(resolve => setTimeout(resolve, 30));
      }
      const groupId = await chrome.tabs.group({ tabIds: [first.id, second.id], createProperties: { windowId: source.id } });
      await chrome.tabGroups.update(groupId, { title: "Keep", color: "green", collapsed: true });
      await chrome.windows.update(target.id, { focused: true });
      const run = async type => {
        const result = await executeAction(tab, { type });
        if (result.error) throw result.error;
        return result.output;
      };
      const query = () => chrome.tabs.query({ windowId: target.id });
      const verifyGroup = async collapsed => {
        const [group] = await chrome.tabGroups.query({ windowId: target.id, title: "Keep" });
        if (!group || group.color !== "green" || group.collapsed !== collapsed) throw Error("Lost group metadata");
        const members = (await query()).filter(t => t.groupId === group.id);
        if (members.length !== 2 || members[0].id !== first.id || members[1].id !== second.id) throw Error("Lost group members");
      };
      if (await run("merge_all_windows") !== "5") throw Error("Unexpected merge count");
      await verifyGroup(true);
      await run("expand_all_groups");
      await verifyGroup(false);
      await run("sort_tabs_by_url");
      await verifyGroup(false);
      const sorted = (await query()).filter(t => !t.pinned && t.groupId === -1 && t.url.startsWith(url));
      if (sorted[0].id !== a.id || sorted[1].id !== tab.id) throw Error("Incorrect sort order");
      await run("close_duplicate_tabs");
      if (!(await chrome.tabs.get(pinned.id)).pinned || !(await chrome.tabs.get(tab.id)).active) throw Error("Lost protected tab");
      await run("group_tabs_by_domain");
      await verifyGroup(false);
      if ((await chrome.tabGroups.query({ windowId: target.id })).length !== 2) throw Error("Missing domain group");
      await run("ungroup_all_tabs");
      if ((await query()).some(t => t.groupId !== -1)) throw Error("Ungroup failed");
    } finally {
      await chrome.windows.remove(source.id).catch(() => {});
      const testTabs = (await chrome.tabs.query({windowId: target.id})).filter(t => (t.pendingUrl || t.url).startsWith(url));
      await chrome.tabs.remove(testTabs.map(t => t.id));
    }
  });
}

async function checkPageTools(page, run) {
  await page.setContent(`<!doctype html><style>
    article{user-select:none!important}img,#bg{display:block;width:120px;height:60px}
    #bg{background-image:url("/item(1).png")}
  </style><article oncopy="return false" oncontextmenu="return false" onselectstart="return false"
    oncut="return false" ondragstart="return false">Text</article>
    <input oncopy="return false">
    <a href="#wrong"><img src="/fallback.png" srcset="/selected.png 1x"></a>
    <div id="bg"></div><div id="blank">No image</div>
    <button id="hide" style="display:inline-flex!important" onpointerdown="window.hit=true">Hide</button>`);
  const events = () => page.evaluate(() => {
    const article = document.querySelector("article");
    const fire = (target, type) => target.dispatchEvent(new Event(type, {bubbles: true, cancelable: true}));
    return ["copy", "selectstart", "contextmenu", "cut", "dragstart"].map(type => fire(article, type))
      .concat(fire(document.querySelector("input"), "copy"), article.hasAttribute("oncopy"), getComputedStyle(article).userSelect);
  });
  assert.deepEqual(await events(), [false,false,false,false,false,false,true,"none"]);
  await run("unlock_copy");
  await run("unlock_copy");
  assert.deepEqual(await events(), [true,true,true,false,false,false,true,"text"]);

  const inspector = page.locator("#hotkey-chain-inspector-root");
  const pick = () => run("pick_image_url", {noCopy: true});
  const selected = pick();
  await inspector.waitFor();
  await page.locator("#blank").click();
  await page.locator("img").click();
  assert.equal((await selected).output, "https://example.org/selected.png");
  assert.equal(await page.evaluate(() => location.hash), "");
  const background = pick();
  await inspector.waitFor();
  await page.locator("#bg").click();
  assert.equal((await background).output, "https://example.org/item(1).png");
  const cancelled = pick();
  await inspector.waitFor();
  await page.keyboard.press("Escape");
  assert.equal((await cancelled).stop, true);

  const zap = run("zap_element");
  await inspector.waitFor();
  const target = page.locator("#hide");
  await target.click();
  assert.equal(await target.isVisible(), false);
  assert.equal(await page.evaluate(() => !!window.hit), false);
  await page.keyboard.press("Control+z");
  assert.deepEqual(await target.evaluate(el => [el.style.display, el.style.getPropertyPriority("display")]), ["inline-flex", "important"]);
  await target.click();
  await inspector.locator("button").first().click();
  assert.ok(await target.isVisible());
  await target.click();
  await page.keyboard.press("Escape");
  assert.equal((await zap).output, "1");
  assert.equal(await inspector.count(), 0);
}

async function checkArchiveRecovery(worker, tab) {
  const ids = await worker.evaluate(async tab => {
    const root = await navigator.storage.getDirectory();
    const capture = chrome.pageCapture.saveAsMHTML;
    const download = chrome.downloads.download;
    const ids = [];
    try {
      chrome.downloads.download = async file => {
        const id = await download(file);
        ids.push(id);
        return id;
      };
      for (const mode of ["removed", "modified"]) {
        const handle = await root.getFileHandle("stale.mhtml", {create: true});
        const write = async text => {
          const writer = await handle.createWritable();
          await writer.write(text);
          await writer.close();
        };
        await write("old");
        const stale = await handle.getFile();
        if (mode === "removed") await root.removeEntry("stale.mhtml");
        else await write("changed size");
        let attempts = 0;
        chrome.pageCapture.saveAsMHTML = async args => ++attempts === 1 ? stale : capture(args);
        const result = await executeAction(tab, {type: "save_page_mhtml"});
        if (result.error) throw result.error;
        if (attempts !== 2) throw Error("Expected one fresh capture after " + mode);
      }
      return ids;
    } finally {
      chrome.pageCapture.saveAsMHTML = capture;
      chrome.downloads.download = download;
    }
  }, tab);
  assert.equal(ids.length, 2);
  for (const id of ids) {
    const deadline = Date.now() + 10000;
    while (true) {
      const item = await worker.evaluate(async id => {
        const [file] = await chrome.downloads.search({id});
        return {state: file.state, filename: file.filename, error: file.error};
      }, id);
      if (item.state === "complete") {
        const text = await require("node:fs/promises").readFile(item.filename, "utf8");
        assert.match(text, /Content-Type: multipart\/related/i);
        assert.match(text, /Archive test/);
        break;
      }
      if (item.error || Date.now() > deadline) throw Error(item.error || "Archive did not finish");
      await new Promise(resolve => setTimeout(resolve, 50));
    }
  }
}

async function checkArticle(page, run, worker) {
  await page.setContent(`<!doctype html><title>Guide [2026]</title><main>
    <nav>Navigation text</nav><article><h2>Résumé</h2>
    <p>你好 мир café 👩‍💻</p><aside hidden>Private draft</aside></article></main>`);
  const extract = (selector, format = "text") => run("extract_selector", {selector, format, noCopy: true});
  const text = (await extract("article, article p, aside")).output;
  assert.equal(text.split("你好").length, 2);
  assert.doesNotMatch(text, /Navigation|Private/);
  const stats = (words, chars) => worker.evaluate(([words, chars]) =>
    t("content_wordStats", "", [String(words), String(chars), "1"]), [words, chars]);
  assert.equal((await run("count_words")).output, await stats(5, 16));
  await page.locator("p").evaluate(el => window.getSelection().selectAllChildren(el));
  assert.equal((await run("count_words")).output, await stats(4, 10));
  const link = await worker.evaluate(async () => {
    const [tab] = await chrome.tabs.query({url: "https://example.org/native"});
    return executeAction(tab, {type: "copy_as_markdown", noCopy: true});
  });
  assert.equal(link.output, "[Guide \\[2026\\]](https://example.org/native)");
  await page.setContent(`<!doctype html><article>
    <h2>Heading</h2><p>One<br>Two <a href="/guide_(draft)">Read [now]</a></p>
    <ol start="4"><li>First<ul><li>Nested</li></ul></li><li>Second</li></ol>
    <pre><code class="language-js">const a = 1;  \n\n\nconst b = 2;</code></pre>
    <img src="fallback.png" srcset="actual.png 1x" alt="Sample">
    <div style="display:none">Private</div></article>`);
  const md = (await extract("article, pre, code", "markdown")).output;
  assert.ok(md.includes("One  \nTwo"), md);
  assert.ok(md.includes("[Read \\[now\\]](https://example.org/guide_%28draft%29)"), md);
  assert.ok(md.includes("4. First\n   - Nested\n5. Second"), md);
  assert.ok(md.includes("const a = 1;  \n\n\nconst b = 2;"), md);
  assert.ok(md.includes("![Sample](https://example.org/actual.png)"), md);
  assert.doesNotMatch(md, /Private/);
}

async function checkExtractions(page, run, worker) {
  const svg = '<svg viewBox="0 0 10 10" onclick="void 0"><path d="M0 0L10 10"/></svg>';
  await page.setContent(`<!doctype html><base href="https://example.org/docs/">
    <a href="ref"></a><a href="ref">Guide</a><a href="./ref">Second label</a>
    <a href="javascript:void(0)">Ignore</a><map><area href="map" alt="Map"></map>
    <img src="default.jpg" srcset="selected.jpg 1x"><img data-src="selected.jpg">
    <img src="data:," data-src="lazy.jpg">
    <a href="MAILTO:Sales%2Bteam%40example.org,Other@example.org?subject=test@example.org">Contact</a>
    <p>Sales+team@example.org</p><p hidden>hidden@example.org</p>
    ${svg}${svg}<button id="focus">Focus</button>`);
  const extract = async type => (await run(type, {noCopy: true})).output;
  const links = (await extract("extract_all_links")).split("\n");
  assert.deepEqual(links.slice(0, 2), ["[Guide](https://example.org/docs/ref)", "[Map](https://example.org/docs/map)"]);
  assert.ok(!links.join("").includes("javascript:"));
  assert.equal(await extract("extract_all_images"), "https://example.org/docs/selected.jpg\nhttps://example.org/docs/lazy.jpg");
  assert.equal(await extract("extract_emails"), "sales+team@example.org\nother@example.org");
  await page.locator("#focus").focus();
  assert.equal((await run("extract_page_svgs")).output, "1");
  const dialog = page.locator("#hotkey-chain-svg-host dialog");
  await dialog.waitFor();
  const file = page.waitForEvent("download");
  await dialog.locator("a[download]").click();
  const download = await file;
  assert.equal(download.suggestedFilename(), "icon-1.svg");
  const markup = await require("node:fs/promises").readFile(await download.path(), "utf8");
  assert.equal((markup.match(/xmlns=/g) || []).length, 1);
  assert.match(markup, /<path/);
  assert.doesNotMatch(markup, /onclick/i);
  await worker.evaluate(() => {
    globalThis.previousCopy = copyInExtension;
    copyInExtension = async text => { globalThis.copiedSvg = text; };
  });
  try {
    await dialog.locator(".btns button").click();
    await dialog.getByText("✓", {exact: true}).waitFor();
    assert.equal(await worker.evaluate(() => globalThis.copiedSvg), markup);
  } finally {
    await worker.evaluate(() => {
      copyInExtension = globalThis.previousCopy;
      delete globalThis.previousCopy;
      delete globalThis.copiedSvg;
    });
  }
  assert.equal(await page.locator("svg[onclick]").count(), 2);
  await page.keyboard.press("Escape");
  await dialog.waitFor({state: "detached"});
  assert.equal(await page.evaluate(() => document.activeElement.id), "focus");
  await run("extract_page_svgs");
  assert.equal((await run("extract_page_svgs")).output, "closed");
  assert.equal(await dialog.count(), 0);
}

async function checkPageData(page, run) {
  await page.setContent(`<!doctype html><base href="https://assets.example.org/blog/">
    <title>Report</title><link rel="canonical" href="entry">
    <meta name="DESCRIPTION" content="Summary"><meta name="generator" content="WordPress">
    <h1>Tailwind CSS and bootstrap are mentioned in this post</h1>
    <div class="important-notice"></div><img><img alt=""><img alt="Example">
    <a href="https://example.org/home">Home</a><a href="other">External</a><a href="/x">More</a>`);
  const seo = (await run("extract_page_seo", {noCopy: true})).output;
  assert.ok(seo.includes("https://assets.example.org/blog/entry"));
  assert.ok(seo.includes("Summary"));
  assert.ok(seo.includes("1 internal, 2 external"));
  assert.ok(seo.includes("3 total, 1 missing alt, 1 empty alt"));
  assert.equal((await run("detect_tech_stack", {noCopy: true})).output, "WordPress");
  await page.evaluate(() => { window.React = {}; });
  assert.match((await run("detect_tech_stack", {noCopy: true})).output, /React/);

  const raw = '{"id":9007199254740993,"key":1,"key":2,"str":"a, b{}","items":[true,{},[]]}';
  const endpoint = "https://example.org/page-data";
  await page.route(endpoint, route => route.fulfill({contentType: "application/json", body: raw}));
  await page.goto(endpoint);
  const formatted = (await run("format_json_page")).output;
  assert.ok(formatted.includes('\n  "id": 9007199254740993,'));
  assert.ok(formatted.includes('"key": 1,\n  "key": 2'));
  assert.ok(formatted.includes('"a, b{}"'));
  assert.equal(await page.locator("pre").textContent(), formatted);
  assert.equal(await page.locator("#hotkey-chain-json-viewer").count(), 0);
  assert.equal((await run("format_json_page")).output, "restored");
  assert.equal(await page.locator("pre").textContent(), raw);
  await page.goBack();
  await page.setContent("<pre>{invalid}</pre>");
  await assert.rejects(run("format_json_page"));
  assert.equal(await page.locator("pre").textContent(), "{invalid}");
}

async function checkDomActions(page, run, worker, tab) {
  await page.setContent(`<!doctype html><style>#submit {color:rgb(1,2,3)}</style>
    <button disabled>Save</button><button id="submit"><span>Save</span></button>
    <label for="user">Name</label><input id="user"><input id="locked" value="old" readonly>
    <input id="num" type="number" value="5"><input id="box" type="checkbox" value="original">
    <input id="reject" onchange="this.value='rejected'"><textarea></textarea>
    <select><option value="a">Alpha</option><option value="b">Beta</option></select>`);
  await page.evaluate(() => {
    window.events = [];
    document.querySelector("#submit").onpointerdown = () => events.push("pointerdown");
    document.querySelector("#submit").onclick = () => events.push("click");
    for (const type of ["input", "change"]) document.addEventListener(type, e => events.push(type + ":" + e.target.value));
  });
  const pick = async (pickerType, selector) => {
    const pending = worker.evaluate(({id, pickerType}) => pickElementInTab(id, pickerType), {id: tab.id, pickerType});
    await page.locator("#hotkey-chain-inspector-root").waitFor();
    await page.locator(selector).click();
    return (await pending).selector;
  };
  assert.equal(await pick("click_element", "#submit span"), "#submit");
  assert.equal(await pick("fill_input", "label"), "#user");
  assert.equal(await pick("extract_selector", "#submit span"), "span");
  assert.deepEqual(await page.evaluate(() => events), []);
  await assert.rejects(run("click_element", {selector: "button:disabled"}));
  await run("click_element", {textMatch: "Save"});
  const fill = (selector, text) => run("fill_input", {selector, text});
  await fill("#user", "Jane");
  assert.deepEqual(await page.evaluate(() => events), ["click", "input:Jane", "change:Jane"]);
  await fill("textarea", "First\nSecond");
  assert.equal(await page.locator("textarea").inputValue(), "First\nSecond");
  await fill("select", "b");
  assert.equal(await page.locator("select").inputValue(), "b");
  for (const selector of ["#locked", "#box", "#num", "#reject", "select"]) await assert.rejects(fill(selector, "bad"));
  assert.deepEqual(await page.locator("#locked,#num,#box,select").evaluateAll(nodes => nodes.map(n => n.value)), ["old", "5", "original", "b"]);

  const css = "#submit {color: rgb(4,5,6) !important}";
  const color = () => page.locator("#submit").evaluate(el => getComputedStyle(el).color);
  const toggle = cssStepId => run("inject_css", {css, cssStepId});
  await toggle("one");
  assert.equal(await color(), "rgb(4, 5, 6)");
  await toggle("two");
  await toggle("one");
  assert.equal(await color(), "rgb(4, 5, 6)");
  await run("inject_css", {css: "", cssStepId: "two"});
  assert.equal(await color(), "rgb(1, 2, 3)");
  await assert.rejects(run("inject_css", {css: "   ", cssStepId: "empty"}));

  await page.bringToFront();
  const editor = await page.context().newPage();
  await editor.goto(new URL("options.html", worker.url()).href);
  await editor.waitForFunction(() => currentConfig.chainOrder?.length);
  const key = await editor.evaluate(() => {
    const id = currentConfig.chainOrder[0];
    currentConfig.chains[id].actions = [createAction("fill_input")];
    editChain(id);
    return id;
  });
  await editor.locator(".pick-element-btn").click();
  await page.locator("#hotkey-chain-inspector-root").waitFor();
  await page.locator("label").click();
  await editor.waitForFunction(() => document.activeElement?.value === "#user");
  await editor.waitForFunction(async id => {
    const {hotkeyChainConfig} = await chrome.storage.local.get("hotkeyChainConfig");
    return hotkeyChainConfig?.chains[id]?.actions[0]?.selector === "#user";
  }, key);
  await editor.close();
}

async function checkAnnotations(page, run) {
  await page.setContent(`<!doctype html><style>body{margin:0;height:300vh}a{display:block;width:240px;height:80px;font-size:18px}</style>
    <a href="#clicked">Alpha beta ALPHA a+b</a><div contenteditable>Alpha</div><textarea>Alpha</textarea>
    <mark data-hc-highlight>Original</mark>`);
  const link = page.locator("a");
  const node = await link.evaluateHandle(el => {
    CSS.highlights.set("site", new Highlight());
    return el.firstChild;
  });
  const highlight = text => run("highlight_text", {text});
  assert.equal((await highlight("alpha, Beta，ALPHA\na+b")).output, "4");
  assert.ok(await node.evaluate(n => n.isConnected));
  assert.deepEqual(await page.evaluate(() => [...CSS.highlights.values()].map(h => h.size).sort()), [0, 1, 1, 2]);
  assert.equal(await link.evaluate(el => {
    const name = [...CSS.highlights.keys()].find(key => key !== "site");
    return getComputedStyle(el, "::highlight(" + name + ")").backgroundColor;
  }), "rgb(254, 240, 138)");
  assert.equal((await highlight("alpha,beta,a+b")).output, "0");
  assert.deepEqual(await page.evaluate(() => [...CSS.highlights.keys()]), ["site"]);
  assert.equal(await page.locator("mark").textContent(), "Original");
  await node.dispose();

  const inspector = page.locator("#hotkey-chain-inspector-root");
  for (const type of ["measure_element", "inspect_font"]) {
    const pending = run(type, {noCopy: true});
    await inspector.waitFor();
    await page.mouse.move(50, 35);
    await page.mouse.click(50, 35);
    const result = await pending;
    if (type === "measure_element") assert.equal(result.output, "240x80px (x:0, y:0)");
    else assert.match(result.output, /Size: 18px/);
    assert.equal(await page.evaluate(() => location.hash), "");
    assert.equal(await inspector.count(), 0);
  }
  const cancelled = run("measure_element");
  await inspector.waitFor();
  await page.keyboard.press("Escape");
  assert.equal((await cancelled).stop, true);
  assert.equal(await inspector.count(), 0);

  await run("toggle_page_draw");
  const canvas = page.locator("#hotkey-chain-draw-host canvas");
  const ink = () => canvas.evaluate(el => {
    const scale = el.width / innerWidth;
    return el.getContext("2d").getImageData(100 * scale, 160 * scale, 1, 1).data[3];
  });
  await page.mouse.move(60, 160);
  await page.mouse.down();
  await page.mouse.move(140, 160, {steps: 5});
  await page.mouse.up();
  assert.ok(await ink());
  const size = page.viewportSize();
  await page.setViewportSize({width: 640, height: 460});
  await page.waitForFunction(() => document.querySelector("#hotkey-chain-draw-host").shadowRoot.querySelector("canvas").clientWidth === innerWidth);
  assert.ok(await ink());
  await page.keyboard.press("Control+z");
  assert.equal(await ink(), 0);
  await page.keyboard.press("Escape");
  assert.equal(await canvas.count(), 0);
  await page.setViewportSize(size);
}

async function checkReading(page, run, worker, tab) {
  const zoom = () => worker.evaluate(id => chrome.tabs.getZoom(id), tab.id);
  const initial = await zoom();
  await run("zoom_in");
  assert.ok(await zoom() > initial);
  await run("zoom_reset");
  assert.equal(await zoom(), initial);

  await page.setContent(`<!doctype html><style>html{scroll-behavior:smooth}body{height:500vh}</style>
    <article>Reading comfortably with short sentences.
      <button><span>Skip button</span></button><code>Skip code</code><input></article>`);
  await page.emulateMedia({reducedMotion: "reduce"});
  const y = () => page.evaluate(() => document.scrollingElement.scrollTop);
  await run("scroll_page_down");
  assert.ok(await y() > 0);
  await run("scroll_page_up");
  assert.equal(await y(), 0);
  await run("scroll_to_bottom");
  assert.ok(await y() > 1000);
  assert.equal((await run("toggle_auto_scroll")).output, "stopped");
  await run("scroll_to_top");
  const started = Date.now();
  await run("toggle_auto_scroll", {speed: "slow"});
  await page.waitForTimeout(1000);
  await page.keyboard.press("Escape");
  const distance = await y();
  assert.ok(Math.abs(distance - (Date.now() - started) * 0.04) < 12, "Slow scroll distance: " + distance);
  await page.waitForTimeout(150);
  assert.equal(await y(), distance);
  await run("toggle_auto_scroll");
  await run("scroll_to_top");
  await page.waitForTimeout(160);
  assert.equal(await y(), 0);
  await page.emulateMedia({reducedMotion: "no-preference"});

  const article = page.locator("article");
  const original = await article.innerHTML();
  const first = await article.evaluateHandle(el => el.firstChild);
  await run("toggle_bionic_reading");
  assert.ok(await article.locator("b").count() > 0);
  assert.equal(await article.locator("button b, code b").count(), 0);
  await run("toggle_bionic_reading");
  assert.equal(await article.innerHTML(), original);
  assert.ok(await first.evaluate(node => node.isConnected));
  await first.dispose();
  await article.locator("input").focus();
  await run("speed_read_rsvp", {wpm: 150});
  const dialog = page.locator("#hotkey-chain-rsvp-host dialog");
  await dialog.waitFor();
  await page.keyboard.press("Space");
  assert.equal(await dialog.locator("button").first().innerText(), "▶");
  await page.keyboard.press("ArrowUp");
  assert.match(await dialog.innerText(), /200 WPM/);
  await page.keyboard.press("Escape");
  await dialog.waitFor({state: "detached"});
  assert.equal(await page.evaluate(() => document.activeElement.tagName), "INPUT");
  await run("toggle_reading_ruler");
  const ruler = page.locator("#hotkey-chain-ruler-host");
  await ruler.waitFor();
  const band = ruler.locator("div").first();
  const height = () => band.evaluate(el => el.style.height);
  const originalHeight = await height();
  await page.keyboard.press("=");
  assert.equal(await height(), originalHeight);
  await article.locator("input").blur();
  await page.keyboard.press("=");
  assert.notEqual(await height(), originalHeight);
  await page.keyboard.press("Escape");
  await ruler.waitFor({state: "detached"});
}

async function check(context, worker) {
  const page = await context.newPage();
  await page.goto("https://example.org/before");
  await page.goto("https://example.org/native");
  await page.bringToFront();
  const tab = await worker.evaluate(async () => (await chrome.tabs.query({url: "https://example.org/native"}))[0]);
  const run = (type, params = {}) => worker.evaluate(async ({tab, type, params}) => {
    const result = await executeAction(tab, {type, ...params});
    if (result.error) throw new Error(String(result.error));
    return result;
  }, {tab, type, params});

  await run("go_back");
  await page.waitForURL("https://example.org/before");
  await run("go_forward");
  await page.waitForURL(tab.url);
  await Promise.all([page.waitForEvent("load"), run("reload_page", {bypassCache: true})]);
  const opened = context.waitForEvent("page");
  await run("open_url", {url: "example.org/find?q={title}"});
  const destination = await opened;
  await destination.waitForURL("https://example.org/find?q=Reading");
  await destination.close();

  const intercept = route => route.fulfill({contentType: "text/html", body: "<title>Search test</title>"});
  await context.route("**/*", intercept);
  try {
    const resultPage = context.waitForEvent("page");
    const target = await worker.evaluate(async tab => {
      let id;
      const result = await executeAction(tab, {type: "search_selection", preferOutput: true}, {
        lastOutput: "nativeSearchExample", hasFollowingSteps: true, setCurrentTabId: value => { id = value; },
      });
      if (result.error) throw result.error;
      return id;
    }, tab);
    const results = await resultPage;
    await results.waitForURL(/nativeSearchExample/);
    assert.equal(await worker.evaluate(async id => (await chrome.tabs.get(id)).url, target), results.url());
    await results.close();
  } finally {
    await context.unroute("**/*", intercept);
  }

  await checkReading(page, run, worker, tab);
  await page.reload();
  await page.setContent(`<!doctype html><title>Archive test</title>
    <style>body{margin:0;height:245vh;background:blue}footer{position:absolute;bottom:-145vh;height:50px;width:100%;background:red}</style>
    <header style="position:fixed;visibility:visible!important;background:lime;width:100%;height:40px"></header>
    <div style="height:120vh"></div><aside style="position:sticky;top:0!important;height:50px;background:yellow"></aside><footer></footer>`);
  await page.evaluate(() => {
    window.scrollTo(0, 170);
    window.addEventListener("beforeprint", () => window.printStarted = true, {once: true});
  });
  await run("print_page");
  await page.waitForFunction(() => window.printStarted);
  const layout = () => page.evaluate(() => [scrollY, ...["header", "aside"].map(s => document.querySelector(s).style.cssText)]);
  const original = await layout();
  const saved = await worker.evaluate(async tab => {
    const download = chrome.downloads.download;
    const files = [];
    try {
      chrome.downloads.download = async file => files.push(file);
      for (const type of ["capture_screenshot", "save_page_mhtml"]) {
        const result = await executeAction(tab, {type, fullPage: true});
        if (result.error) throw result.error;
      }
    } finally {
      chrome.downloads.download = download;
    }
    const [png, archive] = files;
    const image = await createImageBitmap(await (await fetch(png.url)).blob());
    const ctx = new OffscreenCanvas(image.width, image.height).getContext("2d");
    ctx.drawImage(image, 0, 0);
    const pixel = y => [...ctx.getImageData(10, y, 1, 1).data];
    const colors = [pixel(10), pixel(image.height / 2), pixel(image.height * .65), pixel(image.height - 10)];
    image.close();
    return {colors, height: ctx.canvas.height, filename: archive.filename,
      archived: (await (await fetch(archive.url)).text()).includes("Archive test")};
  }, tab);
  assert.deepEqual(saved.colors, [[0,255,0,255], [255,255,0,255], [0,0,255,255], [255,0,0,255]]);
  assert.deepEqual(await layout(), original);
  assert.equal(saved.height, await page.evaluate(() => document.scrollingElement.scrollHeight));
  assert.match(saved.filename, /\.mhtml$/);
  assert.equal(saved.archived, true);
  await checkArchiveRecovery(worker, tab);
  const interrupted = run("capture_screenshot", {fullPage: true});
  await page.waitForFunction(() => scrollY === 0);
  await page.evaluate(() => window.scrollTo(0, 90));
  const changed = await worker.evaluate(() => t("error_captureChanged"));
  await assert.rejects(interrupted, e => e.message.includes(changed));
  assert.deepEqual(await layout(), original);
  await page.evaluate(() => document.body.style.height = "25000px");
  const limit = await worker.evaluate(() => t("error_fullPageLimit"));
  await assert.rejects(run("capture_screenshot", {fullPage: true}), e => e.message.includes(limit));
  await page.reload();
  await checkPageTools(page, run);
  await page.reload();
  await checkArticle(page, run, worker);
  await page.reload();
  await checkExtractions(page, run, worker);
  await page.reload();
  await checkPageData(page, run);
  await page.reload();
  await checkDomActions(page, run, worker, tab);
  await page.reload();
  await checkAnnotations(page, run);
  await page.reload();

  for (const type of ["bookmark_page", "read_later"]) {
    await run(type);
    await run(type);
  }
  const counts = await worker.evaluate(async url => [
    (await chrome.bookmarks.search({url})).length, (await chrome.readingList.query({url})).length,
  ], tab.url);
  assert.deepEqual(counts, [1, 1]);
  await worker.evaluate(async url => {
    await chrome.history.addUrl({ url });
    await chrome.history.addUrl({ url: url + "-other" });
  }, tab.url);
  await run("delete_url_from_history");
  const visits = await worker.evaluate(async url => Promise.all([url, url + "-other"].map(async address =>
    (await chrome.history.getVisits({ url: address })).length > 0)), tab.url);
  assert.deepEqual(visits, [false, true]);

  for (const name of ["images", "javascript", "popups"]) {
    const setting = () => worker.evaluate(async ({ name, url }) =>
      (await chrome.contentSettings[name].get({ primaryUrl: url })).setting, { name, url: tab.url });
    const original = await setting();
    const first = await run("toggle_site_" + name);
    assert.notEqual(await setting(), original);
    assert.equal(await setting(), first.output);
    await run("toggle_site_" + name);
    assert.equal(await setting(), original);
  }
  await page.setContent(`
    <main><h1>Heading</h1><a href="/doc">Guide</a><a href="/doc">Guide</a></main>
    <img src="/fallback.png" srcset="/actual.png 1x"><img src="/actual.png">
    <input id="field"><button>Start</button>
  `);
  assert.equal((await run("extract_all_links", { noCopy: true })).output, "[Guide](https://example.org/doc)");
  assert.equal((await run("extract_all_images", { noCopy: true })).output, "https://example.org/actual.png");
  assert.equal((await run("extract_selector", { selector: "h1", noCopy: true })).output, "Heading");
  assert.equal(await worker.evaluate(async () => (await chrome.runtime.getContexts({ contextTypes: ["OFFSCREEN_DOCUMENT"] })).length), 0);
  await run("fill_input", { selector: "#field", text: "Filled" });
  assert.equal(await page.locator("#field").inputValue(), "Filled");
  await page.locator("button").evaluate(button => button.onclick = () => { button.textContent = "Done"; });
  await run("click_element", { textMatch: "Start" });
  assert.equal(await page.locator("button").innerText(), "Done");
  const invalidSelector = await worker.evaluate(() => t("content_invalidSelector"));
  await assert.rejects(run("extract_selector", { selector: "[", noCopy: true }), e => e.message.includes(invalidSelector));

  const playbackFailed = await worker.evaluate(() => t("content_playbackFailed"));
  await page.evaluate(() => {
    const broken = document.createElement("audio");
    broken.src = "data:audio/wav,invalid";
    document.body.append(broken);
  });
  await assert.rejects(run("media_play"), e => e.message.includes(playbackFailed));
  await page.evaluate(() => {
    const canvas = document.createElement("canvas");
    const video = document.createElement("video");
    video.muted = true;
    video.srcObject = canvas.captureStream();
    document.body.append(video);
    canvas.getContext("2d").fillRect(0, 0, 20, 20);
  });
  const video = page.locator("video");
  await run("media_play");
  await run("media_play");
  assert.equal(await video.evaluate(el => el.paused), false);
  await page.evaluate(() => document.body.prepend(document.createElement("video")));
  const frame = await worker.evaluate(async id => {
    const result = await sendToContent(id, { action: "capture_video_frame" });
    return result.output?.startsWith("data:image/png;base64,");
  }, tab.id);
  assert.equal(frame, true);
  await page.locator("video").first().evaluate(el => el.remove());
  await run("media_play_pause");
  assert.equal(await video.evaluate(el => el.paused), true);
  await run("media_play_pause");
  assert.equal(await video.evaluate(el => el.paused), false);
  await page.evaluate(() => {
    const video = document.querySelector("video");
    video.srcObject.getTracks().forEach(track => track.stop());
    video.srcObject = null;
    document.querySelector("audio").playbackRate = 0.25;
    video.playbackRate = 1.5;
  });
  const rates = () => page.locator("audio, video").evaluateAll(items => items.map(item => item.playbackRate));
  await run("media_speed_down");
  assert.deepEqual(await rates(), [0.25, 1.25]);
  await run("media_speed_up");
  assert.deepEqual(await rates(), [0.5, 1.5]);
  await run("media_speed_reset");
  assert.deepEqual(await rates(), [1, 1]);
  await page.evaluate(() => {
    document.querySelector("video").remove();
    document.querySelector("audio").remove();
  });

  await context.setOffline(true);
  const translated = context.waitForEvent("page");
  const translationUrl = await worker.evaluate(async tab => {
    let url;
    const capture = details => { if (details.frameId === 0) url = details.url; };
    chrome.webNavigation.onBeforeNavigate.addListener(capture, { url: [{ hostEquals: "translate.google.com" }] });
    try {
      let target;
      const result = await executeAction(tab, { type: "translate_page", targetLang: "zh_TW" }, {
        setCurrentTabId: id => { target = id; },
      });
      if (result.error) throw result.error;
      const created = await chrome.tabs.get(target);
      return url || created.pendingUrl || created.url;
    } finally {
      chrome.webNavigation.onBeforeNavigate.removeListener(capture);
    }
  }, tab);
  await (await translated).close();
  await context.setOffline(false);
  const translation = new URL(translationUrl);
  assert.equal(translation.origin, "https://translate.google.com");
  assert.equal(translation.pathname, "/translate");
  assert.equal(translation.searchParams.get("tl"), "zh-TW");
  assert.equal(translation.searchParams.get("u"), tab.url);

  for (const answer of ["accept", "dismiss"]) {
    const dialog = page.waitForEvent("dialog");
    const result = run("confirm", { text: "Continue?" });
    const prompt = await dialog;
    assert.equal(prompt.type(), "confirm");
    assert.equal(prompt.message(), "Continue?");
    await prompt[answer]();
    if (answer === "accept") assert.equal((await result).output, "Continue?");
    else assert.equal((await result).stop, true);
  }
  const openedPrompt = context.waitForEvent("page");
  const privateResult = run("confirm", { text: "Continue?", privateConfirm: true });
  const privatePrompt = await openedPrompt;
  await privatePrompt.locator("#promptCancel").click();
  assert.equal((await privateResult).stop, true);
  for (const accept of [true, false]) {
    const opened = context.waitForEvent("page");
    const result = run("prompt_input", {text: "Input", defaultValue: "initial"});
    const dialog = await opened;
    const input = dialog.locator("#promptValue");
    await dialog.locator("#promptControls:enabled").waitFor();
    assert.equal(await input.inputValue(), "initial");
    await input.fill("");
    const closed = dialog.waitForEvent("close");
    await dialog.keyboard.down(accept ? "Enter" : "Escape").catch(error => {
      if (!dialog.isClosed()) throw error;
    });
    await closed;
    const response = await result;
    if (accept) assert.equal(response.output, "");
    else assert.equal(response.stop, true);
  }

  const state = () => worker.evaluate(async id => (await chrome.windows.get(id)).state, tab.windowId);
  await run("toggle_fullscreen");
  assert.equal(await state(), "fullscreen");
  await run("toggle_fullscreen");
  assert.notEqual(await state(), "fullscreen");

  const id = await worker.evaluate(() => chrome.runtime.id);
  for (const command of ["open_details", "show_extension_info"]) {
    const opened = context.waitForEvent("page");
    await worker.evaluate(({ id, command }) => executeExtensionCommand(id, command), { id, command });
    const details = await opened;
    await details.waitForURL("chrome://extensions/?id=" + id);
    await details.close();
  }
  for (const type of ["duplicate_tab", "duplicate_tab_to_new_window"]) {
    const opened = context.waitForEvent("page");
    const copy = await worker.evaluate(async ({ tab, type }) => {
      let target;
      const result = await executeAction(tab, { type }, { setCurrentTabId: id => { target = id; } });
      if (result.error) throw result.error;
      return chrome.tabs.get(target);
    }, { tab, type });
    assert.notEqual(copy.id, tab.id);
    assert.equal(copy.windowId === tab.windowId, type === "duplicate_tab");
    const duplicate = await opened;
    await duplicate.waitForURL(tab.url);
    await duplicate.goBack();
    assert.equal(duplicate.url(), "https://example.org/before");
    await duplicate.goForward();
    assert.equal(duplicate.url(), tab.url);
    assert.equal(page.url(), tab.url);
    await duplicate.close();
  }
  for (const key of Object.keys(await worker.evaluate(() => BROWSER_PAGES))) {
    const url = await worker.evaluate(({ key, tabUrl }) => browserPageUrl(key, tabUrl), { key, tabUrl: tab.url });
    const opened = context.waitForEvent("page");
    await run("open_browser_page", { page: key });
    const destination = await opened;
    await destination.waitForURL(url);
    await page.bringToFront();
    const target = await worker.evaluate(async ({ tab, key }) => {
      let id;
      const result = await executeAction(tab, { type: "open_browser_page", page: key }, { setCurrentTabId: value => { id = value; } });
      if (result.error) throw result.error;
      return chrome.tabs.get(id);
    }, { tab, key });
    assert.equal(target.active, true);
    assert.equal(target.url, url);
    assert.equal(context.pages().filter(p => p.url() === url).length, 1);
    await destination.close();
  }

  // Non-web tabs must fail cleanly for site-scoped actions and open generic site settings.
  const nonWebErrors = await worker.evaluate(async () => {
    const nonWeb = { id: 999999, url: "chrome://settings/", windowId: 1 };
    const out = {};
    for (const type of ["clear_site_data", "delete_url_from_history", "toggle_site_javascript"]) {
      out[type] = Boolean((await executeAction(nonWeb, { type })).error);
    }
    return out;
  });
  assert.deepEqual(nonWebErrors, {
    clear_site_data: true,
    delete_url_from_history: true,
    toggle_site_javascript: true,
  });

  const genericSiteSettingsOpened = context.waitForEvent("page");
  await worker.evaluate(async (windowId) => {
    const result = await executeAction({ id: 999999, url: "chrome://settings/", windowId }, { type: "open_browser_page", page: "site_settings" });
    if (result.error) throw new Error(String(result.error));
  }, tab.windowId);
  const genericSiteSettings = await genericSiteSettingsOpened;
  await genericSiteSettings.waitForURL("chrome://settings/content");
  await genericSiteSettings.close();

  // Remove route interception so Chromium enables its normal HTTP cache for the isolation check.
  await context.unroute("https://example.org/**");
  // Origin-scoped clear_site_data must purge origin A's HTTP cache, cookies, and storage without touching origin B.
  let reqA = 0, reqB = 0;
  const serverA = http.createServer((req, res) => {
    if (req.url === "/data.txt") {
      res.writeHead(200, { "Content-Type": "text/plain", "Cache-Control": "public, max-age=3600" });
      res.end("A-" + (++reqA));
      return;
    }
    res.writeHead(200, { "Content-Type": "text/html", "Set-Cookie": "sid=A1; Path=/" });
    res.end("<title>A</title><script>localStorage.setItem('k','A');</script>");
  });
  const serverB = http.createServer((req, res) => {
    if (req.url === "/data.txt") {
      res.writeHead(200, { "Content-Type": "text/plain", "Cache-Control": "public, max-age=3600" });
      res.end("B-" + (++reqB));
      return;
    }
    res.writeHead(200, { "Content-Type": "text/html", "Set-Cookie": "sid=B1; Path=/" });
    res.end("<title>B</title><script>localStorage.setItem('k','B');</script>");
  });
  await new Promise(r => serverA.listen(0, "127.0.0.1", r));
  await new Promise(r => serverB.listen(0, "127.0.0.1", r));
  try {
    const urlA = `http://127.0.0.1:${serverA.address().port}/`;
    const urlB = `http://localhost:${serverB.address().port}/`;
    const pageA = await context.newPage();
    const pageB = await context.newPage();
    await pageA.goto(urlA);
    await pageB.goto(urlB);
    assert.equal(await pageA.evaluate(() => fetch("/data.txt").then(r => r.text())), "A-1");
    assert.equal(await pageA.evaluate(() => fetch("/data.txt").then(r => r.text())), "A-1");
    assert.equal(await pageB.evaluate(() => fetch("/data.txt").then(r => r.text())), "B-1");
    assert.equal(await pageB.evaluate(() => fetch("/data.txt").then(r => r.text())), "B-1");
    const tabA = await worker.evaluate(async url => (await chrome.tabs.query({ url }))[0], urlA);
    const clearRes = await worker.evaluate(async t => executeAction(t, { type: "clear_site_data" }), tabA);
    assert.equal(clearRes.error, undefined);
    assert.equal(await pageA.evaluate(() => fetch("/data.txt").then(r => r.text())), "A-2");
    assert.equal(await pageB.evaluate(() => fetch("/data.txt").then(r => r.text())), "B-1");
    assert.equal(await pageA.evaluate(() => localStorage.getItem("k")), null);
    assert.equal(await pageB.evaluate(() => localStorage.getItem("k")), "B");
    assert.equal(await pageA.evaluate(() => document.cookie), "");
    assert.equal(await pageB.evaluate(() => document.cookie), "sid=B1");
    await pageA.close();
    await pageB.close();
  } finally {
    serverA.close();
    serverB.close();
  }
  const handoff = await worker.evaluate(async tab => {
    const allowed = await chrome.extension.isAllowedIncognitoAccess();
    let target;
    const result = await executeAction(tab, { type: "open_incognito_window" }, {
      hasFollowingSteps: true, setCurrentTabId: id => { target = id; },
    });
    return { allowed, targeted: target != null, stopped: !!result.stop, error: !!result.error };
  }, tab);
  assert.equal(handoff.targeted, handoff.allowed);
  assert.equal(handoff.stopped, !handoff.allowed);
  assert.equal(handoff.error, !handoff.allowed);
  const options = await context.newPage();
  await options.goto(new URL("options.html", worker.url()).href);
  await options.waitForFunction(() => configLoaded);
  const selection = await options.evaluate(async () => {
    const row = document.createElement("div");
    const action = {type: "execute_command", extensionId: "first", command: "uninstall_extension"};
    const original = chrome.management.getAll;
    const save = saveConfig;
    let saved;
    try {
      chrome.management.getAll = async () => [
        {id: "first", name: "First", version: "1", type: "extension", enabled: true, mayDisable: true},
        {id: "second", name: "Second", version: "1", type: "extension", enabled: false, mayEnable: true},
      ];
      saveConfig = () => { saved = {...action}; };
      currentConfig.chains.testManagement = {actions: [action]};
      row.className = "action-config";
      row.innerHTML = generateActionSpecificControls("testManagement", 0, action);
      document.body.append(row);
      await initializeExtensionSelectors(row);
      const target = row.querySelector(".command-extension-selector");
      const commands = row.querySelector(".command-selector");
      const before = commands.value;
      target.value = "second";
      target.dispatchEvent(new Event("change"));
      const after = {before, saved, selected: commands.value, ids: Array.from(commands.options, o => o.value)};
      target.value = chrome.runtime.id;
      target.dispatchEvent(new Event("change"));
      after.own = Array.from(commands.options, o => o.value).includes("execute_default_chain");
      return after;
    } finally {
      row.remove();
      delete currentConfig.chains.testManagement;
      chrome.management.getAll = original;
      saveConfig = save;
    }
  });
  assert.deepEqual(selection, {before: "uninstall_extension", saved: {type: "execute_command", extensionId: "second", command: ""},
    selected: "", ids: ["", "toggle_enabled", "open_details"], own: true});
  const defaults = await options.evaluate(() => {
    const first = createAction("speak_text");
    const next = createAction("speak_text", 1);
    const selection = createAction("speak_selection");
    const translation = createAction("translate_page");
    return [first.text, next.text, first.lang, first.rate, selection.preferOutput, translation.targetLang];
  });
  assert.deepEqual(defaults, ["{title}", "{output}", "auto", 1, true, "auto"]);
  assert.equal(await options.evaluate(() => {
    const form = document.createElement("div");
    form.innerHTML = generateActionSpecificControls("test", 0, {type: "capture_screenshot"});
    form.querySelector("label span").click();
    return form.querySelector('[data-param="fullPage"]').checked;
  }), true);
  assert.deepEqual(await options.evaluate(() => {
    const form = document.createElement("div");
    form.innerHTML = generateActionSpecificControls("test", 0, {type: "resize_window", width: 100, height: 9999})
      + generateActionSpecificControls("test", 1, {type: "tile_window", position: "unknown"});
    return [...form.querySelectorAll("[data-param]")].map(field => field.value);
  }), ["320", "2160", "right"]);
  assert.deepEqual(await options.evaluate(() => {
    return ["copy_url", "copy_text_fragment", "copy_as_markdown", "show_qrcode", "search_selection", "reload_page"].map(type => {
      const form = document.createElement("div");
      form.innerHTML = generateActionSpecificControls("test", 0, {type});
      const field = form.querySelector("input[type=checkbox]");
      field.closest("label").querySelector("span").click();
      return field.checked && field.dataset.param;
    });
  }), ["stripTracking", "stripTracking", "stripTracking", "stripTracking", "preferOutput", "bypassCache"]);
  assert.deepEqual(await options.evaluate(() => {
    const form = document.createElement("div");
    form.innerHTML = generateActionSpecificControls("test", 0, {type: "toggle_auto_scroll", speed: "bad"})
      + generateActionSpecificControls("test", 1, {type: "speed_read_rsvp", wpm: 9999});
    return [...form.querySelectorAll("[data-param]")].map(field => field.value);
  }), ["medium", "1000"]);
  const keywords = "first\nsecond & <third>";
  assert.equal(await options.evaluate(text => {
    const form = document.createElement("div");
    form.innerHTML = generateActionSpecificControls("test", 0, {type: "highlight_text", text});
    return form.querySelector("textarea").value;
  }, keywords), keywords);
  const aiForms = await options.evaluate(() => {
    const cases = [
      ["ai_summarize", "summaryLang", "format", "bullets"],
      ["ai_explain", "explainLang", "style", "technical"],
      ["ai_translate", "targetLang", "style", "literal"],
    ];
    return cases.map(([type, lang, style, choice]) => {
      const action = { ...createAction(type), [lang]: "ja", [style]: choice, noCopy: true };
      const form = document.createElement("div");
      form.innerHTML = generateActionSpecificControls("test", 0, action);
      const controls = [...form.querySelectorAll("[data-param]")];
      if (controls.length !== 3 || !form.textContent.includes(t("hint_actionLangOverrides"))) return false;
      if (!form.textContent.includes(t("hint_aiRequirement"))) return false;
      return controls.every(field => action[field.dataset.param] === (field.type === "checkbox" ? field.checked : field.value));
    });
  });
  assert.deepEqual(aiForms, [true, true, true]);
  const ai = await worker.evaluate(async id => {
    const { sw, isolated, main } = await probeAiContexts(id);
    return { sw, isolated, main };
  }, tab.id);
  console.log("Chrome Prompt API availability", ai);
  if (ai.sw === "unavailable") {
    const rejection = await worker.evaluate(async id => {
      try {
        await queryPromptAI("Summarize this test.", "", id);
      } catch (error) {
        return error.message === t("ai_notSupported");
      }
      return false;
    }, tab.id);
    assert.equal(rejection, true);
  }
  await options.close();
  console.log("Media playback and speed, speech defaults, translation, browser pages, tab actions, bookmarks, site settings and privacy checks passed");
}

async function checkDock(context, worker) {
  const page = await context.newPage();
  await page.goto("https://example.org/dock");
  await page.bringToFront();
  const save = (enabled, name) => worker.evaluate(async ({ enabled, name }) => {
    const actions = [{ type: "wait", delay: 1000 }, { type: "if_output_matches", pattern: "required" }];
    await chrome.storage.local.set({ hotkeyChainConfig: {
      chains: { probe: { name, pinToDock: true, actions } }, defaultChain: "probe",
      chainOrder: ["probe"], dock: { enabled, mode: "expanded", showLabels: true },
    } });
  }, { enabled, name });
  const dock = page.locator("#hotkey-chain-floating-dock-root");
  await save(true, "Probe");
  await dock.getByRole("button", { name: "Probe", exact: true }).press("Enter");
  await dock.locator(".is-running").waitFor();
  await save(true, "Updated");
  await dock.getByRole("button", { name: "Updated", exact: true }).waitFor();
  const toast = dock.locator(".hc-toast:not([hidden])");
  await toast.waitFor();
  assert.equal(await toast.innerText(), await worker.evaluate(() => t("history_status_stopped", "Ended early")));
  assert.equal(await dock.locator(".is-running").count(), 0);
  await save(false, "Updated");
  await dock.waitFor({ state: "detached" });
  await save(true, "Restored");
  await dock.getByRole("button", { name: "Restored", exact: true }).waitFor();
  await page.close();
  console.log("Dock live updates and early stop verified");
}

async function checkPanelRun(context, worker) {
  await worker.evaluate(async () => {
    const probe = { name: "Panel probe", pinToMenu: true, actions: [{ type: "wait", delay: 1200 }] };
    await chrome.storage.local.set({
      hotkeyChainConfig: { chains: { probe }, chainOrder: ["probe"], defaultChain: "probe" },
      hotkeyChainRunHistory: [],
    });
  });
  const panel = await context.newPage();
  await panel.goto(new URL("sidepanel.html", worker.url()).href);
  const pin = panel.locator(".quick-pin-tile");
  const row = panel.locator("#chainsList .btn-run");
  await pin.click();
  assert.equal(await row.getAttribute("aria-busy"), "true");
  await row.press("Enter");
  await panel.locator("#searchInput").fill("Panel");
  await panel.locator("#searchInput").fill("");
  assert.equal(await pin.getAttribute("aria-busy"), "true");
  await panel.locator("#chainsList .btn-run:not(.is-running)").waitFor();
  assert.equal(await panel.locator(".quick-pin-tile.is-running").count(), 0);
  assert.deepEqual(await worker.evaluate(async () => {
    await runHistoryWriteQueue;
    const { hotkeyChainRunHistory } = await chrome.storage.local.get("hotkeyChainRunHistory");
    return [foregroundRuns.size, hotkeyChainRunHistory.length];
  }), [0, 1]);
  await panel.close();
  console.log("Panel duplicate launch prevention and search refresh verified");
}

async function checkTemplates(context, worker) {
  const page = await context.newPage();
  await page.goto(new URL("options.html", worker.url()).href);
  await page.waitForFunction(() => configLoaded);
  const cards = page.locator("#templateCardsContainer .template-card");
  assert.equal(await cards.count(), 0);
  await page.locator("#templateBtn").click();
  const search = page.locator("#templateSearchInput");
  await search.waitFor();
  await search.fill("  AI_summarize   " + await page.evaluate(() => t("actionName_speak_text")));
  const key = "pipelineSummarySpeak";
  assert.equal(await cards.count(), 1);
  assert.equal(await cards.getAttribute("data-template-key"), key);
  assert.equal(await cards.locator(".template-flow-pill").count(), 3);
  await cards.locator(".template-add-btn").click();
  await page.locator("#templateGalleryModal").waitFor({ state: "hidden" });
  const config = () => worker.evaluate(async () => (await chrome.storage.local.get("hotkeyChainConfig")).hotkeyChainConfig);
  const first = await config();
  const [main, next] = first.chainOrder;
  assert.equal(first.chains[main].nextChainKey, next);
  assert.equal(first.chains[next].actions[0].type, "speak_text");

  const panel = await context.newPage();
  await panel.goto(new URL("sidepanel.html", worker.url()).href);
  await panel.locator("#tabTemplates").click();
  await panel.locator("#searchInput").fill("if_has_selection translate_page");
  const add = panel.locator("#templatesList .btn-add-template");
  await add.waitFor();
  await add.evaluate(button => { button.click(); button.click(); });
  await panel.locator('#tabMyChains[aria-selected="true"]').waitFor();
  const second = await config();
  assert.equal(second.chainOrder.length, first.chainOrder.length + 2);
  assert.equal(second.chains[second.chainOrder[0]].actions[0].elseChainKey, second.chainOrder[1]);
  await panel.close();
  await page.bringToFront();
  await page.locator("#templateBtn").click();
  await search.fill("pipelineSummarySpeak");
  await cards.locator(".template-customize-btn").click();
  await page.waitForFunction(() => editingChainId && editingChainId === currentConfig.chainOrder[0]);
  const last = await config();
  assert.equal(last.chains[last.chainOrder[0]].nextChainKey, last.chainOrder[1]);
  assert.deepEqual(last.chainOrder.slice(2), second.chainOrder);
  await page.close();
  console.log("Template gallery search, companion links, one-click add and customize verified");
}

async function checkChainEdits(context, worker) {
  const url = new URL("options.html", worker.url()).href;
  const page = await context.newPage();
  await page.goto(url);
  await page.locator("#addChainBtn").click();
  const input = page.locator("#chainNameInput");
  await input.waitFor();
  const key = await page.evaluate(() => editingChainId);
  assert.ok(key);
  assert.equal(await input.evaluate(el => el.selectionEnd - el.selectionStart), (await input.inputValue()).length);
  await input.fill("   ");
  await page.locator("#backBtn").click();
  const card = page.locator('.chain-card[data-chain-key="' + key + '"]');
  await card.waitFor();
  const fallback = await page.evaluate(key => displayNameOf(key), key);
  assert.ok(fallback.trim());
  assert.equal(await card.locator(".chain-title").textContent(), fallback);

  const editor = await context.newPage();
  await editor.goto(url + "?edit=" + key);
  await editor.locator("#chainNameInput").waitFor();
  await page.bringToFront();
  await card.locator(".edit-chain-btn").click();
  await input.fill("  Cross page rename  ");
  await page.locator("#backBtn").click();
  await editor.waitForFunction(() => document.querySelector("#chainNameInput").value === "Cross page rename");
  await card.locator(".duplicate-chain-btn").click();
  await page.waitForFunction(key => currentConfig.chains[currentConfig.chainOrder[1]].name.startsWith("Cross page rename") &&
    currentConfig.chainOrder[0] === key, key);
  page.once("dialog", dialog => dialog.accept());
  await card.locator(".delete-chain-btn").click();
  await editor.waitForFunction(key => !editingChainId && !Object.hasOwn(currentConfig.chains, key), key);
  await page.locator(".toast.show .toast-action-btn").last().click();
  await card.waitFor();
  await editor.waitForFunction(key => currentConfig.chains[key]?.name === "Cross page rename", key);
  await editor.close();
  await page.close();
  console.log("New chain selection, unnamed labels, cross-page rename, duplicate, delete and undo verified");
}

async function checkStepEdits(context, worker) {
  await worker.evaluate(() => chrome.storage.local.set({
    hotkeyChainConfig: {
      chains: {
        first: { name: "Steps", actions: [
          { type: "if_output_matches", pattern: "stop", delay: 0 },
          { type: "wait", delay: 10 }, { type: "wait", delay: 20 },
        ] },
        other: { name: "Other", actions: [] },
      },
      chainOrder: ["first", "other"], defaultChain: "first",
    },
    hotkeyChainRunHistory: [],
  }));
  const page = await context.newPage();
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.setViewportSize({ width: 1280, height: 1050 });
  await page.goto(new URL("options.html?edit=first", worker.url()).href);
  const rows = page.locator("#chainEditConfig .action-config");
  const delays = () => rows.locator(".action-delay-input").evaluateAll(inputs => inputs.map(el => Number(el.value)));
  const stored = () => worker.evaluate(async () => (await chrome.storage.local.get("hotkeyChainConfig")).hotkeyChainConfig.chains);
  await rows.last().scrollIntoViewIfNeeded();
  const grip = await rows.first().locator(".drag-handle").boundingBox();
  const target = await rows.last().boundingBox();
  await page.mouse.move(grip.x + grip.width / 2, grip.y + grip.height / 2);
  await page.mouse.down();
  await page.mouse.move(grip.x + 30, grip.y + 12, { steps: 5 });
  await page.locator("#chainEditConfig .sortable-ghost").waitFor({ state: "attached" });
  await page.mouse.move(target.x + 50, target.y + target.height - 9);
  await page.mouse.move(target.x + 50, target.y + target.height - 3);
  await page.mouse.up();
  assert.deepEqual(await delays(), [10, 20, 0]);
  await rows.last().locator(".move-action-up-btn").press("Enter");
  assert.deepEqual(await delays(), [10, 0, 20]);
  await page.locator("#testChainBtn").click();
  const run = await worker.evaluate(async () => {
    for (let i = 0; i < 100; i++) {
      const { hotkeyChainRunHistory } = await chrome.storage.local.get("hotkeyChainRunHistory");
      if (hotkeyChainRunHistory.length) return hotkeyChainRunHistory[0];
      await new Promise(resolve => setTimeout(resolve, 30));
    }
    throw Error("Step test did not finish");
  });
  assert.deepEqual(run.steps.map(step => step.type), ["wait", "if_output_matches"]);
  assert.equal(run.status, "stopped");
  await rows.first().locator(".duplicate-action-btn").click();
  await rows.nth(1).locator(".action-delay-input").fill("90");
  assert.deepEqual(await delays(), [10, 90, 0, 20]);
  await rows.nth(1).locator(".remove-action-btn").click();
  assert.deepEqual(await delays(), [10, 0, 20]);
  await page.locator("#backBtn").click();
  await page.locator('.chain-card[data-chain-key="other"] .edit-chain-btn').click();
  await page.locator(".toast.show .toast-action-btn").last().click();
  await page.waitForFunction(() => !saveConfigDirty && !saveConfigInFlight);
  assert.equal(await rows.count(), 0);
  const chains = await stored();
  assert.deepEqual(chains.first.actions.map(step => step.delay), [10, 90, 0, 20]);
  assert.deepEqual(chains.other.actions, []);
  await page.close();
  console.log("Step drag, keyboard move, execution order, copy and undo across editors verified");
}

async function checkPicker(context, worker) {
  const page = await context.newPage();
  await page.goto(new URL("options.html", worker.url()).href);
  await page.locator("#addChainBtn").click();
  const search = page.locator("#actionPickerSearchInput");
  const category = page.locator("#actionPickerCategorySelect");
  const results = page.locator("#actionPickerListContainer .action-picker-item");
  const steps = page.locator("#chainEditConfig .action-config");
  await page.locator("#addActionBtn").click();
  await search.fill("wa");
  await search.press("Enter");
  assert.ok(await search.isVisible());
  await search.fill("ＷＡＩＴ");
  assert.ok(await results.count() > 1);
  await search.press("Enter");
  await steps.first().waitFor();
  assert.equal(await page.evaluate(() => currentConfig.chains[editingChainId].actions[0].type), "wait");

  await page.locator("#addActionBtn").click();
  await category.selectOption("window_mgmt");
  const total = await results.count();
  await search.fill("  375 x 812 ");
  assert.equal(await results.count(), 1);
  assert.equal(await page.locator("#actionPickerResultCount").innerText(), "1 / " + total);
  await search.press("Enter");
  const size = steps.nth(1);
  const width = size.locator('[data-param="width"]');
  const height = size.locator('[data-param="height"]');
  const active = size.locator('.action-preset-chip[aria-pressed="true"]');
  await size.locator('[data-preset-value="375×812"]').click();
  assert.equal(await width.inputValue(), "375");
  assert.equal(await height.inputValue(), "812");
  await width.fill("600");
  assert.equal(await active.count(), 0);
  await width.fill("375");
  assert.equal(await active.getAttribute("data-preset-value"), "375×812");
  await height.fill("9999");
  await height.press("Tab");
  assert.equal(await height.inputValue(), "2160");
  await page.locator("#backBtn").click();
  await page.waitForFunction(() => !saveConfigDirty && !saveConfigInFlight);
  const action = await worker.evaluate(async () => {
    const config = (await chrome.storage.local.get("hotkeyChainConfig")).hotkeyChainConfig;
    return config.chains[config.chainOrder[0]].actions[1];
  });
  assert.deepEqual([action.type, action.width, action.height], ["resize_window", 375, 2160]);
  await page.locator("#actionHelpBtn").click();
  await page.locator('#helpResults button[data-type="extract_file_links"]').click();
  await page.locator("#helpCreate").click();
  await page.waitForFunction(() => editingChainId && currentConfig.chains[editingChainId].actions[0].type === "extract_file_links");
  assert.equal(await steps.nth(1).locator('[data-param="text"]').inputValue(), "{output}");
  await page.close();
  console.log("Picker exact search, category scope, viewport presets and file-link example verified");
}

async function checkRunFeedback(context, worker) {
  await worker.evaluate(async () => {
    const chains = {
      first: { name: "Parent", actions: [{ type: "run_chain", chainKey: "child" }] },
      child: { name: "Nested", actions: [{ type: "wait", delay: 20000 }] },
      other: { name: "Other", actions: [{ type: "wait", delay: 20000 }] },
    };
    await chrome.storage.local.set({ hotkeyChainConfig: { chains, chainOrder: Object.keys(chains), defaultChain: "first" } });
  });
  const page = await context.newPage();
  await page.goto(new URL("options.html?edit=first", worker.url()).href);
  const snapshot = () => page.evaluate(() => chrome.runtime.sendMessage({ action: "getRunProgress" }));
  const test = page.locator("#testChainBtn");
  const stop = page.locator(".live-run button");
  await test.click();
  await page.locator(".live-run strong", { hasText: "Nested" }).waitFor();
  const first = await snapshot();
  await test.click();
  await worker.evaluate(() => { void executeChain("other"); });
  await stop.click();
  const other = page.locator(".live-run strong", { hasText: "Other" });
  await other.waitFor();
  const stale = await page.evaluate(runId => chrome.runtime.sendMessage({ action: "cancelChainRun", runId }), first.runId);
  assert.equal(stale.success, false);
  await page.reload();
  await other.waitFor();
  assert.equal((await snapshot()).runId, stale.progress.runId);
  await stop.click();
  await page.locator(".live-run").waitFor({ state: "detached" });
  assert.equal(await snapshot(), null);
  await page.close();
  console.log("Nested progress, concurrent previews and scoped cancellation verified");
}

async function main() {
  const context = await chromium.launchPersistentContext("", {
    ...(process.env.HC_CHROMIUM_EXECUTABLE ? { executablePath: process.env.HC_CHROMIUM_EXECUTABLE } : { channel: "chromium" }),
    headless: true, locale: "en-US",
    args: ["--disable-extensions-except=" + ext, "--load-extension=" + ext],
  });
  context.setDefaultTimeout(12000);
  const errors = [];
  context.on("page", p => p.on("pageerror", e => errors.push(e.message)));
  try {
    const worker = context.serviceWorkers()[0] || await context.waitForEvent("serviceworker");
    await context.route("https://example.org/**", route => route.request().isNavigationRequest()
      ? route.fulfill({contentType: "text/html", body: "<title>Reading</title>"})
      : route.fulfill({status: 204}));
    await checkNativeBrowserActions(context, worker);
    console.log("Native zoom, new tab and discard verified");
    await checkActionControls(context, worker);
    if (!process.argv.includes("--native-actions-only")) {
      await checkTabGroups(worker);
      await check(context, worker);
      await checkDock(context, worker);
      await checkPanelRun(context, worker);
      await checkTemplates(context, worker);
      await checkChainEdits(context, worker);
      await checkStepEdits(context, worker);
      await checkPicker(context, worker);
      await checkRunFeedback(context, worker);
    }
    assert.deepEqual(errors, []);
  } finally {
    await context.close();
  }
}
main();
