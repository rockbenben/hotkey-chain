// node --test test.mjs
//
// 这个扩展没有构建步骤，也就没有编译器替你发现问题。这里守的全是「不会报错、
// 只会静默失效」的那一类：动作少注册一处就在下拉框里消失或点了没反应，i18n
// 少一个 key 就把源码里硬编码的中文回退文案端给外语用户看。
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import vm from "node:vm";

const read = (file) => readFileSync(new URL(`./${file}`, import.meta.url), "utf8");
const background = read("extension/background.js");
const options = read("extension/options.js");

// 从具名对象字面量里取出 `NAME: "value"` 这样的成对内容
function objectBlock(source, name) {
  const start = source.indexOf(`const ${name} = {`);
  assert.notEqual(start, -1, `源码里找不到 ${name}`);
  const end = source.indexOf("\n};", start);
  return source.slice(start, end);
}
const actionValues = (source) => new Set([...objectBlock(source, "ACTION_TYPES").matchAll(/^\s+\w+:\s*"(\w+)"/gm)].map((m) => m[1]));
const referencedTypes = (block) => new Set([...block.matchAll(/ACTION_TYPES\.(\w+)/g)].map((m) => m[1]));

test("background 和 options 的 ACTION_TYPES 完全一致", () => {
  // 两边各存一份，漂移了不会报错，只会让某个动作在一侧不存在
  const bg = actionValues(background);
  const opt = actionValues(options);
  assert.deepEqual([...bg].sort(), [...opt].sort());
});

test("每种语言的动作说明和示例保留变量、代码及数值", () => {
  const types = [...actionValues(options)].sort();
  const messages = locale => JSON.parse(read(`extension/_locales/${locale}/messages.json`));
  const english = messages("en");
  const literals = text => (text.match(/https:\/\/example\.org\/(?:docs\/\*|search\?q=\{selection\})|\{[a-z]+\}|#next|#search|article \{ line-height: 1\.8 \}|article h2|\{"type":"ping"\}|hotkey-chain|\d+(?:[.,]\d+)?/g) || [])
    .map(value => value.replace(/(\d),(\d)/, "$1.$2")).sort();
  for (const locale of LOCALES) {
    const pack = messages(locale);
    for (const prefix of ["helpPurpose_", "helpExample_"]) {
      assert.deepEqual(Object.keys(pack).filter(key => key.startsWith(prefix)).sort(), types.map(type => prefix + type));
      for (const type of types) {
        const key = prefix + type;
        const text = pack[key].message;
        const reference = english[key].message;
        assert.ok(text.trim(), `${locale} ${key}`);
        if (locale !== "en") assert.notEqual(text, reference, `${locale} ${key}`);
        assert.deepEqual(literals(text), literals(reference), `${locale} ${key}`);
      }
    }
  }
});

test("每个动作都有显示名、分类和后台处理分支", () => {
  const constants = new Set([...objectBlock(options, "ACTION_TYPES").matchAll(/^\s+(\w+):/gm)].map((m) => m[1]));
  const named = referencedTypes(objectBlock(options, "ACTION_NAMES"));
  const categorized = referencedTypes(objectBlock(options, "ACTION_CATEGORIES"));
  const handled = new Set([...background.matchAll(/case ACTION_TYPES\.(\w+):/g)].map((m) => m[1]));

  const missingName = [...constants].filter((c) => !named.has(c));
  const missingCategory = [...constants].filter((c) => !categorized.has(c));
  const missingHandler = [...constants].filter((c) => !handled.has(c));

  assert.deepEqual(missingName, [], "ACTION_NAMES 缺少条目：动作在界面上会显示成原始 id");
  // 不在任何分类里的动作永远不会出现在下拉框里，等于加了个用不到的功能
  assert.deepEqual(missingCategory, [], "ACTION_CATEGORIES 未收录：动作在下拉框里根本选不到");
  assert.deepEqual(missingHandler, [], "executeAction 没有对应 case：动作能选中但点了没反应");
});

// --- 模板规范 ---
const TPL = vm.runInNewContext(read("extension/shortcuts.js") + "\nCHAIN_TEMPLATES_METAS");

test("所有动作链模板具有完备的元数据和合法动作", () => {
  const templateKeys = TPL.map(tpl => tpl.key);
  assert.ok(templateKeys.length >= 25);
  assert.equal(new Set(templateKeys).size, TPL.length, "模板 key 不能重复");
  const validCategories = new Set(["ai", "tabs", "reading", "developer", "privacy", "workflow"]);
  const validActions = actionValues(options);
  for (const tpl of TPL) {
    assert.ok(tpl.key && validCategories.has(tpl.category), tpl.key);
    assert.equal(tpl.actionCount, tpl.build().length, tpl.key);
    for (const chain of [tpl, tpl.companion].filter(Boolean)) {
      assert.ok(EN_KEYS.has(chain.nameKey), chain.nameKey);
      assert.ok(EN_KEYS.has(chain.descKey), chain.descKey);
      const actions = chain.build();
      for (const action of actions) assert.ok(validActions.has(action.type), tpl.key + ": " + action.type);
      if (JSON.stringify([chain, actions]).includes("@companion")) assert.ok(tpl.companion, tpl.key);
    }
  }
  const catNameKeys = [...options.matchAll(/nameKey:\s*"(tmpl_cat_[^"]+)"/g)].map((m) => m[1]);
  for (const cnk of catNameKeys) {
    assert.ok(EN_KEYS.has(cnk), `分类 nameKey ${cnk} 在 en/messages.json 中不存在`);
  }
  assert.ok(templateKeys.includes("mediaPip"), "缺少 mediaPip 画中画模板");
  assert.ok(templateKeys.includes("cleanShareLink"), "缺少 cleanShareLink 净化链接模板");
  assert.ok(templateKeys.includes("downloadFiles"), "缺少 downloadFiles 批量下载文件模板");
  assert.ok(templateKeys.includes("pureReader"), "缺少 pureReader 无图模式模板");
  assert.ok(templateKeys.includes("siteScriptShield"), "缺少 siteScriptShield 脚本防护模板");
  // Prevent zero-config 1:1 single-action mirror templates from creeping back in.
  for (const tpl of TPL) {
    const acts = tpl.build();
    if (acts.length === 1 && !tpl.companion) {
      const extraKeys = Object.keys(acts[0]).filter((k) => k !== "type" && k !== "delay");
      assert.ok(extraKeys.length > 0, `单步模板 ${tpl.key} 无任何预设参数，应直接使用原子动作 ${acts[0].type}`);
    }
  }
});

test("options.html 包含模板库模态框核心元素与无障碍属性", () => {
  const optionsHtml = read("extension/options.html");
  assert.ok(optionsHtml.includes('id="templateGalleryModal"'), "缺少 templateGalleryModal");
  assert.ok(optionsHtml.includes('id="templateSearchInput"'), "缺少 templateSearchInput");
  assert.ok(optionsHtml.includes('id="templateCategoryFilters"'), "缺少 templateCategoryFilters");
  assert.ok(optionsHtml.includes('id="templateCardsContainer"'), "缺少 templateCardsContainer");
});

test("options.html 包含动作选择器模态框核心元素", () => {
  const optionsHtml = read("extension/options.html");
  assert.match(optionsHtml, /<dialog\b[^>]*id="actionPickerModal"/);
  assert.ok(optionsHtml.includes('id="actionPickerSearchInput"'), "缺少 actionPickerSearchInput");
  assert.match(optionsHtml, /<select\b[^>]*id="actionPickerCategorySelect"/);
  assert.ok(optionsHtml.includes('id="actionPickerListContainer"'), "缺少 actionPickerListContainer");
});

test("options.js 包含动作挑选器与快捷键感知相关逻辑", () => {
  assert.ok(options.includes("function openActionPicker("), "缺少 openActionPicker 函数");
  assert.ok(options.includes("function addActionToChain("), "缺少 addActionToChain 函数");
  // 快捷键徽章必须读 Chrome 实际登记的值，不能按槽位猜
  // （原来写死 shortcut_badge_slot1/2/3，用户改过或没分配时显示的是假值）
  assert.ok(options.includes("refreshCommandShortcuts"), "缺少真实快捷键读取");
  assert.ok(options.includes("shortcut_badge_withKey"), "缺少快捷键徽章标识引用");
  assert.ok(read("extension/options.html").includes("empty_cta_templates"), "空状态缺少从模板库挑选引导");
  assert.ok(options.includes("template-customize-btn"), "模板卡片缺少去编辑自定义按钮");
  assert.ok(options.includes("template-add-btn"), "模板卡片缺少快速添加按钮");
  assert.ok(options.includes("toast-action-btn"), "Toast 缺少操作按钮支持");
});

test("background.js 包含工作流流水线与上下文变量传递引擎", () => {
  const bg = read("extension/background.js");
  assert.ok(bg.includes("nextChainKey"), "缺少工作流下一链流水线逻辑 (nextChainKey)");
  assert.ok(bg.includes("fallbackChainKey"), "缺少工作流故障备用分支逻辑 (fallbackChainKey)");
  assert.ok(bg.includes("lastOutput"), "缺少工作流上下文输出缓存逻辑 (lastOutput)");
  assert.ok(bg.includes("last_output") || bg.includes("prev.output"), "模板变量应包含 prev.output / last_output 支持");
});

test("options.html 与 options.js 包含工作流编排配置与卡片感知", () => {
  const optionsHtml = read("extension/options.html");
  assert.ok(optionsHtml.includes('id="chainNextStepSelect"'), "缺少 chainNextStepSelect 下拉框");
  assert.ok(optionsHtml.includes('id="chainFallbackStepSelect"'), "缺少 chainFallbackStepSelect 下拉框");
  assert.ok(optionsHtml.includes('id="chainPassOutputCheck"'), "缺少 chainPassOutputCheck 数据传递开关");
  assert.ok(optionsHtml.includes('id="workflowMiniPipeline"'), "缺少 workflowMiniPipeline 预览容器");

  const optionsJs = read("extension/options.js");
  assert.ok(optionsJs.includes("chainNextStepSelect"), "options.js 缺少下一步工作流控制逻辑");
  assert.ok(optionsJs.includes("workflow-chip"), "主卡片缺少工作流流转徽章");
  assert.ok(optionsJs.includes("renderWorkflowMiniPipeline"), "缺少流水线流程图渲染函数");
});

// --- i18n ---

const LOCALES = readdirSync(new URL("./extension/_locales", import.meta.url));
const localeKeys = (locale) => new Set(Object.keys(JSON.parse(read(`extension/_locales/${locale}/messages.json`))));
const EN_KEYS = localeKeys("en");

test("代码里静态引用的 i18n key 都存在于 en", () => {
  const used = new Set();
  for (const file of ["extension/background.js", "extension/options.js", "extension/content.js", "extension/sidepanel.js", "extension/run-feedback.js", "extension/shortcut-settings.js", "extension/transfer.js"]) {
    // 只取字面量 key；模板字符串拼出来的（cmd_execute_chain_${n} 之类）跳过
    for (const m of read(file).matchAll(/\bt\(\s*"([\w.]+)"/g)) used.add(m[1]);
  }
  for (const htmlFile of ["extension/options.html", "extension/sidepanel.html"]) {
    for (const m of read(htmlFile).matchAll(/data-i18n(?:-[a-z]+)?="([\w.]+)"/g)) used.add(m[1]);
  }
  const missing = [...used].filter((k) => !EN_KEYS.has(k));
  assert.deepEqual(missing, [], "代码用到但 _locales/en 里没有的 key");
});

test("没有无人引用的死 i18n key", () => {
  // 改文案时很容易先写一个 key、用另一个：info_countdown_short 就是这么攒下来的
  // （代码里用的是 info_countdown）。死 key 不会报错，只是让每个语言目录
  // 白背一份文案，也让「key 齐平」这条测试失去意义 —— 齐平只保证数量对得上，
  // 不保证每一份都有人用。
  //
  // 有些 key 是给 manifest 用的（__MSG_extName__ 之类），或被 scripts 里的
  // 词典引用，因此判定范围要覆盖「扩展源文件 + HTML + manifest + scripts」：
  // 任一处出现该 key 字符串即视为在用。
  const used = new Set();
  const scan = (src) => {
    for (const k of EN_KEYS) if (src.includes(k)) used.add(k);
  };
  // 扩展源文件
  for (const name of readdirSync(new URL("./extension", import.meta.url))) {
    if (!name.endsWith(".js")) continue;
    scan(read(`extension/${name}`));
  }
  // 扩展 HTML（data-i18n / data-i18n-placeholder / title 等）
  for (const name of readdirSync(new URL("./extension", import.meta.url))) {
    if (!name.endsWith(".html")) continue;
    scan(read(`extension/${name}`));
  }
  // manifest 通过 __MSG_xxx__ 引用
  for (const m of read("extension/manifest.json").matchAll(/__MSG_([\w.]+)__/g)) used.add(m[1]);

  // scripts/update-*-locales.mjs 的词典里出现也算在用：那些脚本长期保留，
  // 它们记录了各轮文案变更的来源，是仓库的一部分而不是临时代码。
  for (const name of readdirSync(new URL("./scripts", import.meta.url))) {
    if (!name.endsWith(".mjs")) continue;
    scan(read(`scripts/${name}`));
  }

  // 运行时拼出来的 key：源码里只有前缀，没有全名（options.js 里是
  // t(`browserPage_${page}`)）。这类没法用字符串命中，按前缀放行。
  // 改动这些前缀时记得同步下面那条测试。
  for (const prefix of ["browserPage_", "cmd_execute_chain_", "helpPurpose_", "helpExample_"]) {
    for (const k of EN_KEYS) if (k.startsWith(prefix)) used.add(k);
  }

  const dead = [...EN_KEYS].filter((k) => !used.has(k));
  assert.deepEqual(dead, [], `_locales/en 里有无人引用的 key：${dead.join(", ")}`);
});

test("动态拼接的 i18n key 前缀在此登记，且来源说得清", () => {
  // 有些 key 是运行时拼出来的，源码里只有前缀，查不到全名：
  //   options.js   t(`browserPage_${page}`, page)      → 全名确实存在于 en
  //   background.js t(`cmd_execute_chain_${n}`) 再解一层 → 全名不在 en，是
  //                命令描述的 key（cmd_execute_chain_1 等）由别处查
  // 两类都列在这里：漏掉哪一类，死 key 检查就会误报；登记错了则反过来漏检。
  const dynamicPrefixes = ["browserPage_", "cmd_execute_chain_", "helpPurpose_", "helpExample_"];
  const src = ["background.js", "options.js", "content.js", "sidepanel.js", "action-help.js"]
    .map((f) => read(`extension/${f}`))
    .join("\n");
  const en = JSON.parse(read("extension/_locales/en/messages.json"));
  const enKeys = Object.keys(en);

  // 反向：en 里以这些前缀开头的 key，源码里必须真有对应的拼接点
  const found = new Set([...src.matchAll(/t\(\s*`([a-zA-Z_]+)\$\{/g)].map((m) => m[1]));
  for (const prefix of dynamicPrefixes) {
    if (!found.has(prefix)) {
      assert.fail(`登记了动态前缀 ${prefix}，但源码里已经找不到它的拼接点 —— 应当从登记里删掉`);
    }
  }
  for (const key of enKeys) {
    for (const prefix of dynamicPrefixes) {
      if (key.startsWith(prefix)) {
        assert.ok(
          src.includes(prefix) || src.includes(key),
          `${key} 以动态前缀 ${prefix} 开头，但源码里找不到对应的拼接点`,
        );
      }
    }
  }
  // browserPage_* 必须在 en 里有全名（options 直接取用）
  const bp = enKeys.filter((k) => k.startsWith("browserPage_"));
  assert.ok(bp.length > 0, "browserPage_ 前缀在 en 里没有任何对应 key，可能已改名");
});

test("语言目录数量没有意外增减", () => {
  assert.equal(LOCALES.length, 18);
});

// 每种语言单独一条用例，失败时一眼看得出是哪一种
for (const locale of LOCALES) {
  test(`_locales/${locale} 的 key 与 en 齐平`, () => {
    const keys = localeKeys(locale);
    assert.deepEqual([...EN_KEYS].filter((k) => !keys.has(k)), [], `${locale} 缺少的 key（用户会看到源码里的硬编码回退文案）`);
    assert.deepEqual([...keys].filter((k) => !EN_KEYS.has(k)), [], `${locale} 多出的 key（en 没有，多半是拼错或已废弃）`);
  });
}

// --- 版本 ---

test("manifest 与 package.json 版本一致", () => {
  // CI 发布时会拿 tag 去比 manifest；package.json 再和 manifest 对齐，
  // 三者才不会各说各话（商店显示 manifest 的，Release 页显示 tag 的）
  const manifest = JSON.parse(read("extension/manifest.json"));
  const pkg = JSON.parse(read("package.json"));
  assert.equal(manifest.version, pkg.version);
});

// --- Chrome Extension MV3 规范守则 ---

test("每个 JS 源文件都能通过语法解析", () => {
  // 本文件其余用例都是把源码当纯文本正则匹配，语法错误在它们眼里完全隐形：
  // background.js 曾经漏掉一个 }（把新代码插进了 showSystemNotification 内部），
  // 40 条用例全绿，而 service worker 根本解析不了 —— 整个扩展一个功能都不会触发。
  // 所以这里必须真的让解析器读一遍，不能只 grep。
  // 名单从目录里数，不手写：手写过的清单会漏掉新加的文件（theme.js 就是），
  // 而漏掉的那一个恰恰是没人守着的。
  const dir = new URL("./extension/", import.meta.url);
  const files = readdirSync(dir)
    .filter((f) => f.endsWith(".js"))
    .map((f) => "extension/" + f);
  assert.ok(files.length >= 5, `扩展源文件数量异常：${files.join(", ")}`);
  for (const file of files) {
    assert.doesNotThrow(
      () => new vm.Script(read(file), { filename: file }),
      `${file} 存在语法错误，扩展加载后会静默失效`,
    );
  }
});

test("源码使用 async/await，不使用 .then() 链式调用", () => {
  const dir = new URL("./extension/", import.meta.url);
  const files = readdirSync(dir)
    .filter((f) => f.endsWith(".js"))
    .sort()
    .map((f) => "extension/" + f);
  for (const file of files) {
    const lines = read(file).split("\n");
    const thenLines = lines
      .map((l, i) => ({ line: i + 1, text: l }))
      .filter((item) => item.text.includes(".then("));
    assert.deepEqual(thenLines, [], `${file} 中存在 .then() 调用，请按 MV3 最佳实践重构为 async/await`);
  }
});

test("manifest 中声明的所有图标文件真实存在", () => {
  const manifest = JSON.parse(read("extension/manifest.json"));
  const iconPaths = [];
  if (manifest.icons) Object.values(manifest.icons).forEach((p) => iconPaths.push(p));
  if (manifest.action?.default_icon) {
    if (typeof manifest.action.default_icon === "string") iconPaths.push(manifest.action.default_icon);
    else Object.values(manifest.action.default_icon).forEach((p) => iconPaths.push(p));
  }
  for (const iconPath of iconPaths) {
    assert.doesNotThrow(() => readFileSync(new URL(`./extension/${iconPath}`, import.meta.url)), `图标 ${iconPath} 未找到`);
  }
});

test("不存在非法的 chrome.windows.query 调用", () => {
  for (const file of ["extension/background.js", "extension/options.js", "extension/content.js", "extension/sidepanel.js"]) {
    assert.equal(read(file).includes("windows.query"), false, `${file} 中包含了不存在的 chrome.windows.query API`);
  }
});

function menuContext(config, overrides = {}) {
  const items = new Map();
  const runs = [];
  const store = { hotkeyChainConfig: structuredClone(config) };
  let click, message;
  const ctx = vm.createContext({
    chrome: {
      contextMenus: {
        removeAll: async () => items.clear(),
        create: item => {
          assert.ok(!items.has(item.id), item.id);
          if (item.parentId) assert.ok(items.has(item.parentId));
          items.set(item.id, item);
        },
        onClicked: { addListener: fn => { click = fn; } },
      },
      runtime: { id: "test", onMessage: { addListener: fn => { message = fn; } } },
      storage: { local: {
        get: async () => structuredClone(store),
        set: async patch => Object.assign(store, structuredClone(patch)),
      } },
    },
    ACTION_TYPES: {},
    t: (key, fallback, n) => key === "label_unnamedChain" ? `Chain ${n}` : fallback,
    getConfig: async () => structuredClone(store.hotkeyChainConfig),
    executeChain: (key, target) => runs.push([key, target.tabId]),
    executeDefaultChain: target => runs.push(["default", target.tabId]),
    ...overrides,
  });
  vm.runInContext(read("extension/shortcuts.js"), ctx);
  vm.runInContext(read("extension/transfer-data.js") + "\n" + read("extension/batch-data.js"), ctx);
  vm.runInContext(backgroundBetween("let configWriteQueue =", "// Initialize extension"), ctx);
  vm.runInContext(backgroundBetween("const DEFAULT_ACTION_SPEC =", "function actionNeedsTab("), ctx);
  vm.runInContext(backgroundBetween("chrome.contextMenus.onClicked.addListener(", "// Handle command events"), ctx);
  vm.runInContext(background.slice(background.indexOf("chrome.runtime.onMessage.addListener(")), ctx);
  return {
    items, runs, store, build: ctx.buildContextMenus,
    click: menuItemId => click({ menuItemId }, { id: 17 }),
    send: request => new Promise(resolve => message(request, { id: "test" }, resolve)),
  };
}

test("右键菜单首层展示默认链和固定链，按页面场景分组，保留所有溢出项和原标签", async () => {
  const pinned = (name, type = "copy_url") => ({ name, pinToMenu: true, actions: [{ type }] });
  const chains = {
    hidden: { name: "Hidden" },
    main: pinned("Read"),
    "text-note-2": pinned("Notes %s", "copy_selected_text"),
    media: pinned("", "media_play_pause"),
    page: pinned("Read"),
    ...Object.fromEntries(Array.from({ length: 11 }, (_, i) => [`other-${i}`, pinned(`Other ${i}`)])),
  };
  const menu = menuContext({ chains, defaultChain: "main", chainOrder: ["hidden", "media", "main", "text-note-2"] });
  await Promise.all([menu.build(), menu.build()]);
  const original = menu.items.get("hotkey-chain-execute-default");
  await menu.build();
  assert.equal(menu.items.get("hotkey-chain-execute-default"), original);
  const rows = [...menu.items.values()];
  const toolbar = rows.filter(r => r.contexts.includes("action") && !r.parentId);
  assert.equal(toolbar.length, 6);
  assert.deepEqual(toolbar.slice(0, 3).map(r => r.id), ["hotkey-chain-execute-default", "execute-media", "execute-text-note-2"]);
  assert.match(toolbar[0].title, /#3 · Read/);
  assert.equal(toolbar[1].title, "Chain 2");
  assert.ok(!menu.items.has("execute-main"));
  assert.ok(!rows.some(r => r.title?.includes("Hidden")));
  assert.equal(toolbar[4].id, "execute-other-0");
  assert.equal(toolbar[5].title, "More chains");
  assert.ok(!menu.items.has("hotkey-chain-options"));
  assert.equal(JSON.parse(read("extension/manifest.json")).options_ui.page, "options.html");
  const text = rows.filter(r => r.contexts.includes("selection"));
  assert.equal(text.length, 1);
  assert.equal(text[0].parentId, undefined);
  assert.ok(!text[0].title.includes("%s"));
  assert.equal(rows.find(r => r.contexts.includes("video")).id, "page-execute-media-media");
  for (const prefix of ["execute-", "page-execute-page-", "page-execute-link-"]) {
    const last = menu.items.get(prefix + "other-10");
    assert.equal(menu.items.get(last.parentId).title, "More chains");
    assert.notEqual(menu.items.get(prefix + "page").title, "#3 · Read");
  }
  for (const row of [toolbar[0], toolbar[1], text[0]]) await menu.click(row.id);
  assert.deepEqual(menu.runs, [["default", 17], ["media", 17], ["text-note-2", 17]]);
});

test("弹窗固定同步保留并发修改，取消最后一个固定后移除网页右键菜单", async () => {
  const menu = menuContext({ defaultChain: "a", chains: { a: { name: "A", actions: [] }, b: { name: "B", actions: [] } } });
  const pin = (chainKey, pinned) => menu.send({ action: "setMenuPin", chainKey, pinned });
  await Promise.all([pin("a", true), pin("b", true)]);
  await menu.send({ action: "saveChains", chains: { a: { name: "New", actions: [] } } });
  assert.equal((await pin("b", "false")).success, false);
  assert.equal((await pin("missing", true)).success, false);
  assert.equal((await pin("constructor", true)).success, false);
  await menu.build();
  assert.match(menu.items.get("hotkey-chain-execute-default").title, /New/);
  assert.ok(menu.items.has("page-execute-page-a"));
  assert.ok(menu.items.has("execute-b"));
  await Promise.all([pin("a", false), pin("b", false)]);
  await menu.build();
  assert.ok([...menu.items.values()].every(r => r.contexts.includes("action")));
  assert.equal(menu.store.hotkeyChainConfig.chains.a.name, "New");
});

test("右键启动使用 Chrome 提供的选区，页面变化后重新读取", async () => {
  let click, reads = 0;
  const notes = [], tab = { id: 17, url: "https://example.org/" };
  const actions = [{ type: "if_has_selection" }, { type: "show_notification", text: "{selection}" }];
  const ctx = createChainTestContext({
    chrome: {
      tabs: { get: async () => ({ ...tab }) },
      contextMenus: { onClicked: { addListener: fn => click = fn } },
    },
    getConfig: async () => ({ chains: { "read-it": { name: "Read", actions } } }),
    getSelectionText: async () => { reads++; return "live"; },
    showSystemNotification: async text => notes.push(text),
  });
  vm.runInContext(backgroundBetween("const MENU_CONTEXT_GROUPS =", "const chainDisplayName =") +
    backgroundBetween("chrome.contextMenus.onClicked.addListener(", "// Handle command events"), ctx);
  const info = { menuItemId: "page-execute-selection-read-it", selectionText: " original " };
  const source = { ...tab };
  await click(info, source);
  assert.equal(reads, 0);
  assert.deepEqual(notes, ["original"]);
  tab.url += "next";
  await click(info, source);
  assert.deepEqual(notes, ["original", "live"]);
});

test("地址栏完整名称优先，重名建议按唯一键在原标签页运行", async () => {
  let change, enter, rows;
  const runs = [];
  const config = { chains: {
    a: { name: "Read more" }, b: { name: "Read" }, "template:c": { name: "Read", groupName: "A&B" },
  } };
  const ctx = vm.createContext({
    console, CHAIN_TEMPLATES_METAS: [], t: (_, fallback) => fallback,
    chrome: { omnibox: {
      onInputChanged: { addListener: fn => change = fn },
      onInputEntered: { addListener: fn => enter = fn },
    } },
    getActiveTab: async () => ({ id: 7 }), getConfig: async () => config,
    executeChain: (key, target) => runs.push([key, target.tabId]),
    executeTemplate: (key, target) => runs.push(["tpl", key, target.tabId]),
  });
  vm.runInContext(read("extension/shortcuts.js"), ctx);
  vm.runInContext(backgroundBetween("const chainDisplayName =", "async function buildContextMenus(") +
    backgroundBetween("// --- Omnibox trigger", "// Handle context menu clicks"), ctx);
  await change("read", items => rows = items);
  assert.equal(rows[0].content, "chain:b");
  assert.match(rows[1].description, /#3 .*Read.*A&amp;B/);
  await enter(" ");
  await enter(" READ ");
  await enter(rows[1].content);
  await enter("chain:missing");
  await enter("template:mediaPip");
  assert.deepEqual(runs, [["b", 7], ["template:c", 7], ["tpl", "mediaPip", 7]]);
});

test("任何面向用户的界面都不得回退到显示 chainKey 编号", () => {
  // 链 key 是 chain_<时间戳>。导入的旧配置、手工改过的配置都可能没有 name，
  // 一旦回退成 key，用户在右键菜单、侧边栏、流水线下拉里看到的是
  // 「chain_1760000000000」这种机器编号，认不出是哪条链。
  for (const file of ["extension/background.js", "extension/options.js", "extension/sidepanel.js"]) {
    const src = read(file);
    const bad = [...src.matchAll(/\.name\s*\|\|\s*(k|key|chainKey|currentKey)\b/g)];
    assert.deepEqual(
      bad.map((m) => m[0]),
      [],
      `${file} 仍有 .name || <chainKey> 的兜底，会把 chainKey 编号显示给用户`,
    );
  }
  // 显示名逻辑必须只有一份：shortcuts.js 里实现，service worker 用
  // importScripts 引入，options / sidepanel 用 <script src> 引入。
  // 以前是三份拷贝，改一处忘另一处就会静默漂移。
  const shortcuts = read("extension/shortcuts.js");
  const bg = read("extension/background.js");
  const opt = read("extension/options.js");
  assert.ok(shortcuts.includes("function chainDisplayNameWith"), "shortcuts.js 缺少 chainDisplayNameWith");
  assert.ok(/importScripts\(["']shortcuts\.js["']\)/.test(bg), "service worker 必须 importScripts('shortcuts.js')");
  assert.ok(opt.includes("displayNameOf"), "options 缺少 displayNameOf");
  assert.ok(read("extension/sidepanel.js").includes("createChainIndex"), "sidepanel 未使用共享函数");
  // 除了 shortcuts.js，其余文件都不该再定义这个函数
  for (const file of ["extension/background.js", "extension/options.js", "extension/sidepanel.js"]) {
    assert.equal(
      /function chainDisplayNameWith\s*\(/.test(read(file)),
      false,
      `${file} 不该自带 chainDisplayNameWith 的实现，应只用 shortcuts.js 那份`,
    );
  }
  // shortcuts.js 是被 importScripts 进 service worker 的，必须保持纯函数：
  // 一旦引用了 chrome.*，在三个上下文里的可用性就不同，会出难查的错。
  // 先剥掉行注释再判断，否则本文件里「不引用 chrome.*」这句说明自己会误报。
  const shortcutsCode = shortcuts.replace(/^\s*\/\/.*$/gm, "");
  assert.equal(
    /\bchrome\./.test(shortcutsCode),
    false,
    "shortcuts.js 不得引用 chrome.* —— 它在 service worker 里被 importScripts，API 可用性与页面不同",
  );
  // 文案本身也要有 i18n，别硬编码中文
  const en = JSON.parse(read("extension/_locales/en/messages.json"));
  assert.ok(en.label_unnamedChain, "_locales/en 缺少 label_unnamedChain");

  // 实测踩过的坑：args 必须直接交给 t()。仓库的 i18n 条目一律不声明
  // placeholders，chrome.i18n.getMessage 会把没有对应占位符的 $1 直接吞掉，
  // 于是 substituteArgs(t(key)) 拿到的串里已经没有 $1 了 —— 显示成
  // 「未命名动作链 」这种末尾空缺，看起来像序号算错了。
  // 同样先剥注释：本文件与 shortcuts.js 里都写了这段说明，别把自己拦下。
  assert.ok(
    !/substituteArgs\(\s*t\(/.test(
      (shortcuts + "\n" + bg).replace(/^\s*\/\/.*$/gm, ""),
    ),
    "不得用 substituteArgs(t(...))：t() 已把无占位符声明的 $1 吞掉",
  );
});

test("声明的最低 Chrome 版本不低于代码实际用到的 API", () => {
  // chrome.readingList 要 Chrome 120+。不声明 minimum_chrome_version 的话，
  // 老版本用户装得上、跑起来才发现「稍后读」不可用 —— 代码虽有守卫会提示，
  // 但商店页面看不出端倪，像是 bug。声明之后装不了，总比装了不能用好。
  const manifest = JSON.parse(read("extension/manifest.json"));
  assert.ok(manifest.minimum_chrome_version, "manifest 未声明 minimum_chrome_version");
  const declared = Number(manifest.minimum_chrome_version);
  assert.ok(Number.isFinite(declared), "minimum_chrome_version 不是数字");

  // 代码里直接调用、无守卫的较新 API，逐一核对它们各自的最低版本
  const requirements = [
    { api: "readingList", since: 120, guarded: /if \(!chrome\.readingList\)/.test(read("extension/background.js")) },
  ];
  for (const { api, since, guarded } of requirements) {
    assert.ok(
      declared >= since,
      `声明的最低版本 ${declared} 低于 chrome.${api} 需要的 ${since}` +
        (guarded ? "（虽然代码有守卫会降级提示，但用户装上才发现功能不可用）" : ""),
    );
  }
});

test("去重不使用正在跳转的旧网址，也不关闭跳转中的标签", async () => {
  const tabs = [
    { id: 1, active: true, url: "https://a.test/", pendingUrl: "https://b.test/" },
    { id: 2, url: "https://a.test/" },
    { id: 3, url: "https://a.test/", pendingUrl: "https://c.test/" },
  ];
  const removed = [];
  const ctx = createChainTestContext({
    chrome: { tabs: { query: async () => tabs, remove: async ids => removed.push(...ids) } },
  });
  const result = await ctx.executeAction(tabs[0], { type: "close_duplicate_tabs" });
  assert.equal(result.error, undefined);
  assert.deepEqual(removed, []);
});

test("静音其它标签：当前窗口无声时不操作，有声时保留所有发声标签", async () => {
  const tabs = [
    { ...chainTestTab, audible: false },
    { id: 2, windowId: 1, audible: false },
    { id: 3, windowId: 2, audible: true },
    { id: 4, windowId: 2, audible: false },
  ];
  const updates = [];
  const ctx = createChainTestContext({
    chrome: { tabs: {
      query: async ({ windowId, audible }) => tabs.filter(tab =>
        (windowId === undefined || tab.windowId === windowId) &&
        (audible === undefined || tab.audible === audible)),
      update: async (id, { muted }) => updates.push([id, muted]),
    } },
  });
  const action = { type: "mute_other_tabs" };
  assert.equal((await ctx.executeAction(chainTestTab, action)).error, undefined);
  assert.deepEqual(updates, []);

  tabs[0].audible = true;
  tabs.push({ id: 5, windowId: 1, audible: true }, { id: 6, windowId: 1, mutedInfo: { muted: true } });
  assert.equal((await ctx.executeAction(chainTestTab, action)).error, undefined);
  assert.deepEqual(updates, [[2, true]]);
});

test("倒计时走 when 计时，不受周期 alarm 的 1 分钟下限影响", () => {
  const bg = read("extension/background.js");
  assert.ok(bg.includes('countdown:'), "缺少 countdown: alarm 前缀");
  assert.ok(bg.includes("chrome.alarms.create(name, { when })"), "倒计时使用一次性 Chrome 闹钟");
  assert.ok(bg.includes('alarm.name.startsWith("countdown:")'), "缺少 countdown 的 onAlarm 分支");
  // 触发后清零，避免设置面板留一个不会再触发的数字
  assert.ok(bg.includes("delete config.chains[key].countdownSeconds"), "倒计时触发后应清零配置");
});

test("修改倒计时会重新计时，其他设置和启动同步不会重置已设时间", async () => {
  const alarms = new Map();
  const deadlines = {};
  let scans = 0;
  let now = 1000;
  let config = { chains: { demo: { countdownSeconds: 240, scheduleMinutes: 9 } } };
  const ctx = vm.createContext({
    Date: { now: () => now },
    getConfig: async () => config,
    chrome: { storage: {local: {
      get: async () => deadlines,
      set: async values => Object.assign(deadlines, values),
      remove: async name => delete deadlines[name],
    }}, alarms: {
      getAll: async () => { scans++; return [...alarms.values()]; },
      clear: async name => alarms.delete(name),
      create: async (name, options) => alarms.set(name, { name, ...options }),
    } },
  });
  vm.runInContext(backgroundBetween("async function syncScheduleAlarms(", "chrome.alarms.onAlarm.addListener"), ctx);
  const edit = async fields => {
    const oldValue = config;
    config = { chains: { demo: { ...config.chains.demo, ...fields } } };
    await ctx.syncScheduleAlarms({ oldValue, newValue: config });
  };

  await ctx.syncScheduleAlarms();
  assert.equal(alarms.get("countdown:demo").when, 241000);
  now = 11000;
  await edit({ countdownSeconds: 125 });
  assert.equal(alarms.get("countdown:demo").when, 136000);
  now = 21000;
  await edit({ name: "Renamed", scheduleMinutes: 17 });
  assert.equal(scans, 1, "编辑只更新变化的定时任务");
  await ctx.syncScheduleAlarms();
  assert.equal(alarms.get("countdown:demo").when, 136000);
  alarms.delete("countdown:demo");
  now = 51000;
  await ctx.syncScheduleAlarms();
  assert.deepEqual({...alarms.get("countdown:demo")}, {name: "countdown:demo", when: 136000});
  await edit({ countdownSeconds: 0 });
  assert.deepEqual(deadlines, {});
  assert.equal(alarms.has("countdown:demo"), false);
  assert.equal(alarms.get("chain:demo").periodInMinutes, 17);
  alarms.set("other:task", { name: "other:task" });
  await edit({ countdownSeconds: 90 });
  config = { chains: {} };
  await ctx.syncScheduleAlarms();
  assert.deepEqual([...alarms.keys()], ["other:task"]);
});

test("CHROMEWEBSTORE.md 存在且包含所有必要章节", () => {
  const cws = read("CHROMEWEBSTORE.md");
  const requiredSections = [
    "## Store Listing",
    "## Graphics & Assets",
    "## Permissions Justification",
    "## Privacy & Data Use",
    "## Privacy Policy",
    "## Distribution",
    "## Developer Info",
    "## Version History",
  ];
  for (const sec of requiredSections) {
    assert.equal(cws.includes(sec), true, `CHROMEWEBSTORE.md 缺少必要章节: ${sec}`);
  }
});

test("store-permissions.md 完备记录了 manifest 声明的全部权限", () => {
  const manifest = JSON.parse(read("extension/manifest.json"));
  const permDoc = read("store-permissions.md");
  for (const perm of manifest.permissions || []) {
    assert.ok(permDoc.includes(`\`${perm}\``), `store-permissions.md 缺少权限 ${perm} 的说明`);
  }
});

test("单条删除清理上下游引用，撤销恢复分支与快捷键", () => {
  const { config, context } = batchFixture();
  config.chains.d.fallbackChainKey = "b";
  const before = structuredClone(config);
  const undo = context.removeSelectedChains(config, ["b"]);
  assert.equal(config.chains.a.nextChainKey, undefined);
  assert.equal(config.chains.d.fallbackChainKey, undefined);
  assert.equal(config.chains.a.actions[0].chainKey, "");
  assert.equal(config.shortcutTargets.execute_chain_1, null);
  undo(config);
  assert.deepEqual(structuredClone(config), before);
});

test("background.js 支持 raw unencoded 双大括号与 stoppedEarly 中断防护", () => {
  assert.ok(background.includes("stoppedEarly"), "executeChain 必须包含 stoppedEarly 阻断标识");
  assert.ok(background.includes("!rawKey && k !== \"url\""), "expandTemplate 必须支持双括号 {{}} 原样不转义输出");
});

test("expandTemplate 真的会替换变量（而不是原样输出）", async () => {
  // 这条用例存在的理由：上面那条只断言源码里出现过 "!rawKey && k !== url"，
  // 文本匹配当然通过 —— 但正则外层写成了捕获组 (...|...)，回调签名
  // (m, rawKey, key) 整体错位，rawKey 拿到的是整个匹配串，
  // 于是 {url} {title} {output} {date} 等所有变量都原样输出、且不报任何错。
  // 所以这里必须把函数真的抠出来跑一遍，不能再靠文本匹配。
  const start = background.indexOf("async function expandTemplate(");
  assert.notEqual(start, -1, "源码里找不到 expandTemplate");
  const endMatch = /\r?\n\}\r?\n/.exec(background.slice(start));
  assert.ok(endMatch, "找不到 expandTemplate 的函数结尾");
  const source = background.slice(start, start + endMatch.index + endMatch[0].length);

  const expand = new Function(
    "getSelectionText",
    "readClipboardText",
    `${source}\nreturn expandTemplate;`,
  )(async () => "SELECTED", async () => "CLIP");

  const tab = { id: 1, url: "https://example.com/p", title: "Example" };
  const ctx = { variables: { images: "IMG", links: "LNK", q: "a b&c" }, lastOutput: "OUT" };

  assert.equal(await expand("{title}|{url}", tab, { ctx }), "Example|https://example.com/p");
  assert.equal(await expand("{output}", tab, { ctx }), "OUT");
  // 自定义变量：extractMedia 模板靠 outputVar 把 images / links 传给下游
  assert.equal(await expand("{images}+{links}", tab, { ctx }), "IMG+LNK");
  assert.equal(await expand("{selection}", tab, { ctx }), "SELECTED");
  assert.equal(await expand("{clipboard}", tab, { ctx }), "CLIP");
  assert.match(await expand("{date}", tab, { ctx }), /^\d{4}-\d{2}-\d{2}$/);
  assert.match(await expand("{time}", tab, { ctx }), /^\d{2}:\d{2}:\d{2}$/);
  // 认不出的变量要原样保留，不能被清空
  assert.equal(await expand("{nope}", tab, { ctx }), "{nope}");
  // encode 模式：单括号转义、双括号原样、url 例外
  assert.equal(await expand("{q}", tab, { ctx, encode: true }), "a%20b%26c");
  assert.equal(await expand("{{q}}", tab, { ctx, encode: true }), "a b&c");
  assert.equal(await expand("{url}", tab, { ctx, encode: true }), "https://example.com/p");
});

test("resolveLanguageName 不会把 auto 当成语言名拼进提示词", () => {
  // 动作参数默认是 "auto"，localeOverride 在用户没在选项页选语言时也是 "auto"。
  // 旧写法 `code = fallbackCode || "en"` 里 fallbackCode 为 "auto" 是真值，
  // 于是 code 停在 "auto"，查表失败又把 "auto" 原样返回 —— 开箱即用状态下
  // 三个 AI 动作发出的提示词都是 "... concisely in auto:"，一句废话指令。
  const namesStart = background.indexOf("const AI_LANGUAGE_NAMES = {");
  assert.notEqual(namesStart, -1, "找不到 AI_LANGUAGE_NAMES");
  const namesSrc = background.slice(namesStart, background.indexOf("\n};", namesStart) + 3);

  const fnStart = background.indexOf("function resolveLanguageName(");
  assert.notEqual(fnStart, -1, "找不到 resolveLanguageName");
  const fnEnd = /\r?\n\}\r?\n/.exec(background.slice(fnStart));
  assert.ok(fnEnd, "找不到 resolveLanguageName 的函数结尾");
  const fnSrc = background.slice(fnStart, fnStart + fnEnd.index + fnEnd[0].length);

  const resolve = new Function(`${namesSrc}\n${fnSrc}\nreturn resolveLanguageName;`)();

  // 两处都是 auto：必须返回空串表示「不指定语言」，让调用方拼出干净提示词
  assert.equal(resolve("auto", "auto"), "");
  assert.equal(resolve(undefined, "auto"), "");
  assert.equal(resolve("", ""), "");
  // 第二参传 undefined 会落到默认参数 "en"（不是 auto），所以这里得到 English 而非空串。
  // 实际调用点传的都是 localeOverride（恒为字符串），不会走到这个分支。
  assert.equal(resolve("auto", undefined), "English");
  // 只要有一处明确，就要查得出语言名
  assert.equal(resolve("auto", "zh_CN"), "Simplified Chinese");
  assert.equal(resolve("zh_CN", "auto"), "Simplified Chinese");
  assert.equal(resolve("ja", "auto"), "Japanese");
  assert.equal(resolve("en", "auto"), "English");
  // 区域码落到基础语言
  assert.equal(resolve("zh-CN", "en"), "Simplified Chinese");
  // 绝不允许把 "auto" 当语言名返回
  for (const [code, fallback] of [["auto", "auto"], ["auto", undefined], [undefined, "auto"], [undefined, undefined]]) {
    assert.notEqual(resolve(code, fallback), "auto", `resolveLanguageName(${code}, ${fallback}) 返回了 "auto"`);
  }
});

test("queryPromptAI 在隔离世界拿不到 API 时改用主世界重试", async () => {
  // 架构关键点：内容脚本默认注入 ISOLATED（隔离世界），而 LanguageModel 是否对隔离
  // 世界可见没有权威文档；MAIN（页面主世界）确定是普通 Window，而规范里 LanguageModel
  // 就是 [Exposed=Window]。所以必须「ISOLATED 拿不到就换 MAIN」，
  // 但「环境不支持」这类结论与运行世界无关，不该白试第二个世界。
  // 这条用例真的把 background.js 跑起来，用假 chrome 记录实际注入了哪些世界。
  const noop = () => {};
  // 记录实际注入了哪些世界（world 字段）。注意 scripting 必须是**同一个对象**：
  // 每次访问都返回新对象的话，下面替换 executeScript 就不会生效。
  const seen = [];
  let tabReply = null;
  const scriptingStub = {
    executeScript: async (opts) => {
      seen.push(opts.world || "ISOLATED");
      return [tabReply];
    },
  };
  // 递归深桩：chrome.alarms.onAlarm.addListener 是两层嵌套，浅层桩会挂在 .addListener 上。
  // 同时要保证 await 一个桩不会死循环（then 必须返回 undefined）。
  const deepStub = () =>
    new Proxy(async () => ({}), {
      get(_t, p) {
        if (p === "addListener" || p === "removeListener") return noop;
        if (p === "hasListener") return () => false;
        if (p === "then") return undefined;
        if (p === "lastError") return undefined;
        return deepStub();
      },
    });
  const chromeMock = new Proxy(
    {},
    {
      get(_t, prop) {
        if (prop === "notifications") return { create: async () => {} };
        if (prop === "i18n") return { getMessage: () => "", getUILanguage: () => "en" };
        if (prop === "scripting") return scriptingStub;
        if (prop === "runtime") {
          return {
            id: "test-ext",
            getURL: (u) => `chrome-extension://test/${u}`,
            getPlatformInfo: async () => ({}),
            onInstalled: { addListener: noop },
            onStartup: { addListener: noop },
            onMessage: { addListener: noop },
            lastError: undefined,
          };
        }
        if (prop === "storage") {
          return { local: { get: async () => ({}), set: async () => {} }, onChanged: { addListener: noop } };
        }
        return deepStub();
      },
    },
  );

  const ctx = vm.createContext({
    chrome: chromeMock,
    console,
    fetch: async () => ({ ok: false }),
    importScripts: file => vm.runInContext(read(`extension/${file}`), ctx),
  });
  new vm.Script(background, { filename: "background.js" }).runInContext(ctx);

  // 隔离世界没有 API，主世界有结果 → 应该两个世界都试，最终拿到结果
  scriptingStub.executeScript = async (opts) => {
    seen.push(opts.world || "ISOLATED");
    return opts.world === "MAIN" ? [{ result: { result: "SUMMARY" } }] : [{ result: { state: "no-api" } }];
  };
  assert.equal(await vm.runInContext('queryPromptAI("p", "", 7)', ctx), "SUMMARY");
  assert.deepEqual(seen, ["ISOLATED", "MAIN"], "隔离世界没 API 时必须再用主世界试一次");

  // 隔离世界直接给结果 → 不该再注入主世界
  seen.length = 0;
  scriptingStub.executeScript = async (opts) => {
    seen.push(opts.world || "ISOLATED");
    return [{ result: { result: "OK" } }];
  };
  assert.equal(await vm.runInContext('queryPromptAI("p", "", 7)', ctx), "OK");
  assert.deepEqual(seen, ["ISOLATED"], "拿到结果后不该多注入一次");

  // 环境不支持（unavailable）→ 结论与运行世界无关，只试一次
  seen.length = 0;
  scriptingStub.executeScript = async (opts) => {
    seen.push(opts.world || "ISOLATED");
    return [{ result: { state: "not-ready", raw: "unavailable" } }];
  };
  await assert.rejects(vm.runInContext('queryPromptAI("p", "", 7)', ctx), /cannot run Chrome/);
  assert.deepEqual(seen, ["ISOLATED"], "「不支持」不该白试第二个世界");

  // 系统提示必须走 initialPrompts（不是已被移除的 systemPrompt 选项）。
  // 注意 vm 里造出来的对象原型和宿主 realm 不同，deepStrictEqual 会因原型不一致失败，
  // 所以逐字段断言。
  let passedOpts = null;
  scriptingStub.executeScript = async (opts) => {
    passedOpts = opts.args[1];
    return [{ result: { result: "X" } }];
  };
  await vm.runInContext('queryPromptAI("p", "SYS", 7)', ctx);
  assert.ok(passedOpts && Array.isArray(passedOpts.initialPrompts), "create 选项应带 initialPrompts");
  assert.equal(passedOpts.initialPrompts.length, 1);
  assert.equal(passedOpts.initialPrompts[0].role, "system");
  assert.equal(passedOpts.initialPrompts[0].content, "SYS");
  assert.equal("systemPrompt" in passedOpts, false, "不应再使用已移除的 systemPrompt 选项");
});

test("AI 状态诊断能区分四个上下文", () => {
  // 「检查 AI 状态」要能回答「到底是哪个上下文有 API」，而不是只给一个笼统结论。
  // 这条用例守的是「四个上下文都被探到、且原样回报 Chrome 给的值」。
  assert.ok(background.includes("async function probeAiContexts("), "缺少 probeAiContexts");
  assert.ok(background.includes('request.action === "probeAiContexts"'), "onMessage 没有接上 probeAiContexts");
  for (const key of ["sw", "isolated", "main"]) {
    assert.ok(background.includes(`${key}: null`), `probeAiContexts 缺少 ${key} 字段`);
  }
  assert.ok(background.includes('for (const [world, key] of [["ISOLATED", "isolated"], ["MAIN", "main"]])'), "probeAiContexts 没有遍历两个世界");

  const optionsJs = read("extension/options.js");
  assert.ok(optionsJs.includes('chrome.runtime.sendMessage({ action: "probeAiContexts" })'), "选项页没有调用诊断");
  assert.ok(optionsJs.includes("showAiReport"), "选项页没有展示诊断结果");
  // 诊断结果多行，toast 会压成一行，所以必须用能保留换行的容器
  assert.ok(read("extension/options.html").includes("<pre"), "诊断结果应放在 <pre> 里保留换行");
});

test("AI 输出语言默认落到浏览器界面语言，而不是空着让模型自己猜", () => {
  // 不给语言指令时 Gemini Nano 会默认用英语回答（它的训练默认），
  // 于是中文用户拿到的是英文摘要。这条用例守的就是「必须落到一个具体语言」。
  const takeBlock = (decl) => {
    const s = background.indexOf(`const ${decl} = {`);
    assert.notEqual(s, -1, `找不到 ${decl}`);
    return background.slice(s, background.indexOf("\n};", s) + 3);
  };
  const takeFn = (name) => {
    const s = background.indexOf(`function ${name}(`);
    assert.notEqual(s, -1, `找不到 ${name}`);
    const end = /\r?\n\}\r?\n/.exec(background.slice(s));
    assert.ok(end, `找不到 ${name} 的函数结尾`);
    return background.slice(s, s + end.index + end[0].length);
  };
  const src = [
    takeBlock("AI_LANGUAGE_NAMES"),
    takeFn("resolveLanguageName"),
    // resolveAiOutputLanguage 现在委托给带「来源」信息的 Detailed 版本，两个都要带上
    takeFn("resolveAiOutputLanguageDetailed"),
    takeFn("resolveAiOutputLanguage"),
  ].join("\n");
  const make = (uiLang) =>
    new Function("chrome", `${src}\nreturn resolveAiOutputLanguage;`)({ i18n: { getUILanguage: () => uiLang } });

  // 默认路径（动作参数与界面覆盖都是 auto）→ 浏览器界面语言
  assert.equal(make("zh-CN")("auto", "auto"), "Simplified Chinese");
  assert.equal(make("zh-TW")("auto", "auto"), "Traditional Chinese");
  assert.equal(make("ja")("auto", "auto"), "Japanese");
  assert.equal(make("en-US")("auto", "auto"), "English");
  // 18 种界面语言之外的语言也不能返回空串或裸代码
  assert.equal(make("nl")("auto", "auto"), "Dutch");
  assert.equal(make("sv")("auto", "auto"), "Swedish");
  // 手动设置优先于界面语言
  assert.equal(make("zh-CN")("ja", "auto"), "Japanese");
  assert.equal(make("zh-CN")("auto", "de"), "German");
  assert.equal(make("zh-CN")("en", "de"), "English");
  // 任何情况下都不能是空串 —— 空串就等于不给语言指令，也就等于英文输出
  for (const ui of ["zh-CN", "en-US", "nl", "xx"]) {
    const v = make(ui)("auto", "auto");
    assert.ok(v && v !== "auto", `界面语言 ${ui} 下解析成了 ${JSON.stringify(v)}`);
  }
});

test("Chrome 工具栏显示当前进度，网页不接收进度浮层消息", async () => {
  const pageMessages = [];
  const updates = [];
  const duringRun = [];
  let badge, title;
  const ctx = createChainTestContext({
    chrome: {
      action: {
        setBadgeText: async data => { badge = data.text; },
        setBadgeBackgroundColor: async () => {},
        setTitle: async data => { title = data.title; },
      },
      runtime: { sendMessage: async message => { updates.push(message); } },
      tabs: {
        get: async () => chainTestTab,
        reload: async () => { duringRun.push([badge, title]); },
        sendMessage: async (id, message) => { pageMessages.push(message); },
      },
    },
  });
  vm.runInContext(backgroundBetween("let badgeReset;", "const STOP = Symbol"), ctx);
  const actions = [{ type: "reload_page" }, { type: "reload_page" }];
  const result = await ctx.executeChain("test", { tabId: 1, chain: { name: "Test", actions } });
  assert.equal(result.errorCount, 0);
  assert.deepEqual(duringRun.map(([text]) => text), ["1/2", "2/2"]);
  assert.match(duringRun[0][1], /reload_page/);
  assert.equal(badge, "");
  assert.equal(title, "Hotkey Chain");
  assert.deepEqual(updates.filter(m => m.action === "runProgress").map(m => m.phase), ["step", "step", "end"]);
  assert.equal(updates[0].actionName, "reload_page");
  assert.deepEqual(pageMessages, []);
  assert.doesNotMatch(read("extension/content.js"), /hotkey-chain-progress|chain_progress/);
});

test("Chrome 端侧 AI 优先使用新接口，区分下载状态，取消或超限时只执行一次", async () => {
  let state = "downloadable", created = 0, destroyed = 0, injected = 0;
  const controller = new AbortController();
  const ctx = vm.createContext({
    LanguageModel: {
      availability: async () => state,
      capabilities: async () => ({ available: "readily" }),
      create: async opts => {
        created++;
        assert.equal(opts.signal, controller.signal);
        return {
          prompt: async (text, options) => {
            assert.equal(options.signal, controller.signal);
            if (text === "long") throw new Error("quota exceeded");
            if (text === "cancel") controller.abort(ctx.stopToken);
            return "ok";
          },
          destroy: () => destroyed++,
        };
      },
    },
    chrome: { scripting: { executeScript: async () => { injected++; return []; } } },
    t: key => key, console, setTimeout, clearTimeout,
  });
  vm.runInContext(read("extension/ai-availability.js") + "\n" +
    backgroundBetween("const STOP = Symbol", "class UnconfirmedTarget") +
    backgroundBetween("function checkAborted(", "// Execute specific chain.") +
    backgroundBetween("async function runPromptSession(", "async function probeAiContexts(") +
    "globalThis.stopToken = STOP;", ctx);
  const run = text => ctx.queryPromptAI(text, "system", 7, controller.signal);
  await assert.rejects(run("p"), /ai_modelDownloadable/);
  state = "downloading";
  await assert.rejects(run("p"), /ai_modelDownloading/);
  assert.equal(created, 0);
  state = "available";
  assert.equal(await run("p"), "ok");
  await assert.rejects(run("long"), /ai_contentTooLong/);
  await assert.rejects(run("cancel"), error => error === ctx.stopToken);
  assert.equal(injected, 0);
  assert.equal(destroyed, 3);
});

test("每个动作都有可显示的本地化名称", () => {
  // 每个动作都要能查出显示名，否则会退化成裸类型名
  const en = JSON.parse(read("extension/_locales/en/messages.json"));
  const actionValues = [...objectBlock(background, "ACTION_TYPES").matchAll(/^\s+\w+:\s*"(\w+)"/gm)].map((m) => m[1]);
  const missing = actionValues.filter((v) => !en[`actionName_${v}`]);
  assert.deepEqual(missing, [], `这些动作缺少 actionName_<type> 文案：${missing.join(", ")}`);
});

test("系统提示要声明输出语言，且写明「无论原文语言」", () => {
  // 只在用户提示里写 "in Simplified Chinese" 时，模型有可能跟着**原文**语言走 ——
  // 总结一篇日文页面就输出日文。系统提示里再声明一次、并写明「无论原文是什么语言」，
  // 才是兜住这种情况的地方。
  assert.ok(background.includes("function buildAiSystemPrompt("), "缺少带语言的系统提示构造函数");
  const i = background.indexOf("function buildAiSystemPrompt(");
  const body = background.slice(i, background.indexOf("\r\n}\r\n", i));
  assert.ok(body.includes("${languageName}"), "系统提示没有带上语言名");
  assert.ok(/no matter what language the/.test(body), "系统提示没有声明「无论原文语言」");

  assert.equal(background.includes("AI_SYSTEM_PROMPT"), false, "仍有残留的旧常量 AI_SYSTEM_PROMPT");
});

test("诊断会说明活动标签页，且非网页标签页不报成错误", () => {
  // 用户在本扩展的选项页点诊断按钮时，活动标签页就是 options.html —— 注入不了。
  // 原来会显示 "Cannot access contents of url ... Extension manifest must request
  // permission"，看着像故障，其实不是。
  assert.ok(background.includes("out.tabUrl = tabUrl"), "诊断没有报出探测的标签页");
  assert.ok(background.includes("const injectable = /^https?:/i.test(tabUrl)"), "没有判断标签页能否注入");
  assert.ok(background.includes('out.isolated = "(n/a)"'), "非网页标签页应标成 n/a");
  assert.ok(background.includes('out.note = "active tab is not a web page'), "缺少说明");
  const optionsJs = read("extension/options.js");
  assert.ok(optionsJs.includes("probe.tabUrl"), "诊断卡没有展示探测的标签页");
});

test("文档里的动作数与代码一致", () => {
  // 对外动作数量从注册表生成；语言键集由独立测试检查，不维护固定数值。
  const r = spawnSync(process.execPath, ["scripts/sync-action-count.mjs", "--check"], {
    // 用 fileURLToPath 而不是 .pathname：后者在路径含空格时会拿到百分号编码
    cwd: fileURLToPath(new URL(".", import.meta.url)),
    encoding: "utf8",
  });
  assert.equal(
    r.status,
    0,
    `文档里的数字与代码不一致：\n${(r.stderr || r.stdout || "").trim()}\n` +
      "跑一次 `node scripts/sync-action-count.mjs` 并把它一起提交。",
  );
});

test("API.md 的模板表动作序列与代码一致", () => {
  // 这张表曾漂移 18/28 行：12 行多了已删掉的 show_notification、3 行少了动作、
  // 2 行动作名写错（bookmark → bookmark_page）、1 行整条不同。
  const api = read("docs/API.md");
  const zh = JSON.parse(read("extension/_locales/zh_CN/messages.json"));

  const actionNames = actionValues(background);
  const keyByName = new Map(TPL.map(tpl => [zh[tpl.nameKey]?.message || tpl.key, tpl.key]));

  const rows = [...api.matchAll(/^\|\s*\*\*(.+?)\*\*\s*\|\s*(.+?)\s*\|\s*(.+?)\s*\|\s*(.+?)\s*\|$/gm)];
  assert.equal(rows.length, TPL.length, "API.md 模板行数须与代码一致");
  assert.equal(new Set(rows.map(row => row[1])).size, rows.length, "API.md 模板名称不得重复");
  assert.deepEqual(rows.map(row => row[1]).sort(), [...keyByName.keys()].sort(), "API.md 必须覆盖每个模板");

  // 只比「动作名序列」，忽略参数与说明文字。
  // 不能只匹配带下划线的名字 —— `confirm` / `wait` 没有下划线会被漏掉（实测踩过）。
  // 所以按 ACTION_TYPES 的名字集合过滤，顺序保留。
  const namesIn = (s) => (s.match(/[a-z][a-z0-9_]*/g) || []).filter((x) => actionNames.has(x)).join(",");
  const problems = [];
  for (const [, name, , seqCell] of rows) {
    const key = keyByName.get(name);
    if (!key) {
      problems.push(`${name}: 表格里的模板名在代码里找不到`);
      continue;
    }
    const t = TPL.find((x) => x.key === key);
    const real = [...t.build(), ...(t.companion ? t.companion.build() : [])].map((a) => a.type).join(",");
    const doc = namesIn(seqCell);
    if (doc !== real) problems.push(`${name}:\n     文档 ${doc}\n     实际 ${real}`);
  }
  assert.deepEqual(problems, [], `API.md 模板表与代码不一致：\n  ${problems.join("\n  ")}`);
});

test("API.md 覆盖全部原子动作和 manifest 权限", () => {
  const api = read("docs/API.md");
  const actions = api.slice(api.indexOf("## 🔀"), api.indexOf("## 🎮"));
  const registered = actionValues(background);
  const documented = [...actions.matchAll(/^- (`[a-z][a-z0-9_]*`(?:\s*\/\s*`[a-z][a-z0-9_]*`)*)/gm)]
    .flatMap(match => [...match[1].matchAll(/`([^`]+)`/g)].map(id => id[1]));
  assert.deepEqual(documented.sort(), [...registered].sort(), "API.md 动作条目必须完整、无重复且使用真实 ID");
  const permissions = api.slice(api.indexOf("## 🔒"));
  const manifest = JSON.parse(read("extension/manifest.json"));
  const expected = [...manifest.permissions, ...manifest.host_permissions];
  const documentedPermissions = [...permissions.matchAll(/^- `([^`]+)`(?:（host）)? - /gm)].map(match => match[1]);
  assert.deepEqual(documentedPermissions.sort(), expected.sort(), "API.md 权限与 manifest 不一致");
});

test("动作组合指南的示例与实际模板一致", () => {
  const guide = read("docs/ACTIONS.md");
  const example = guide.match(/```json\s*([\s\S]*?)```/);
  assert.ok(example);
  const template = TPL.find(tpl => tpl.key === "extractMedia");
  assert.deepEqual(JSON.parse(example[1]), JSON.parse(JSON.stringify(template.build())));
  const apiExample = read("docs/API.md").match(/```json\s*([\s\S]*?)```/);
  assert.ok(apiExample, "API.md 缺少可导入配置示例");
  const parse = vm.runInNewContext(read("extension/transfer-data.js") + "\nparseTransfer");
  const parsed = parse(apiExample[1]);
  assert.equal(parsed.kind, "backup");
  assert.ok(parsed.config.chains[parsed.config.defaultChain].actions.every(action => actionValues(background).has(action.type)));
});

test("商店十八种语言的模板数量与实际模板库一致", () => {
  const descriptions = JSON.parse(read("descriptions.json"));
  assert.deepEqual(Object.keys(descriptions).sort(), [...LOCALES].sort(), "商店文案必须覆盖全部界面语言");
  const count = new RegExp(`(?:^|[^0-9])${TPL.length}(?![0-9])`);
  for (const [locale, description] of Object.entries(descriptions)) {
    assert.match(description, count, `${locale} 商店模板数量已过期`);
  }
});

test("两份权限说明表逐条一致，且覆盖 manifest 的全部权限", () => {
  // 这两份表曾漂移：26 条里 14 条措辞不同，其中 store-permissions.md —— README 让用户
  // 粘进 Edge 后台的那份 —— 少列了 6 个动作（tabGroups / browsingData / clipboardWrite /
  // notifications / tts / management）。理由写不全，审核就会问「这个权限到底干什么」。
  const sp = read("store-permissions.md");
  const cw = read("CHROMEWEBSTORE.md");
  // 两份表的列数不同：store-permissions 是 2 列，CHROMEWEBSTORE 是 3 列（多一个 Type）。
  // 所以各用一条完整正则 —— 用参数拼「中间那段」会拼出空交替，匹配不到任何行（踩过）。
  const grab = (text, re) =>
    Object.fromEntries([...text.matchAll(re)].map((m) => [m[1], m[2]]));
  const A = grab(sp, /^\|\s*`([^`]+)`\s*\|\s*(.+?)\s*\|\s*$/gm);
  const B = grab(cw, /^\|\s*`([^`]+)`\s*\|\s*[a-z_]+\s*\|\s*(.+?)\s*\|\s*$/gm);
  const norm = (s) => s.replace(/`/g, "").replace(/\s+/g, " ").trim();

  const manifest = JSON.parse(read("extension/manifest.json"));
  const need = [...manifest.permissions, ...(manifest.host_permissions || [])];
  assert.ok(need.length >= 25, `manifest 权限数异常：${need.length}`);

  for (const p of need) {
    assert.ok(A[p], `store-permissions.md 缺 ${p} 的理由`);
    assert.ok(B[p], `CHROMEWEBSTORE.md 缺 ${p} 的理由`);
    assert.equal(norm(A[p]), norm(B[p]), `${p} 的理由在两份表里不一致`);
  }
  for (const p of Object.keys(A)) {
    assert.ok(need.includes(p), `store-permissions.md 写了 manifest 里没有的权限：${p}`);
  }

  assert.equal(manifest.content_scripts, undefined);
  assert.match(read("extension/background.js"), /files: \["i18n\.js", "content\.js"\]/);
  for (const [name, text] of [
    ["store-permissions.md", sp],
    ["CHROMEWEBSTORE.md", cw],
  ]) {
    assert.ok(text.includes("On-demand page actions"), `${name} 没有解释按需加载`);
  }
});

test("快捷键徽章显示 Chrome 实际登记的值，不按槽位猜", () => {
  // 用户反馈「有些快捷键没在 chrome 上登记，却显示了快捷键」。
  // 原因：徽章按槽位写死 "快捷键: Ctrl+Shift+1/2/3" 和默认链的 Ctrl+Shift+H，
  // 而用户可能在 chrome://extensions/shortcuts 里改过或清空过，
  // 也可能因为冲突（被别的扩展或系统占用）Chrome 压根没分配。
  const optionsSrc = read("extension/options.js");

  const sharedSrc = read("extension/shortcuts.js");
  const bindings = read("extension/chain-list.js");
  assert.ok(bindings.includes("chrome.commands.getAll()"), "没有读取已登记的命令");
  assert.ok(bindings.includes("async function refreshCommandShortcuts()"), "缺少快捷键刷新函数");
  assert.ok(optionsSrc.includes("commandShortcuts.get(cmdName)"), "徽章没有用实际快捷键");
  // 回到本页时要重读（用户可能刚从 chrome://extensions/shortcuts 回来）
  assert.ok(optionsSrc.includes('chrome.tabs.onActivated.addListener'), "没有在回到页面时刷新快捷键");

  // 不能残留按槽位写死的徽章文案
  for (const dead of ["shortcut_badge_default", "shortcut_badge_slot1", "shortcut_badge_slot2", "shortcut_badge_slot3"]) {
    assert.equal(optionsSrc.includes(dead), false, `仍在按槽位猜快捷键：${dead}`);
  }
  // 没分配到快捷键时要明说，而不是显示一个假的
  assert.ok(optionsSrc.includes("shortcut_badge_unset"), "没有处理「未设置快捷键」的状态");

  // 链 → 命令的解析必须和 background 的 executeChainByNumber 一致。
  // 它现在住在 shortcuts.js：设置页和侧边栏都要显示同一件事，两处各写一份必然漂移。
  assert.ok(sharedSrc.includes("function hotkeyChainCommandName("), "缺少链到命令的解析");
  assert.ok(sharedSrc.includes('const defaultCommand = "execute_default_chain"'), "默认链应绑定独立命令");
  for (const page of ["extension/options.js", "extension/sidepanel.js"]) {
    assert.ok(read(page).includes("hotkeyChainCommandName"), `${page} 没有复用共享的链→命令解析`);
  }
  assert.ok(!optionsSrc.includes("const hasSlot = (n) =>"), "options.js 里还留着一份自己的解析");

  // 随之失效的 4 个文案不应留在 locale 里
  const en = JSON.parse(read("extension/_locales/en/messages.json"));
  const stillThere = ["shortcut_badge_default", "shortcut_badge_slot1", "shortcut_badge_slot2", "shortcut_badge_slot3"].filter((k) => en[k]);
  assert.deepEqual(stillThere, [], `这些文案已无人引用，应删除：${stillThere.join(", ")}`);
  assert.ok(en.shortcut_badge_withKey?.message.includes("{key}"), "快捷键文案应保留 {key} 占位");
});

test("三个 AI 动作保留语言、风格、输入优先级和失败中止", async () => {
  const requests = [];
  let selected = "selection";
  let page = "body";
  let answer = "result";
  const ctx = createChainTestContext({
    getSelectionText: async () => selected,
    getPageText: async () => page,
    resolveAiOutputLanguage: code => code,
    wrapAiContent: text => "[" + text + "]",
    buildAiSystemPrompt: lang => "system " + lang,
    queryPromptAI: async (prompt, system) => { requests.push({ prompt, system }); return answer; },
    copyInExtension: async () => { throw new Error("clipboard denied"); },
  });
  for (const [action, wording] of [
    [{ type: "ai_summarize", summaryLang: "French", format: "bullets" }, "bullet points"],
    [{ type: "ai_explain", explainLang: "French", style: "analogy" }, "analogy"],
    [{ type: "ai_translate", targetLang: "French", style: "formal" }, "formal"],
  ]) {
    const run = (lastOutput = "", noCopy = true) => ctx.executeAction(chainTestTab, { ...action, noCopy }, { lastOutput });
    selected = "selection";
    answer = "result";
    assert.equal((await run("previous")).output, answer);
    const request = requests.at(-1);
    assert.equal(request.system, "system French");
    assert.ok(request.prompt.includes("French") && request.prompt.includes(wording));
    assert.ok(request.prompt.endsWith("[selection]"));
    selected = "";
    await run("previous");
    assert.ok(requests.at(-1).prompt.endsWith("[previous]"));
    const copy = await run("previous", false);
    assert.equal(copy.error.message, "clipboard denied");
    assert.equal(copy.output, answer);
    answer = "  ";
    const empty = await run("previous");
    assert.equal(empty.error, "ai-unavailable");
    assert.equal(empty.stop, true);
    page = "body";
    if (action.type === "ai_summarize") {
      await run();
      assert.ok(requests.at(-1).prompt.endsWith("[body]"));
      page = "";
    }
    const missing = await run();
    assert.equal(missing.error, "ai-no-text");
    assert.equal(missing.stop, true);
  }
});

test("语言解析能报出「是哪一级决定的」", () => {
  // 用户选了「自动」却拿到日语时，只给一个最终语言名是查不出原因的 ——
  // 必须知道是动作里写死了、扩展界面语言、还是浏览器界面语言。
  const takeBlock = (decl) => {
    const s = background.indexOf(`const ${decl} = {`);
    assert.notEqual(s, -1, `找不到 ${decl}`);
    return background.slice(s, background.indexOf("\n};", s) + 3);
  };
  const takeFn = (name) => {
    const s = background.indexOf(`function ${name}(`);
    assert.notEqual(s, -1, `找不到 ${name}`);
    const end = /\r?\n\}\r?\n/.exec(background.slice(s));
    return background.slice(s, s + end.index + end[0].length);
  };
  const src = [
    takeBlock("AI_LANGUAGE_NAMES"),
    takeFn("resolveLanguageName"),
    takeFn("resolveAiOutputLanguageDetailed"),
  ].join("\n");
  const detailed = (uiLang) =>
    new Function("chrome", `${src}\nreturn resolveAiOutputLanguageDetailed;`)({ i18n: { getUILanguage: () => uiLang } });

  // 动作里写死了 → 以动作为准，来源标 action
  const a = detailed("zh-CN")("ja", "auto");
  assert.equal(a.name, "Japanese");
  assert.equal(a.source, "action");
  assert.equal(a.sourceValue, "ja");
  // 动作是 auto、界面语言手动设过 → 来源标 interface
  const b = detailed("ja")("auto", "zh_CN");
  assert.equal(b.name, "Simplified Chinese");
  assert.equal(b.source, "interface");
  // 都选自动 → 落到浏览器界面语言，来源标 browser（这正是「选了自动却出日语」的现场）
  const c = detailed("ja")("auto", "auto");
  assert.equal(c.name, "Japanese");
  assert.equal(c.source, "browser");
  assert.equal(c.sourceValue, "ja");
  // 三者都拿不到 → 回退英语
  const d = detailed("")("auto", "auto");
  assert.equal(d.source, "browser");
  assert.equal(d.name, "English");

  // 诊断卡必须把这条信息展示出来，否则用户无从排查
  assert.ok(background.includes("out.aiLanguage = lang.name"), "probeAiContexts 没有回报解析出的语言");
  assert.ok(background.includes("out.aiLanguageSource = lang.source"), "probeAiContexts 没有回报语言来源");
  assert.ok(background.includes("out.browserUiLanguage"), "probeAiContexts 没有回报浏览器界面语言");
  const optionsJs = read("extension/options.js");
  assert.ok(optionsJs.includes("probe.aiLanguage"), "诊断卡没有展示 AI 输出语言");
  assert.ok(optionsJs.includes("probe.browserUiLanguage"), "诊断卡没有展示浏览器界面语言");
});

test("模板不再重复弹系统通知", () => {
  const messages = [];
  for (const tpl of TPL) {
    for (const chain of [tpl, tpl.companion].filter(Boolean)) {
      for (const action of chain.build(key => key)) {
        if (action.type === "show_notification") messages.push([tpl.key, action.text]);
      }
    }
  }
  assert.deepEqual(messages, [
    ["askAiSelection", "tmpl_askAiSelection_elseMsg"],
    ["pomodoroTimer", "tmpl_pomodoroTimer_msg"],
  ]);

  // 随之失效的文案不应留在 locale 里
  const en = JSON.parse(read("extension/_locales/en/messages.json"));
  const deadKeys = [
    "tmpl_webEditor_done", "tmpl_extractMedia_done", "tmpl_privacyWipe_done", "tmpl_copyMarkdown_done",
    "tmpl_snapshot_done", "tmpl_sidePanelCompanion_done", "tmpl_workflowAiResearch_done",
    "tmpl_workflowReadLater_done", "tmpl_aiKnowledgeCard_done", "tmpl_workflowDevClean_done",
    "tmpl_workflowCleanWorkspace_done", "tmpl_pureReader_done", "tmpl_workstationLaunch_done",
    "tmpl_pipelineSummarySpeak_done", "tmpl_reloadThenExtract_done",
  ];
  const stillThere = deadKeys.filter((k) => en[k]);
  assert.deepEqual(stillThere, [], `这些文案已无人引用，应删除：${stillThere.join(", ")}`);
});

test("复制标签页信息和模板只把结果交给扩展剪贴板，网页仅收到状态", async () => {
  const writes = [], notices = [];
  const tab = { id: 1, title: "Notes", url: "https://example.org/" };
  const ctx = createChainTestContext({
    copyInExtension: async text => writes.push(text),
    sendToContent: async (_, message) => notices.push(message),
  });
  const actions = [
    { type: "copy_title" }, { type: "copy_url" }, { type: "copy_as_markdown" },
    { type: "copy_text", text: "{title} {output}" },
  ];
  for (const action of actions) {
    const result = await ctx.executeAction(tab, action, { lastOutput: "private" });
    assert.equal(result.output, writes.at(-1));
  }
  assert.deepEqual(writes, [tab.title, tab.url, "[Notes](https://example.org/)", "Notes private"]);
  ctx.copyInExtension = async () => { throw new Error("Write denied"); };
  const failed = await ctx.executeAction(tab, { type: "copy_text", text: "private" });
  assert.equal(failed.error.message, "Write denied");
  assert.equal(failed.output, "private");
  assert.deepEqual(notices.map(n => n.isError), [false, false, false, false, true]);
  assert.ok(notices.every(n => n.action === "show_extension_notification"));
  assert.doesNotMatch(JSON.stringify(notices), /private|example\.org|Notes/);
});

test("提取动作支持 noCopy，避免中间结果先占剪贴板", async () => {
  const writes = [];
  const ctx = createChainTestContext({
    copyInExtension: async text => writes.push(text),
    sendToContent: async (_, msg) => {
      if (msg.action === "show_extension_notification") {
        assert.equal(msg.text, undefined);
        return;
      }
      return { success: true, output: msg.action };
    },
  });
  for (const type of ["extract_all_links", "extract_all_images", "extract_emails", "extract_selector"]) {
    const output = await ctx.executeAction(chainTestTab, { type, noCopy: true });
    assert.equal(output.output, type);
    await ctx.executeAction(chainTestTab, { type });
  }
  assert.deepEqual(writes, ["extract_all_links", "extract_all_images", "extract_emails", "extract_selector"]);
  ctx.sendToContent = async () => ({ success: false, error: "Unavailable" });
  assert.equal((await ctx.executeAction(chainTestTab, { type: "extract_all_links", noCopy: true })).error.message, "Unavailable");
  assert.equal((await ctx.executeAction(chainTestTab, { type: "scroll_to_top" })).error.message, "Unavailable");
  const optionsSrc = read("extension/options.js");
  const extractMedia = TPL.find(tpl => tpl.key === "extractMedia").build();
  for (const type of ["extract_all_images", "extract_all_links"]) {
    assert.equal(extractMedia.find(action => action.type === type)?.noCopy, true, type);
  }
  // 参数要有界面开关，不能只靠模板写死
  assert.ok(optionsSrc.includes("extract-nocopy-check"), "缺少 noCopy 的界面开关");
  assert.ok(optionsSrc.includes('data-param="noCopy"'), "缺少 noCopy 开关的事件处理");
});

test("摘录卡片模板先检查选区并加入阅读清单", () => {
  const tpl = TPL.find(tpl => tpl.key === "noteClipper");
  assert.deepEqual(Array.from(tpl.build(), action => action.type), ["if_has_selection", "copy_text", "read_later"]);
  assert.equal(tpl.descKey, "tmpl_noteClipper_desc");
});

test("AI 动作清单在所有判定 AI 徽章的地方保持一致", () => {
  const requiresAi = vm.runInNewContext(read("extension/shortcuts.js") + "\nrequiresAi");
  for (const [, name, type] of objectBlock(background, "ACTION_TYPES").matchAll(/^\s+(\w+):\s*"(\w+)"/gm)) {
    assert.equal(requiresAi(type), name.startsWith("AI_"), type);
  }
  for (const file of ["options.js", "sidepanel.js", "action-help.js"]) {
    assert.ok(read(`extension/${file}`).includes("requiresAi("), file);
  }
});

test("支持完整的 Chrome 自动化 API 扩展 (webNavigation, contentSettings, topSites, 102+ 动作)", () => {
  const manifest = JSON.parse(read("extension/manifest.json"));
  assert.ok(manifest.permissions.includes("webNavigation"), "manifest 缺少 webNavigation 权限");
  assert.ok(manifest.permissions.includes("contentSettings"), "manifest 缺少 contentSettings 权限");
  assert.ok(manifest.permissions.includes("topSites"), "manifest 缺少 topSites 权限");

  assert.ok(background.includes("chrome.webNavigation.onHistoryStateUpdated"), "background 缺少 SPA 路由监听");
  assert.ok(background.includes("toggleContentSetting"), "background 缺少 toggleContentSetting 辅助函数");

  const bg = actionValues(background);
  assert.ok(bg.size >= 102, `动作数量应达到至少 102 个，当前为: ${bg.size}`);
  assert.ok(bg.has("toggle_site_javascript"), "缺少 toggle_site_javascript 动作");
  assert.ok(bg.has("toggle_site_images"), "缺少 toggle_site_images 动作");
  assert.ok(bg.has("toggle_site_popups"), "缺少 toggle_site_popups 动作");
  assert.ok(bg.has("open_top_sites"), "缺少 open_top_sites 动作");
  assert.ok(bg.has("wait_for_navigation"), "缺少 wait_for_navigation 动作");
});

test("options.html 与 options.js 包含端侧 AI 状态检测与提醒机制", () => {
  const optionsHtml = read("extension/options.html");
  assert.ok(optionsHtml.includes('id="checkAiStatusBtn"'), "options.html 缺少 checkAiStatusBtn 按钮");
  assert.ok(optionsHtml.includes('data-i18n-title="btn_checkAiStatus"'), "checkAiStatusBtn 缺少本地化标题属性");

  const optionsJs = read("extension/options.js");
  assert.ok(optionsJs.includes("checkAiStatusBtn"), "options.js 缺少 checkAiStatusBtn 事件监听");
  assert.ok(optionsJs.includes("badge_requiresAi"), "options.js 缺少 badge_requiresAi 提示徽章");
  assert.ok(optionsJs.includes("hint_aiRequirement"), "options.js 缺少 hint_aiRequirement 配置要求引导");
});

test("background.js 包含端侧 Prompt API 委托与异常兜底", () => {
  const bg = read("extension/background.js");
  assert.ok(bg.includes("queryPromptAI(prompt, systemPrompt = \"\", tabId = null, signal = null)"), "queryPromptAI 必须支持 tabId 与 signal 参数传递");
  assert.ok(bg.includes("chrome.scripting.executeScript"), "queryPromptAI 必须在 SW 无 AI 时委托 tabId 执行");
  assert.ok(bg.includes("msg_noTopSites"), "open_top_sites 必须包含空历史记录兜底提示");
  assert.ok(bg.includes("showSystemNotification(msg,"), "toggleContentSetting 必须包含系统通知兜底");
});

test("AI 检测读取 Chrome 新旧接口，缺少接口时不会误报就绪", async () => {
  const source = read("extension/ai-availability.js");
  const probe = context => vm.runInNewContext(source + "\nreadAiAvailability()", context);
  assert.equal(await probe({}), null);
  assert.equal(await probe({ LanguageModel: {} }), null);
  assert.equal(await probe({ ai: { languageModel: { capabilities: () => ({ available: "readily" }) } } }), "readily");
  for (const state of ["downloadable", "downloading", "available", "unavailable"]) {
    assert.equal(await probe({ LanguageModel: { availability: async () => state } }), state);
  }
  assert.match(await probe({ LanguageModel: { availability() { throw Error("offline"); } } }), /offline/);
});

test("Prompt API 的可用性枚举必须新旧两套都认", () => {
  // 这条用例的理由：LanguageModel.availability() 返回
  // available / downloadable / downloading / unavailable，
  // 而旧的 ai.languageModel.capabilities() 返回 readily / after-download / no。
  // 此前只比较旧值，于是 "unavailable" 落进 else 分支被当成「已就绪」——
  // 状态检测会对着一个根本跑不了的浏览器报「✅ 已就绪」，然后 create() 抛错。
  // 所以这里必须真的把归一化函数抠出来，把两套取值都喂进去。
  const normalize = vm.runInNewContext(read("extension/ai-availability.js") + "\nnormalizeAiAvailability");

  // 新 API 取值
  assert.equal(normalize("available"), "ready");
  assert.equal(normalize("downloadable"), "downloadable");
  assert.equal(normalize("downloading"), "downloading");
  assert.equal(normalize("unavailable"), "unavailable");
  // 旧 API 取值
  assert.equal(normalize("readily"), "ready");
  assert.equal(normalize("after-download"), "downloadable");
  assert.equal(normalize("no"), "unavailable");
  // 认不出的值不能算「就绪」
  assert.equal(normalize("something-new"), "unknown");
  assert.notEqual(normalize("unavailable"), "ready");

  // 两个调用点都必须用它，不能各自写一套比较
  const options = read("extension/options.js");
  assert.ok(background.includes("normalizeAiAvailability("), "background.js 必须用归一化函数");
  assert.ok(options.includes("normalizeAiAvailability("), "options.js 的 AI 状态检测必须用归一化函数");
  // 旧写法的痕迹不该再出现在可用性比较里
  for (const file of ["extension/background.js", "extension/options.js"]) {
    assert.equal(read(file).includes('=== "after-download"'), false, `${file} 仍在直接比较旧的 after-download`);
    assert.equal(read(file).includes('=== "no"'), false, `${file} 仍在直接比较旧的 "no"`);
  }
});

test("background.js 和 options.js 完整支持端侧 AI 与 TTS 语言和参数配置", () => {
  const bg = read("extension/background.js");
  const opt = read("extension/options.js");

  // Language mapping & TTS tags in background
  assert.ok(bg.includes("resolveLanguageName"), "background.js 缺少 resolveLanguageName 辅助函数");
  assert.ok(bg.includes("BCP47_LANGUAGE_TAGS"), "background.js 缺少 BCP47_LANGUAGE_TAGS 语言映射表");
  assert.ok(bg.includes("action.targetLang"), "background.js AI_TRANSLATE 缺少 action.targetLang");
  assert.ok(bg.includes("action.summaryLang"), "background.js AI_SUMMARIZE 缺少 action.summaryLang");
  assert.ok(bg.includes("action.explainLang"), "background.js AI_EXPLAIN 缺少 action.explainLang");
  assert.ok(bg.includes("action.format"), "background.js AI_SUMMARIZE 缺少 action.format");
  assert.ok(bg.includes("action.style"), "background.js AI_EXPLAIN/TRANSLATE 缺少 action.style");
  assert.ok(bg.includes("action.preferOutput"), "background.js SPEAK_SELECTION 缺少 action.preferOutput");

  // Options page UI controls and event bindings
  assert.ok(opt.includes("SUPPORTED_LANGUAGES"), "options.js 缺少 SUPPORTED_LANGUAGES 定义");
  assert.ok(opt.includes("generateLanguageOptions"), "options.js 缺少 generateLanguageOptions 辅助函数");
  assert.ok(opt.includes("ai-target-lang-select"), "options.js 缺少 ai-target-lang-select 控件");
  assert.ok(opt.includes("ai-translate-style-select"), "options.js 缺少 ai-translate-style-select 控件");
  assert.ok(opt.includes("ai-summary-lang-select"), "options.js 缺少 ai-summary-lang-select 控件");
  assert.ok(opt.includes("ai-summary-format-select"), "options.js 缺少 ai-summary-format-select 控件");
  assert.ok(opt.includes("ai-explain-lang-select"), "options.js 缺少 ai-explain-lang-select 控件");
  assert.ok(opt.includes("ai-explain-style-select"), "options.js 缺少 ai-explain-style-select 控件");
  assert.ok(opt.includes("tts-lang-select"), "options.js 缺少 tts-lang-select 控件");
  assert.ok(opt.includes("tts-rate-input"), "options.js 缺少 tts-rate-input 控件");
  assert.ok(opt.includes("tts-prefer-output-check"), "options.js 缺少 tts-prefer-output-check 控件");
  assert.ok(opt.includes("translate-page-lang-select"), "options.js 缺少 translate-page-lang-select 控件");
  assert.ok(opt.includes("search-prefer-output-check"), "options.js 缺少 search-prefer-output-check 控件");

  const sp = read("extension/sidepanel.js");
  assert.ok(opt.includes("hasAi"), "options.js 动作链卡片缺少 AI 标识感知");
  assert.ok(sp.includes("hasAi"), "sidepanel.js 缺少 AI 标识感知");
});

// --- 打磨稿落地的证人判据 ---
// 每条都对应一个真实踩过的坑；写完先故意破坏一次确认它会红，
// 不然它只是装饰（见「不变量测试要故意破坏一次」）。

test("带占位符的句子不许在调用点自己 replace", () => {
  // chrome.i18n.getMessage 不传替换参数时会把 $1 删掉再返回，
  // 所以 t(key).replace("$1", v) 永远替换不到东西 —— 这就是「ms」「个动作」事故的成因。
  for (const file of ["extension/options.js", "extension/content.js", "extension/sidepanel.js", "extension/background.js"]) {
    const src = read(file);
    const hits = src
      .split("\n")
      .map((l, i) => [i + 1, l])
      .filter(([, l]) => !l.trim().startsWith("//") && !l.trim().startsWith("*") && /replace\(\s*["']\$1["']/.test(l));
    assert.deepEqual(hits, [], `${file} 仍在调用点自己拼占位符；请改用 t(key, fallback, args)`);
  }
});

test("各入口共用 Chrome 翻译，替换参数只处理一次", () => {
  const ctx = vm.createContext({ chrome: { i18n: {
    getMessage: (key, args) => key === "native" ? `n=${args[0]}` : "",
  } } });
  vm.runInContext(read("extension/i18n.js"), ctx);
  assert.equal(ctx.t("native", "", ["$2", "bad"]), "n=$2");
  assert.equal(ctx.t("missing", "x=$1", 0), "x=0");
  ctx.localeOverrideMap = { native: "$1 / $2" };
  assert.equal(ctx.t("native", "", ["$2", "ok"]), "$2 / ok");
  for (const file of ["options.html", "sidepanel.html", "background.js"]) {
    assert.ok(read("extension/" + file).includes('"i18n.js"'), file);
  }
});

test("跟随 Chrome 不读语言包，切换时忽略旧响应，失败后可重试", async () => {
  const ctx = vm.createContext({ chrome: { i18n: { getMessage: () => "native" } } });
  vm.runInContext(read("extension/i18n.js"), ctx);
  let calls = 0;
  let finish;
  const readPack = () => {
    calls++;
    return new Promise(resolve => { finish = resolve; });
  };
  await ctx.loadLocaleMessages("auto", readPack);
  assert.equal(calls, 0);
  const first = ctx.loadLocaleMessages("ar", readPack);
  const second = ctx.loadLocaleMessages("ar", readPack);
  assert.equal(calls, 1);
  await ctx.loadLocaleMessages("de", async () => ({ title: "Deutsch" }));
  finish({ title: "old" });
  await Promise.all([first, second]);
  assert.equal(ctx.t("title"), "Deutsch");
  await ctx.loadLocaleMessages("fr", async () => { throw Error("offline"); });
  assert.equal(ctx.t("title"), "native");
  await ctx.loadLocaleMessages("fr", async () => ({ title: "Français" }));
  assert.equal(ctx.t("title"), "Français");
  await ctx.loadLocaleMessages("auto", readPack);
  assert.equal(ctx.t("title"), "native");
});

test("提示弹层不 anchored 在顶部", () => {
  // 右上角是主按钮的位置，提示一停 3 秒就把它们盖住
  const src = read("extension/options.js");
  assert.ok(!src.includes('"toast-container position-fixed top-0'), "提示容器又回到了顶部");
  assert.ok(src.includes("toast-container position-fixed bottom-0"), "提示容器应锚在底部右侧");
});

test("可见的徽章颜色不写在 JS 内联样式里", () => {
  // 内联样式任何主题都够不着：侧边栏暗色的三处漏网有两处就是这么来的
  for (const file of ["extension/options.js", "extension/sidepanel.js"]) {
    const src = read(file);
    const hits = src
      .split("\n")
      .map((l, i) => [i + 1, l])
      .filter(([n, l]) => /class="[^"]*(badge|chip)[^"]*"[^>]*style="[^"]*(background|color)\s*:\s*(#|rgba?\()/.test(l));
    assert.deepEqual(hits, [], `${file} 的徽章又用内联颜色：${hits.map((h) => h[0]).join(", ")}`);
  }
});

test("破坏性动作的回执说清了对象并给了退路", () => {
  const src = read("extension/batch.js");
  // 删除链：确认文案是一个完整句子，回执带撤销，而不是复用按钮标签
  assert.ok(src.includes('t("confirm_deleteChain"'), "删除链没有用整句确认文案");
  assert.ok(src.includes('t("toast_deletedChain"'), "删除回执没有写出被删的是哪条链");
  assert.ok(src.includes('t("toast_undo"'), "删除回执没有撤销");
  assert.ok(!/showMessage\(t\("card_delete", "删除"\)\)/.test(src), "删除回执又变回按钮标签两个字");
  // 删一个动作同样要能反悔
  assert.ok(read("extension/options.js").includes('t("toast_removedAction"'), "移除单个动作没有回执");
});

test("被截断的文本有等价的全量出口", () => {
  // .chain-title 是 nowrap+ellipsis，没有 title 就只看得见前半段
  const src = read("extension/options.js");
  assert.ok(/class="chain-title"[^>]*\stitle=/.test(src), "链名被截断但没有 title 出口");
});

test("每个带 id 的表单控件都有可访问名", () => {
  // 标签写在 <label> 里但没 for，等于读屏软件读不到
  for (const htmlFile of ["extension/options.html", "extension/sidepanel.html", "extension/prompt.html"]) {
    const src = read(htmlFile);
    const ids = [...src.matchAll(/<(?:input|select|textarea)\b[^>]*\bid="([^"]+)"/g)].map((m) => m[1]);
    const unlabeled = ids.filter((id) => {
      const hasFor = new RegExp(`<label[^>]*for="${id}"`).test(src);
      const tag = new RegExp(`<[a-z]+[^>]*id="${id}"[^>]*>`).exec(src)?.[0] || "";
      const hasAria = /aria-label=/.test(tag);
      const isHidden = /type="hidden"| hidden[ />]/.test(tag);
      return !(hasFor || hasAria || isHidden);
    });
    assert.deepEqual(unlabeled, [], `${htmlFile} 里这些控件没有可访问名：${unlabeled.join(", ")}`);
  }
});

test("从扩展页面发起的运行必须要求一个真实网页", () => {
  // 设置页/侧边栏不是标签页，sender.tab 为空；没有这条守卫时链会打在自己身上，
  // 实测「放大」把设置页缩放推到了 2.0
  const bg = read("extension/background.js");
  assert.ok(bg.includes("request.expectWebTab"), "background 不再拒绝无网页目标的运行");
  assert.ok(bg.includes("noWebTab"), "background 没有报出「没有可作用的网页」这个状态");
  for (const page of ["extension/options.js", "extension/sidepanel.js"]) {
    assert.ok(read(page).includes("expectWebTab: true"), `${page} 发起的运行没有要求真实网页`);
  }
});

test("方向与 RTL 语言表只有一份", () => {
  // 设置页镜像 RTL，侧边栏以前从不设 dir —— 同一串阿语在两个表面两种排法
  const shared = read("extension/direction.js");
  assert.ok(shared.includes("const RTL_LOCALES"), "direction.js 丢了 RTL 语言表");
  assert.ok(shared.includes("function applyTextDirection("), "direction.js 丢了方向函数");
  assert.ok(!read("extension/options.js").includes("const RTL_LOCALES"), "options.js 又留了一份自己的 RTL 表");
  for (const page of ["extension/options.js", "extension/sidepanel.js"]) {
    assert.ok(read(page).includes("applyTextDirection("));
    assert.ok(read(page).includes("applyI18n()"));
  }
  for (const htmlFile of ["extension/options.html", "extension/sidepanel.html"]) {
    assert.ok(read(htmlFile).includes("direction.js"), `${htmlFile} 没有加载共享脚本`);
  }
});

test("承重的文字颜色对得上对比度", () => {
  // 这些配对是实测翻车过的：灰字压在被调深的胶囊底色上只有 2.36:1。
  // 用算的，不开浏览器，所以 CI 的干净克隆里也能跑。
  const css = read("extension/theme.css") + read("extension/options.css");
  const hex = (h) => {
    const v = h.replace("#", "");
    return [0, 2, 4].map((i) => parseInt(v.slice(i, i + 2), 16));
  };
  const lum = (c) => {
    const f = (v) => (v /= 255) <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4);
    return 0.2126 * f(c[0]) + 0.7152 * f(c[1]) + 0.0722 * f(c[2]);
  };
  const ratio = (a, b) => {
    const [l1, l2] = [lum(hex(a)), lum(hex(b))].sort((x, y) => y - x);
    return (l1 + 0.05) / (l2 + 0.05);
  };
  const tokens = (block) => {
    const at = css.indexOf(block);
    assert.notEqual(at, -1, `找不到 ${block}`);
    const body = css.slice(at, css.indexOf("}", at));
    return Object.fromEntries([...body.matchAll(/(--[\w-]+):\s*(#[0-9a-fA-F]{3,8})/g)].map((m) => [m[1], m[2]]));
  };
  const light = tokens(":root {");
  const dark = tokens('html[data-bs-theme="dark"] {');
  // 承载信息的灰字：正文要求 4.5:1
  for (const [mode, t] of Object.entries({ light, dark })) {
    assert.ok(ratio(t["--ink-2"], t["--bg-tint"]) >= 4.5, `${mode} --ink-2 on --bg-tint = ${ratio(t["--ink-2"], t["--bg-tint"]).toFixed(2)}`);
    assert.ok(ratio(t["--ink-3"], t["--bg-tint"]) >= 4.5, `${mode} --ink-3 on --bg-tint = ${ratio(t["--ink-3"], t["--bg-tint"]).toFixed(2)}`);
    assert.ok(ratio(t["--brand-ink"], t["--brand-soft"]) >= 4.5, `${mode} 快捷键徽章对比不足`);
    // 拖拽把手是重复出现的非文本线索，按 3:1 判
    assert.ok(ratio(t["--ink-deco"], t["--card"]) >= 3, `${mode} 拖拽把手低于 3:1`);
  }
});

test("暗色下的嵌套面要能看出层级", () => {
  // 亮色靠投影把卡片从面板里托起来，暗色没有这件事：嵌套面一旦和容器同色，
  // 模板库看起来就是一个空面板（实测 templateCardVsModal 1.00）。
  const css = read("extension/theme.css") + read("extension/options.css");
  const hex = (h) => {
    const v = h.replace("#", "");
    return [0, 2, 4].map((i) => parseInt(v.slice(i, i + 2), 16));
  };
  const lum = (c) => {
    const f = (v) => (v /= 255) <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4);
    return 0.2126 * f(c[0]) + 0.7152 * f(c[1]) + 0.0722 * f(c[2]);
  };
  const ratio = (a, b) => {
    const [l1, l2] = [lum(hex(a)), lum(hex(b))].sort((x, y) => y - x);
    return (l1 + 0.05) / (l2 + 0.05);
  };
  const at = css.indexOf('html[data-bs-theme="dark"] {');
  assert.notEqual(at, -1, "找不到暗色 token 块");
  const body = css.slice(at, css.indexOf("}", at));
  const token = (name) => {
    const m = body.match(new RegExp(name + ":\\s*#([0-9a-fA-F]{6})"));
    assert.ok(m, `暗色 token ${name} 不见了`);
    return m[0].split(":")[1].trim();
  };
  const surface2 = token("--surface-2");
  const card = token("--card");
  const page = token("--bg");
  assert.ok(ratio(surface2, card) >= 1.15, `嵌套面只比容器亮 ${ratio(surface2, card).toFixed(2)}`);
  assert.ok(ratio(card, page) >= 1.05, "卡片和页面底色分不开");
  // 光有 token 不算：得真的挂在这些选择器上
  const applies = (selector, value) => {
    const i = css.indexOf(`html[data-bs-theme="dark"] ${selector}`);
    assert.notEqual(i, -1, `暗色没有 ${selector} 规则`);
    const rule = css.slice(i, css.indexOf("}", i));
    assert.ok(rule.includes(value), `${selector} 没有用 ${value}`);
  };
  applies(".template-card,", "var(--surface-2)");
  applies(".action-picker-item,", "var(--surface-2)");
  applies(".action-config,", "var(--surface-2)");
  applies(".chain-info-panel,", "var(--surface-2)");
  applies(".template-actions-flow", "var(--card)");
  // 嵌套面是新底色，压在新底色上的字要重新量一次
  assert.ok(ratio(token("--ink-2"), surface2) >= 4.5, "灰字压不住嵌套面");
  assert.ok(ratio(token("--ink-deco"), surface2) >= 3, "嵌套面上的拖拽把手太暗");
});


test("卡片上的「运行」和「编辑」不能挤在同一个按钮里", () => {
  // 事件代理先认 execute-btn，两个类同时出现时「添加动作」会去运行一条空链，
  // 编辑器根本打不开。
  const both = /class="[^"]*execute-btn[^"]*edit-chain-btn[^"]*"|class="[^"]*edit-chain-btn[^"]*execute-btn[^"]*"/;
  assert.ok(!both.test(options), "空链入口同时带了 execute-btn 和 edit-chain-btn");
});

test("扩展内的停止按钮能叫停正在执行的链", () => {
  assert.match(read("extension/run-feedback.js"), /action: "cancelChainRun"/);
  assert.match(background, /request\.action === "cancelChainRun"\) \{[^}]*stopChain\(request\.runId\)/, "停止消息没有接入执行器");
  // finally 里要读 cancelledRun：声明若落在 try 内，收尾时直接 ReferenceError
  const fn = background.slice(background.indexOf("async function executeChain("), background.indexOf("async function sendToContent("));
  const decl = fn.indexOf("let cancelledRun");
  assert.ok(decl > -1 && decl < fn.indexOf("try {"), "cancelledRun 声明在 try 里面，finally 读不到");
});

test("编辑页自动保存只提交当前链，不覆盖其他链", () => {
  // Editor autosave used to send the whole config; a template added from the
  // side panel was silently overwritten by the next name keystroke.
  assert.match(options, /action: "saveChains"/, "编辑页没有按链保存");
  assert.match(options, /pendingChainSaves/, "编辑页没有记录待保存的链");
  assert.match(background, /request\.action === "saveChains"/, "后台不认按链保存");
  const saveChains = background.slice(background.indexOf('request.action === "saveChains"'), background.indexOf('request.action === "executeChain"'));
  assert.match(saveChains, /const config = await getConfig\(\)/, "按链保存没有读取最新配置");
  assert.match(saveChains, /config\.chains\[key\] = chain/, "按链保存没有合并到最新配置");
  assert.match(saveChains, /if \(!config\.chains\[key\]\) continue/, "按链保存会复活已删除的链");
});

test("整份保存要保留外部新增链并串行化", () => {
  assert.match(options, /knownChainKeys:\s*\[\.\.\.knownChainKeys\]/, "设置页整份保存没有携带已知链快照");
  assert.match(background, /knownChainKeys/, "后台整份保存没有接收已知链快照");
  assert.match(background, /known\.has\(key\).*incoming\.chains\[key\]/, "后台没有区分本地删除与外部新增");
  assert.match(background, /let configWriteQueue = Promise\.resolve\(\)/, "后台配置写入没有串行队列");
  assert.match(background, /await withConfigWrite\(/, "后台读写没有走串行队列");
});

test("子链失败必须累计到父链并保留出错的步骤", async () => {
  const chains = {
    child: { name: "Child", actions: [{ type: "click_element", selector: "#missing" }] },
    inline: { name: "Inline", actions: [{ type: "run_chain", chainKey: "child" }] },
    next: { name: "Next", actions: [], nextChainKey: "child" },
  };
  const history = [];
  const ctx = createChainTestContext({
    getConfig: async () => ({ chains }),
    appendRunHistory: async entry => { history.push(entry); },
  });
  for (const key of ["inline", "next"]) {
    const result = await ctx.executeChain(key, { tabId: chainTestTab.id });
    assert.equal(result.errorCount, 1);
    assert.equal(result.issue.nestedIssue.chainName, "Child");
    assert.equal(result.issue.nestedIssue.index, 1);
    assert.equal(result.issue.nestedIssue.type, "click_element");
    assert.ok(result.issue.nestedIssue.error);
    assert.equal(history.at(-1).status, "error");
  }
  assert.equal(history[0].steps[0].status, "error");
  assert.equal(history[0].steps[0].nestedIssue.chainName, "Child");
  assert.equal(history[1].issue.nestedIssue.chainName, "Child");
});

test("子链返回后仍可停止父链，后续动作和备用链不执行", { timeout: 1500 }, async () => {
  const messages = [];
  const ctx = createChainTestContext({
    getConfig: async () => ({chains: {child: {actions: []}, backup: {actions: [{type: "show_notification", text: "backup"}]}}}),
    showSystemNotification: async text => messages.push(text),
  });
  vm.runInContext(backgroundBetween("function sleep(ms, signal)", "chrome.runtime.onMessage.addListener("), ctx);
  const pending = ctx.executeChain("parent", {chain: {actions: [
    {type: "run_chain", chainKey: "child"}, {type: "wait", delay: 600},
    {type: "show_notification", text: "after"},
  ], fallbackChainKey: "backup"}});
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(ctx.stopChain(), true);
  assert.equal((await pending).cancelled, true);
  assert.equal(ctx.stopChain(), false);
  assert.deepEqual(messages, []);
});

test("调用、成功、条件和失败分支传递输出副本，子链变量不会改写父链", async () => {
  const messages = [];
  let reads = 0;
  const note = (text, outputVar) => ({type: "show_notification", text, outputVar});
  const chains = {
    child: {actions: [note("child:{output}/{var:item}", "item")]},
    fail: {actions: [note("failure:{errorCount}/{output}/{item}")]},
  };
  const ctx = createChainTestContext({
    getConfig: async () => { reads++; return {chains}; },
    showSystemNotification: async text => messages.push(text),
  });
  const call = {type: "run_chain", chainKey: "child"};
  const run = (step, route = {}) => ctx.executeChain("root", {inlineFeedback: true, chain: {
    actions: [note("first", "item"), note("second"), step], ...route,
  }});
  await run(call, {nextChainKey: "child", passOutput: false});
  await run({...call, passOutput: false}, {nextChainKey: "child"});
  await run({type: "if_output_matches", pattern: "missing", elseChainKey: "child"}, {nextChainKey: "fail"});
  await run({type: "if_output_matches", pattern: "/[/"}, {fallbackChainKey: "fail", passOutput: false});
  assert.equal(reads, 4, "One configuration read per run, including all branches");
  assert.deepEqual(messages.filter(m => m.includes(":")), [
    "child:second/first", "child:/{var:item}", "child:/{var:item}", "child:second/first",
    "child:second/first", "failure:1/second/first",
  ]);
  const variables = {url: "custom url", clipboard: "stored", selection: "saved", output: "old"};
  assert.equal(await ctx.expandTemplate("{url} {var:url} {var:clipboard} {var:selection} {output} {constructor}",
    {url: "https://example.org/"}, {ctx: {variables, lastOutput: ""}}), "https://example.org/ custom url stored saved  {constructor}");
});

test("缺失引用、循环与深度超限记入运行结果，显式允许继续时保留子链原因", async () => {
  const calls = [];
  const call = chainKey => ({type: "run_chain", chainKey});
  const after = {type: "show_notification", text: "after"};
  const chains = {root: {actions: [call("child"), after]}, child: {actions: [], nextChainKey: "root"}};
  const ctx = createChainTestContext({
    getConfig: async () => ({chains}), t: key => key,
    showSystemNotification: async text => calls.push(text),
  });
  const run = () => ctx.executeChain("root", {inlineFeedback: true});
  assert.equal((await run()).issue.nestedIssue.nestedIssue.error, "workflow_cycle");
  ctx.MAX_CHAIN_DEPTH = 1;
  assert.equal((await run()).issue.nestedIssue.error, "workflow_depthLimit");
  ctx.MAX_CHAIN_DEPTH = 20;
  delete chains.child;
  assert.equal((await run()).issue.nestedIssue.error, "launcher_notFound");
  assert.deepEqual(calls, []);
  chains.root.actions[0].continueOnError = true;
  const continued = await run();
  assert.equal(continued.errorCount, 0);
  assert.equal(continued.issue.nestedIssue.error, "launcher_notFound");
  assert.deepEqual(calls, ["after"]);
});

test("定时和倒计时的纯文字提醒无需网页，引用网页标题时仍要求目标", async () => {
  const calls = [], chains = { demo: { scheduleMinutes: 3, countdownSeconds: 30, actions: [{type: "show_notification", text: "Break"}] } };
  let alarm, tabId;
  const ctx = createChainTestContext({
    chrome: { alarms: { onAlarm: {addListener: fn => {alarm = fn;}}, clear: async () => {}, get: async () => null },
      storage: {local: {set: async () => {}}} },
    resolveUserRunContext: async () => ({tabId}),
    getConfig: async () => ({chains}),
    withConfigWrite: fn => fn(),
    showSystemNotification: async () => calls.push("missing"),
  });
  ctx.executeChain = async (key, context) => calls.push([key, context.tabId, context.noFocus]);
  vm.runInContext(backgroundBetween("async function runScheduledChain(", "// --- Auto-run trigger"), ctx);
  for (const name of ["chain:demo", "countdown:demo"]) await alarm({name, periodInMinutes: 3});
  chains.demo.actions[0].text = "";
  chains.demo.countdownSeconds = 30;
  await alarm({name: "countdown:demo"});
  assert.ok(!("countdownSeconds" in chains.demo));
  await alarm({name: "chain:demo", periodInMinutes: 3});
  tabId = 87;
  await alarm({name: "chain:demo", periodInMinutes: 3});
  assert.deepEqual(calls, [["demo", undefined, true], ["demo", undefined, true], "missing", ["demo", 87, true]]);
});

test("倒计时先清零再运行，旧事件不会删除重设的计时或运行已关闭的周期任务", async () => {
  let alarm, pending, runs = 0;
  const demo = {scheduleMinutes: 0, countdownSeconds: 20, actions: []};
  const ctx = createChainTestContext({
    chrome: { alarms: {onAlarm: {addListener: fn => {alarm = fn;}}, get: async () => pending},
      storage: {local: {set: async () => {}}} },
    withConfigWrite: fn => fn(),
    getConfig: async () => ({chains: {demo}}),
    resolveUserRunContext: async () => ({tabId: 42}),
  });
  vm.runInContext(backgroundBetween("async function runScheduledChain(", "// --- Auto-run trigger"), ctx);
  ctx.executeChain = async () => {
    runs++;
    assert.equal(demo.countdownSeconds, undefined);
    demo.countdownSeconds = 45;
    pending = {scheduledTime: 25000};
  };
  await alarm({name: "chain:demo", periodInMinutes: 1});
  demo.scheduleMinutes = 2;
  await alarm({name: "chain:demo", periodInMinutes: 1});
  const once = {name: "countdown:demo", scheduledTime: 20000};
  await alarm(once);
  await alarm(once);
  assert.equal(demo.countdownSeconds, 45);
  demo.countdownSeconds = 0;
  pending = undefined;
  await alarm(once);
  assert.equal(runs, 1);
});

test("网页加载与路由共用冷却，只在活动主文档匹配时运行，跳转后停止派发", async () => {
  const calls = [];
  let loaded, route, removed, now = 30000;
  const doc = {tabId: 4, frameId: 0, documentId: "a", documentLifecycle: "active", url: "https://example.com/post"};
  let current = doc;
  const config = {chains: {one: {autoRunPatterns: "example.com"}, two: {autoRunPatterns: "example.com"}}};
  const ctx = createChainTestContext({
    Date: {now: () => now}, getConfig: async () => config, isDockScriptActive: () => false,
    chrome: {tabs: {onCreated: {addListener() {}}, onRemoved: {addListener: fn => {removed = fn;}}},
      webNavigation: {getFrame: async () => current, onCompleted: {addListener: fn => {loaded = fn;}},
        onHistoryStateUpdated: {addListener: fn => {route = fn;}}}},
  });
  vm.runInContext(backgroundBetween("// --- Auto-run trigger", "// --- Omnibox trigger"), ctx);
  ctx.executeChain = async (key, options) => {
    assert.equal(options.config, config);
    calls.push(key);
  };
  await loaded({...doc, frameId: 1});
  await route({...doc, documentLifecycle: "prerender"});
  await loaded(doc);
  await route(doc);
  assert.deepEqual(calls, ["one", "two"]);
  now += 10001;
  ctx.executeChain = async key => { calls.push(key); current = {...doc, documentId: "b"}; };
  await route(doc);
  assert.deepEqual(calls, ["one", "two", "one"]);
  removed(4);
  await loaded(current);
  assert.deepEqual(calls, ["one", "two", "one", "one", "two"]);
});

test("侧边栏保留行间键盘导航", () => {
  const side = read("extension/sidepanel.js");
  const html = read("extension/sidepanel.html");
  const panel = html.slice(html.indexOf('id="panelResults"'), html.indexOf("<footer"));
  for (const list of ["chainsList", "suggestedTemplatesList", "templatesList"]) {
    assert.ok(panel.includes(`id="${list}"`), list);
  }
  const start = side.indexOf('getElementById("panelResults").addEventListener("keydown"');
  assert.ok(start >= 0);
  const block = side.slice(start, side.indexOf('searchInput?.addEventListener("input"', start));
  assert.match(block, /ArrowDown/, "缺少向下导航");
  assert.match(block, /ArrowUp/, "缺少向上导航");
  assert.match(block, /\.btn-run/, "导航没有落到显式运行按钮");
});

test("新增 DOM 自动化、交互输入与多标签导出动作三端一致且无 innerHTML 注入", () => {
  const content = read("extension/content.js");
  const shortcuts = read("extension/shortcuts.js");
  const newActions = [
    "copy_all_tabs",
    "prompt_input",
    "if_output_matches",
    "click_element",
    "fill_input",
    "extract_selector",
    "inject_css",
  ];
  for (const act of newActions) {
    assert.ok(background.includes(`"${act}"`), `background.js 缺少 ${act}`);
    assert.ok(options.includes(`"${act}"`), `options.js 缺少 ${act}`);
  }
  for (const domAct of ["click_element", "fill_input", "extract_selector", "pick_element"]) {
    assert.ok(content.includes(`"${domAct}"`), `content.js 缺少 ${domAct} 处理`);
  }
  const prompt = read("extension/prompt.js");
  const pickerFn = content.slice(content.indexOf("function startInspector("));
  assert.ok(!content.includes('"prompt_input"'), "运行时输入必须留在扩展页面");
  assert.ok(!content.includes('case "inject_css"'), "CSS 应通过扩展 API 切换");
  assert.ok(!prompt.includes("innerHTML") && prompt.includes("textContent"), "运行时输入标签必须以纯文本赋值");
  assert.ok(!pickerFn.includes("innerHTML"), "startInspector 不得使用 innerHTML");
  assert.ok(pickerFn.includes("textContent"), "startInspector 应使用 textContent");
  assert.ok(shortcuts.includes("bossKey") && shortcuts.includes("zenReaderCss"), "shortcuts.js 缺少新模板元数据");
});

test("编辑器高效增强与运行记录链路完整", () => {
  assert.ok(background.includes("async function appendRunHistory("), "background.js 缺少 appendRunHistory");
  assert.doesNotMatch(background, /request\.action === "getRunHistory"/);
  assert.match(read("extension/run-feedback.js"), /chrome\.storage\.local\.get\([^)]*hotkeyChainRunHistory/);
  assert.ok(background.includes('request.action === "clearRunHistory"'), "background.js 缺少 clearRunHistory 路由");
  assert.ok(background.includes('request.action === "startElementPicker"'), "background.js 缺少 startElementPicker 路由");

  const optionsHtml = read("extension/options.html");
  assert.ok(optionsHtml.includes('id="runHistoryBtn"'), "options.html 缺少 runHistoryBtn");
  assert.ok(optionsHtml.includes('id="runHistoryModal"'), "options.html 缺少 runHistoryModal");

  assert.ok(options.includes("actionPickerReplaceIndex"), "options.js 缺少动作替换模式");
  assert.ok(options.includes("function renderVarChips("), "options.js 缺少变量一键插入芯片");
  assert.ok(options.includes("async function moveAction("), "options.js 缺少上移/下移步骤函数");
  assert.ok(options.includes("async function duplicateAction("), "options.js 缺少复制步骤函数");
  assert.ok(options.includes("async function pickElementForAction("), "options.js 缺少点选元素函数");
});

test("从设置页创建模板时保留动作顺序、本地化文本和伴侣链引用", async () => {
  const ctx = vm.createContext({
    document: { getElementById: () => null }, t: key => key,
    dismissQuickStart() {}, knownChainKeys: new Set(), renderMainView() {}, libraryFiltered: () => false,
    showMessage(_text, failed) { assert.ok(!failed); },
  });
  vm.runInContext(read("extension/shortcuts.js"), ctx);
  vm.runInContext(read("extension/chain-list.js").split("function createChainList(")[0], ctx);
  vm.runInContext(options.match(/async function addToLibrary\([^]*?\n}/)[0], ctx);
  vm.runInContext(options.match(/async function addChainFromTemplate\([^]*?\n}/)[0], ctx);
  for (const tpl of TPL) {
    ctx.currentConfig = { chains: {}, chainOrder: [] };
    const menu = menuContext(ctx.currentConfig, { t: ctx.t });
    ctx.chrome = { runtime: { sendMessage: menu.send } };
    await ctx.addChainFromTemplate(tpl.key);
    assert.deepEqual(structuredClone(ctx.currentConfig), structuredClone(menu.store.hotkeyChainConfig));
    const { chains, chainOrder: [key, companion] } = ctx.currentConfig;
    assert.equal(chains[key].name, tpl.nameKey);
    assert.equal(chains[key].description, tpl.descKey);
    assert.equal(!!companion, !!tpl.companion, tpl.key);
    assert.equal(JSON.stringify(chains).includes("@companion"), false, tpl.key);
    assert.deepEqual(structuredClone(chains[key].actions), structuredClone(tpl.build(ctx.t, companion)), tpl.key);
    if (tpl.nextChainKey === "@companion") assert.equal(chains[key].nextChainKey, companion);
    if (tpl.companion) {
      assert.equal(chains[companion].name, tpl.companion.nameKey);
      assert.deepEqual(structuredClone(chains[companion].actions), structuredClone(tpl.companion.build(ctx.t)));
    }
  }
});

test("试跑模板能执行未选中文字的分支，不读取或保存个人动作链", async () => {
  const notices = [];
  const ctx = createChainTestContext({
    getConfig: () => assert.fail("不应查找个人动作链"),
    getSelectionText: async () => "",
    showSystemNotification: async text => notices.push(text),
  });
  vm.runInContext(backgroundBetween("function templateForRun(", "// Get the current active tab"), ctx);
  const result = await ctx.executeTemplate("askAiSelection", { tabId: 1 });
  assert.equal(result.errorCount, 0);
  assert.deepEqual(notices, ["请先在页面上选中要提问的文字"]);
});

test("并发新建保留原有配置、区分重名并只将首条设为默认", async () => {
  const menu = menuContext({ chains: {}, dock: { enabled: true } }, { Date: { now: () => 42 } });
  const add = () => menu.send({ action: "addChain", chain: { name: "New", actions: [] } });
  const [first, second] = await Promise.all([add(), add()]);
  const config = menu.store.hotkeyChainConfig;
  assert.notEqual(first.chainKey, second.chainKey);
  assert.equal(config.defaultChain, first.chainKey);
  assert.deepEqual(Array.from(config.chainOrder), [second.chainKey, first.chainKey]);
  assert.equal(config.chains[first.chainKey].name, "New");
  assert.equal(config.chains[second.chainKey].name, "New 2");
  assert.equal(config.dock.enabled, true);
  assert.equal(menu.store.showQuickStart, false);
});

test("旧设置页整份保存不能复活已删除的动作链、分支及快捷键", async () => {
  const { config, context } = batchFixture();
  const old = structuredClone(config);
  context.removeSelectedChains(config, ["b"]);
  const menu = menuContext(config);
  const result = await menu.send({ action: "saveConfig", config: old, knownChainKeys: Object.keys(old.chains) });
  assert.equal(result.success, true);
  assert.deepEqual(structuredClone(menu.store.hotkeyChainConfig), structuredClone(config));
});

test("并行添加双链模板不会覆盖已有链或彼此的分支，失败时不改配置", async () => {
  const menu = menuContext({ chains: { chain_101: { name: "Keep" } }, chainOrder: [] }, { Date: { now: () => 100 } });
  const add = templateKey => menu.send({ action: "addTemplateToChains", templateKey });
  const [a, b] = await Promise.all([add("smartTranslate"), add("pipelineSummarySpeak")]);
  const { chains, chainOrder } = menu.store.hotkeyChainConfig;
  assert.deepEqual(Array.from(chainOrder), [b.chainKey, b.companionKey, a.chainKey, a.companionKey, "chain_101"]);
  assert.equal(Object.keys(chains).length, 5);
  assert.equal(chains.chain_101.name, "Keep");
  assert.equal(chains[a.chainKey].actions[0].elseChainKey, a.companionKey);
  assert.equal(chains[b.chainKey].nextChainKey, b.companionKey);
  assert.equal((await add("missing")).success, false);
  assert.equal(menu.store.hotkeyChainConfig.chains, chains);
});

test("共享模板的 AI 标记和关键动作顺序正确", () => {
  assert.deepEqual(Array.from(TPL.filter(tpl => tpl.requiresAi), tpl => tpl.key),
    ["aiKnowledgeCard", "aiTranslate", "pipelineSummarySpeak"]);
  const cleanWs = TPL.find((x) => x.key === "workflowCleanWorkspace")?.build() || [];
  const discardIdx = cleanWs.findIndex((a) => a.type === "discard_other_tabs");
  const moveIdx = cleanWs.findIndex((a) => a.type === "move_tab_to_new_window");
  assert.ok(discardIdx !== -1 && moveIdx !== -1 && discardIdx < moveIdx, "workflowCleanWorkspace 必须先休眠原窗口其他标签再移入新窗口");

  const pip = TPL.find((x) => x.key === "mediaPip")?.build() || [];
  assert.deepEqual(Array.from(pip, (a) => a.type), ["media_play", "media_pip"], "mediaPip 应先播放再切画中画");

  const dlFiles = TPL.find((x) => x.key === "downloadFiles")?.build() || [];
  assert.deepEqual(Array.from(dlFiles, (a) => a.type), ["extract_file_links", "batch_download"]);

  const [prompt, ...searches] = TPL.find(tpl => tpl.key === "promptMultiSearch").build();
  assert.ok(prompt.outputVar && prompt.outputVar !== "output", "搜索词必须单独保存");
  for (const action of searches) {
    assert.equal(new URL(action.url).searchParams.get("q"), `{${prompt.outputVar}}`);
  }
});

test("开箱默认链面向高频通用场景，模板与 wait_for_navigation 不存在卡死、顺序错误或重复通知", () => {
  const ctx = createChainTestContext();
  vm.runInContext(backgroundBetween("function createDefaultConfig(", "// Serialize every background config"), ctx);
  const config = ctx.createDefaultConfig();
  const defaults = config.chains;
  assert.equal(config.defaultChain, "chain_1");
  assert.deepEqual(Array.from(config.chainOrder), ["chain_1", "chain_2", "chain_3", "chain_4", "chain_5", "chain_6", "chain_7", "chain_8", "chain_9"]);
  for (const key of config.chainOrder) {
    const chain = defaults[key];
    assert.ok(chain.actions.length > 0, `${key} 至少包含一个动作`);
    assert.ok(!chain.actions.some((a) => a.type.startsWith("ai_")), `${key} 开箱默认链不应强依赖端侧 AI`);
    assert.ok(!chain.actions.some((a) => a.type === "wait_for_navigation"), `${key} 不应包含易超时的 wait_for_navigation`);
    assert.ok(typeof chain.icon === "string" && chain.icon.trim().length > 0, `${key} 应配置默认图标`);
  }
  assert.deepEqual(Array.from(defaults.chain_1.actions, (a) => a.type), ["close_duplicate_tabs", "sort_tabs_by_url", "group_tabs_by_domain"]);
  assert.deepEqual(Array.from(defaults.chain_3.actions, (a) => a.type), ["toggle_dark_mode"]);
  assert.deepEqual(Array.from(defaults.chain_4.actions, (a) => a.type), ["unlock_copy"]);
  assert.deepEqual(Array.from(defaults.chain_6.actions, (a) => a.type), ["close_left_tabs"]);
  const multiStepCount = config.chainOrder.filter((key) => defaults[key].actions.length >= 2).length;
  assert.ok(multiStepCount >= 4, "初始动作链应包含多条多步编排链以展现自动化能力");

  const aiCard = ctx.buildTemplateActions("aiKnowledgeCard", ctx.t);
  assert.equal(aiCard[0].type, "ai_summarize");
  assert.equal(aiCard[0].noCopy, true, "aiKnowledgeCard 模板的 AI_SUMMARIZE 应设 noCopy: true");
  assert.ok(!aiCard.some((a) => a.type === "show_notification"), "aiKnowledgeCard 模板末尾已有 copy_text 提示，不应再重复弹窗");
  assert.deepEqual(
    Array.from(ctx.buildTemplateActions("workflowCleanWorkspace", ctx.t), (a) => a.type),
    ["discard_other_tabs", "move_tab_to_new_window", "maximize_window"],
    "workflowCleanWorkspace 模板必须先休眠原窗口其他标签再移出当前页",
  );

  const waitCase = background.slice(background.indexOf("case ACTION_TYPES.WAIT_FOR_NAVIGATION:"), background.indexOf("case ACTION_TYPES.COPY_ALL_TABS:"));
  assert.match(waitCase, /chrome\.tabs\.get\(targetTabId\)/, "wait_for_navigation 挂监听后必须检查当前状态是否已完成，防止快页面死等超时");
  assert.match(waitCase, /status === "complete"/, "wait_for_navigation 必须检查 complete 状态");
});

test("页面盯盘去重播报与普通用户大白话文案一致", () => {
  const content = read("extension/content.js");
  const extractBlk = content.slice(content.indexOf('case "extract_selector":'), content.indexOf('case "show_extension_notification":'));
  assert.match(extractBlk, /matches\.has\(parent\)/, "extract_selector 应过滤祖先已命中的子节点，避免重叠选择器重复拼接正文");

  const watch = TPL.find(tpl => tpl.key === "pageWatchMonitor");
  const speech = watch.build(key => key).find(action => action.type === "speak_text");
  assert.equal(speech.text, "tmpl_pageWatchMonitor_alert");
  assert.ok(!watch.build().find(action => action.type === "speak_text").text.includes("{output}"));

  const varFn = options.slice(options.indexOf("function renderVarChips("), options.indexOf("function renderSelectorPickerField("));
  assert.ok(varFn.includes("varChip_output") && varFn.includes("varChip_selection"), "变量按钮应显示本地化大白话标签");

  for (const loc of ["en", "zh_CN"]) {
    const msgs = JSON.parse(read(`extension/_locales/${loc}/messages.json`));
    for (const key of ["hint_hasSelection", "hint_promptInput", "workflow_passOutput"]) {
      assert.ok(!msgs[key].message.includes("{{output}}"), `${loc}/${key} 不应混用 {{output}} 造成用户困惑`);
    }
  }
});


function backgroundBetween(start, end) {
  return background.slice(background.indexOf(start), background.indexOf(end));
}

const chainTestTab = { id: 1, windowId: 1 };
function createChainTestContext(overrides = {}) {
  const ctx = vm.createContext({
    crypto,
    console,
    URL,
    AbortController,
    setTimeout,
    clearTimeout,
    setInterval,
    clearInterval,
    chrome: { tabs: { get: async () => chainTestTab } },
    getConfig: async () => ({ chains: {} }),
    badgeChainStarted: () => {},
    badgeChainFinished: () => {},
    badgeChainStep: async () => {},
    sendProgress: () => {},
    actionDisplayName: (type) => type,
    appendRunHistory: async () => {},
    sleep: async () => {},
    chainDisplayNameWith: (chain) => chain.name,
    showSystemNotification: async () => {},
    t: (_key, fallback) => fallback,
    askUserForInput: async () => ({ confirmed: false }),
    sendToContent: async () => ({ success: false, error: "Element not found" }),
    localeOverride: "auto",
    MAX_CHAIN_DEPTH: 20,
    ...overrides,
  });
  vm.runInContext(read("extension/shortcuts.js"), ctx);
  vm.runInContext(read("extension/browser-pages.js"), ctx);
  vm.runInContext([
    objectBlock(background, "ACTION_TYPES") + "};",
    objectBlock(background, "BCP47_LANGUAGE_TAGS") + "};",
    backgroundBetween("const STOP = Symbol", "async function sendToContent("),
    backgroundBetween("function outputMatchesPattern(", "// --- URL pattern matching"),
    backgroundBetween("async function expandTemplate(", "// Read clipboard"),
    backgroundBetween("async function toggleContentSetting(", "async function getActiveTabContext("),
  ].join("\n"), ctx);
  return ctx;
}

test("原生朗读使用配置语言和语速，等 Chrome 接受请求，失败写入记录", async () => {
  const spoken = [], history = [];
  let stops = 0;
  const ctx = createChainTestContext({
    chrome: {
      i18n: { getUILanguage: () => "en-GB" },
      tts: {
        speak: async (text, options) => { spoken.push([text, options.lang, options.rate]); },
        stop: () => stops++,
      },
    },
    localeOverride: "zh_TW",
    appendRunHistory: async entry => history.push(entry),
    getSelectionText: () => assert.fail("Unexpected selection read"),
  });
  const action = { type: "speak_text", text: "{output}", rate: "1.3", lang: "auto" };
  assert.equal(ctx.actionNeedsTab(action), false);
  assert.equal(ctx.actionNeedsTab({ ...action, text: "{title}" }), true);
  await ctx.executeAction(null, action, { lastOutput: "hello" });
  await ctx.executeAction(chainTestTab, { type: "speak_selection", preferOutput: true, lang: "ja", rate: 4 }, { lastOutput: "text" });
  ctx.localeOverride = "auto";
  await ctx.executeAction(null, { ...action, text: "test", rate: -1 });
  assert.deepEqual(spoken, [["hello", "zh-TW", 1.3], ["text", "ja-JP", 2], ["test", "en-GB", 0.5]]);
  assert.equal(stops, 0);
  await ctx.executeAction(null, { type: "stop_speaking" });
  assert.equal(stops, 1);
  ctx.chrome.tts.speak = async () => { throw new Error("Voice unavailable"); };
  const run = await ctx.executeChain("speech", { chain: { name: "Speech", actions: [{ ...action, text: "test" }] } });
  assert.equal(run.errorCount, 1);
  assert.equal(history[0].lastError, "Voice unavailable");
});

test("网页翻译优先使用指定语言，在原窗口打开并切换目标，无法翻译时停止", async () => {
  const created = [];
  const ctx = createChainTestContext({
    localeOverride: "zh_CN",
    chrome: { tabs: { create: async opts => { created.push(opts); return { id: 8 }; } } },
  });
  const tab = { windowId: 3, url: "https://example.org/a?key=one&b=two" };
  const translate = targetLang => ctx.executeAction(tab, { type: "translate_page", targetLang }, {
    setCurrentTabId: id => assert.equal(id, 8),
  });
  await translate("auto");
  await translate("fr");
  assert.deepEqual(created.map(x => x.windowId), [3, 3]);
  assert.deepEqual(created.map(x => new URL(x.url).searchParams.get("tl")), ["zh-CN", "fr"]);
  assert.equal(new URL(created[0].url).searchParams.get("u"), tab.url);
  tab.url = "chrome://settings/";
  assert.equal((await translate("auto")).stop, true);
  assert.equal(created.length, 2);
  ctx.chrome.tabs.create = async () => { throw new Error("Window closed"); };
  tab.url = "https://example.org/";
  assert.equal((await translate("fr")).stop, true);
  const moved = [];
  ctx.chrome.tabs.get = async id => ({ ...tab, id });
  ctx.chrome.windows = { create: async options => moved.push(options.tabId) };
  const chain = { name: "Translate", actions: [{ type: "translate_page" }, { type: "move_tab_to_new_window" }] };
  const run = () => ctx.executeChain("translate", { tabId: 1, chain });
  assert.equal((await run()).errorCount, 1);
  assert.deepEqual(moved, []);
  ctx.chrome.tabs.create = async () => ({ id: 8 });
  assert.equal((await run()).errorCount, 0);
  assert.deepEqual(moved, [8]);
});

test("新窗口创建失败时只清理副本，保留原标签页和 Chrome 错误", async () => {
  const removed = [];
  const failure = new Error("Cannot create window");
  const ctx = createChainTestContext({
    console: { error() {} },
    chrome: {
      tabs: {
        duplicate: async id => ({ id: id + 1 }),
        remove: async id => removed.push(id),
      },
      windows: {
        create: async ({ tabId }) => {
          assert.equal(tabId, 42);
          throw failure;
        },
      },
    },
  });
  const result = await ctx.executeAction({ id: 41 }, { type: "duplicate_tab_to_new_window" }, {
    setCurrentTabId: () => assert.fail("Cannot target a discarded copy"),
  });
  assert.equal(result.error, failure);
  assert.deepEqual(removed, [42]);
});

test("扩展管理直接使用 Chrome 确认卸载，原生操作失败会传回动作链", async () => {
  const calls = [];
  const ctx = createChainTestContext({
    chrome: {
      runtime: { id: "self" },
      management: {
        get: async () => ({ enabled: true, mayDisable: true, installType: "normal" }),
        uninstall: async (id, options) => calls.push([id, options.showConfirmDialog]),
        setEnabled: async (id, enabled) => calls.push([id, enabled]),
      },
    },
    sendToContent: () => assert.fail("No injected UI for extension management"),
  });
  const run = command => ctx.executeAction(null, { type: "execute_command", extensionId: "other", command });
  await run("uninstall_extension");
  await run("toggle_enabled");
  assert.ok((await run("reload_dev_extension")).error);
  assert.deepEqual(calls, [["other", true], ["other", false]]);
});

test("停用、受管扩展与失效命令遵循 Chrome 当前权限，外部消息失败只发送一次", async () => {
  const calls = [];
  const ext = { enabled: false, mayEnable: true, mayDisable: false, installType: "development", optionsUrl: "chrome-extension://other/options.html" };
  const failure = new Error("No receiving end");
  const ctx = createChainTestContext({
    console: { error() {} },
    chrome: {
      runtime: { id: "self", sendMessage: async id => { calls.push(id); throw failure; } },
      management: {
        get: async () => ext,
        setEnabled: async (id, value) => calls.push([id, value]),
        uninstall: async () => calls.push("uninstall"),
      },
      scripting: { executeScript: async () => calls.push("injected") },
    },
  });
  const run = command => ctx.executeAction(null, {type: "execute_command", extensionId: "other", command});
  assert.deepEqual([...ctx.managementCommandIds(ext)], ["toggle_enabled", "open_details"]);
  await run("toggle_enabled");
  ext.mayEnable = false;
  for (const command of ["toggle_enabled", "reload_dev_extension", "uninstall_extension", "open_options"]) {
    assert.ok((await run(command)).error);
  }
  ext.enabled = true;
  assert.ok((await run("toggle_enabled")).error);
  assert.equal(ctx.getActionSpec({type: "call_extension"}).scope, "none");
  const res = await ctx.executeAction(chainTestTab, {type: "call_extension", extensionId: "other", message: "ping"});
  assert.equal(res.error, failure);
  assert.deepEqual(calls, [["other", true], "other"]);
});

test("单独打开空白无痕窗口无需查询标签，无法访问新窗口时不能继续操作原页", async () => {
  const calls = [];
  const ctx = createChainTestContext({
    chrome: {
      windows: { create: async options => { calls.push(options); } },
      tabs: { get: async () => chainTestTab, remove: async () => calls.push("closed") },
    },
  });
  const open = { type: "open_incognito_window" };
  const standalone = await ctx.executeChain("blank", { chain: { actions: [open] } });
  assert.equal(standalone.errorCount, 0);
  const actions = [{ ...open, continueOnError: true }, { type: "close_tab" }];
  const chained = await ctx.executeChain("multiple", { tabId: 1, chain: { actions } });
  assert.equal(chained.errorCount, 1);
  ctx.getConfig = async () => ({ chains: { child: { name: "Child", actions: [open] } } });
  const nested = await ctx.executeChain("parent", { tabId: 1, chain: {
    name: "Parent", actions: [{ type: "run_chain", chainKey: "child" }, { type: "close_tab" }],
  } });
  assert.equal(nested.errorCount, 1);
  assert.deepEqual(structuredClone(calls), [{ incognito: true }, { incognito: true }, { incognito: true }]);
});

test("无痕交接只清理原网页，开窗失败或原页跳转时不删除记录、不关标签", async () => {
  const url = "https://example.org/original";
  for (const scenario of ["success", "denied", "hidden", "navigated"]) {
    const removed = [];
    const deleted = [];
    let original = { id: 1, url };
    const ctx = createChainTestContext({
      chrome: {
        windows: { create: async options => {
          assert.equal(options.incognito, true);
          assert.equal(options.url, url);
          if (scenario === "denied") throw new Error("Not allowed");
          if (scenario === "hidden") return undefined;
          if (scenario === "navigated") original = { id: 1, url: url + "/new" };
          return { tabs: [{ id: 2 }] };
        } },
        tabs: {
          get: async id => id === 1 ? original : { id, url },
          remove: async ids => removed.push(...ids),
        },
        history: { deleteUrl: async args => deleted.push(args.url) },
      },
    });
    const actions = ctx.buildTemplateActions("incognitoHandoff");
    const result = await ctx.executeChain("test", { tabId: 1, chain: { name: "Test", actions } });
    assert.equal(result.errorCount, ["denied", "hidden"].includes(scenario) ? 1 : 0);
    assert.deepEqual(deleted, scenario === "success" ? [url] : []);
    assert.deepEqual(removed, scenario === "success" ? [1] : []);
  }
});

test("清理动作只调用指定的浏览器接口，不向页面发送额外通知", async () => {
  const calls = [];
  const ctx = createChainTestContext({
    URL,
    t: (key) => key,
    getActiveTab: async () => assert.fail("Unexpected tab lookup"),
    chrome: {
      browsingData: {
        removeCache: async (options) => calls.push(["cache", options]),
        removeCookies: async (options) => calls.push(["cookies", options]),
        removeDownloads: async (options) => calls.push(["downloads", options]),
        remove: async (options, types) => calls.push(["site", options, types]),
      },
      history: { deleteUrl: async (options) => calls.push(["history", options]) },
      windows: { update: async () => assert.fail("Unexpected window focus") },
      tabs: { update: async () => assert.fail("Unexpected tab focus") },
    },
    sendToContent: () => assert.fail("Unexpected page notification"),
  });
  for (const type of ["clear_browsing_cache", "clear_cookies", "clear_downloads_history"]) {
    assert.equal(ctx.getActionSpec({ type }).scope, "none");
    assert.equal(ctx.getActionSpec({ type }).idempotent, true);
    assert.equal(ctx.actionNeedsTab({ type }), false);
    assert.equal(ctx.actionNeedsWebTab({ type }), false);
    const run = await ctx.executeChain("browser-clear", { chain: { name: "Clear", actions: [{ type }] } });
    assert.equal(run.errorCount, 0);
  }
  for (const type of ["clear_site_data", "delete_url_from_history"]) {
    const result = await ctx.executeAction({ id: 7, incognito: true, url: "https://example.org/" }, { type });
    assert.equal(result.error, "error_regularWindowRequired");
    assert.equal(result.stop, true);
  }
  assert.equal(ctx.getActionSpec({ type: "clear_site_data" }).idempotent, true);
  assert.equal(ctx.getActionSpec({ type: "delete_url_from_history" }).idempotent, true);

  assert.equal((await ctx.executeAction({ id: 1, url: "https://example.org/page" }, { type: "clear_site_data" })).error, undefined);
  assert.equal((await ctx.executeAction({ id: 2, url: "chrome://settings/" }, { type: "clear_site_data" })).error, "toast_noWebTarget");
  assert.equal((await ctx.executeAction({ id: 3, url: "about:blank" }, { type: "clear_site_data" })).error, "toast_noWebTarget");

  assert.equal((await ctx.executeAction({ id: 1, url: "https://example.org/page" }, { type: "delete_url_from_history" })).error, undefined);
  assert.equal((await ctx.executeAction({ id: 4, url: "file:///tmp/a.html" }, { type: "delete_url_from_history" })).error, undefined);
  assert.equal((await ctx.executeAction({ id: 2, url: "chrome://settings/" }, { type: "delete_url_from_history" })).error, "toast_noWebTarget");
  assert.equal((await ctx.executeAction({ id: 5, url: "" }, { type: "delete_url_from_history" })).error, "toast_noWebTarget");

  assert.deepEqual(structuredClone(calls), [
    ["cache", { since: 0 }],
    ["cookies", { since: 0 }],
    ["downloads", { since: 0 }],
    ["site", { origins: ["https://example.org"] }, {
      cache: true,
      cacheStorage: true,
      cookies: true,
      fileSystems: true,
      indexedDB: true,
      localStorage: true,
      serviceWorkers: true,
    }],
    ["history", { url: "https://example.org/page" }],
    ["history", { url: "file:///tmp/a.html" }],
  ]);
});

test("网站权限切换区分无痕作用域并拦截非网页标签", async () => {
  const ops = [];
  const makeSetting = (current) => ({
    get: async (details) => {
      ops.push(["get", details]);
      return { setting: current };
    },
    set: async (details) => {
      ops.push(["set", details]);
    },
  });
  const ctx = createChainTestContext({
    URL,
    t: (key) => key,
    chrome: {
      contentSettings: {
        javascript: makeSetting("allow"),
        images: makeSetting("block"),
        popups: makeSetting("block"),
      },
    },
  });
  assert.equal((await ctx.executeAction({ id: 1, url: "https://example.org/a", incognito: false }, { type: "toggle_site_javascript" })).output, "block");
  assert.equal((await ctx.executeAction({ id: 2, url: "https://example.org/b", incognito: true }, { type: "toggle_site_images" })).output, "allow");
  assert.equal((await ctx.executeAction({ id: 3, url: "chrome://extensions/" }, { type: "toggle_site_popups" })).error, "toast_noWebTarget");
  assert.deepEqual(structuredClone(ops), [
    ["get", { primaryUrl: "https://example.org/a", incognito: false }],
    ["set", { primaryPattern: "https://example.org/*", setting: "block", scope: "regular" }],
    ["get", { primaryUrl: "https://example.org/b", incognito: true }],
    ["set", { primaryPattern: "https://example.org/*", setting: "allow", scope: "incognito_session_only" }],
  ]);
});

test("open_browser_page 的 site_settings 打开当前站点详情或内容设置页并复用标签", async () => {
  const tabs = [];
  const created = [];
  const activated = [];
  const ctx = createChainTestContext({
    URL,
    chrome: {
      tabs: {
        query: async ({ windowId }) => tabs.filter((t) => t.windowId === windowId),
        create: async (opts) => {
          const tab = { id: tabs.length + 1, windowId: opts.windowId, url: opts.url, active: true };
          tabs.push(tab);
          created.push(opts.url);
          return tab;
        },
        update: async (id, opts) => {
          activated.push([id, opts.active]);
          return { id, ...opts };
        },
      },
    },
  });
  await ctx.executeAction({ id: 10, windowId: 1, url: "https://example.org/path?x=1" }, { type: "open_browser_page", page: "site_settings" });
  await ctx.executeAction({ id: 10, windowId: 1, url: "https://example.org/other" }, { type: "open_browser_page", page: "site_settings" });
  await ctx.executeAction({ id: 11, windowId: 1, url: "chrome://extensions/" }, { type: "open_browser_page", page: "site_settings" });
  assert.deepEqual(created, [
    "chrome://settings/content/siteDetails?site=https%3A%2F%2Fexample.org",
    "chrome://settings/content",
  ]);
  await ctx.executeAction({ id: 12, windowId: 1, incognito: true, url: "https://private.example/" }, { type: "open_browser_page", page: "site_settings" });
  assert.deepEqual(activated, [[1, true], [2, true]]);
});

test("默认链和模板复用共享构建器，reload_page 支持绕过缓存强制硬刷新", async () => {
  const reloadCalls = [];
  const ctx = createChainTestContext({
    chrome: {
      tabs: {
        reload: async (id, opts) => reloadCalls.push([id, opts]),
      },
    },
  });
  vm.runInContext(backgroundBetween("function createDefaultConfig(", "// Serialize every background config"), ctx);
  const defaults = ctx.createDefaultConfig().chains;
  for (const [chainKey, templateKey] of [
    ["chain_2", "fullPageScreenshot"],
    ["chain_5", "mediaPip"],
    ["chain_7", "splitScreenTabs"],
    ["chain_8", "downloadFiles"],
    ["chain_9", "clipArticleMarkdown"],
  ]) {
    assert.deepEqual(
      structuredClone(defaults[chainKey].actions),
      structuredClone(ctx.buildTemplateActions(templateKey, ctx.t)),
      `默认链 ${chainKey} 应与 ${templateKey} 模板共享同一份定义`,
    );
  }

  assert.deepEqual(Array.from(ctx.buildTemplateActions("pureReader"), (a) => a.type), ["toggle_site_images", "reload_page"]);
  assert.deepEqual(Array.from(ctx.buildTemplateActions("siteScriptShield"), (a) => a.type), ["toggle_site_javascript", "reload_page"]);
  assert.deepEqual(Array.from(ctx.buildTemplateActions("workflowDevClean"), (a) => a.type), ["clear_site_data", "reload_page"]);
  assert.equal(ctx.buildTemplateActions("workflowDevClean")[1].bypassCache, true);

  await ctx.executeAction({ id: 9 }, { type: "reload_page" });
  await ctx.executeAction({ id: 9 }, { type: "reload_page", bypassCache: true });
  assert.deepEqual(structuredClone(reloadCalls), [[9, undefined], [9, { bypassCache: true }]]);
});

test("动作数字参数共用默认值和边界，保留语速小数与自定义延迟", () => {
  const ctx = createChainTestContext();
  const rules = vm.runInContext("ACTION_NUMBERS", ctx);
  for (const [key, { min, max, fallback }] of Object.entries(rules)) {
    assert.equal(ctx.actionNumber(key, ""), fallback, key);
    assert.equal(ctx.actionNumber(key, NaN), fallback, key);
    assert.equal(ctx.actionNumber(key, min - 10), min, key);
    assert.equal(ctx.actionNumber(key, max + 10), max, key);
  }
  assert.equal(ctx.actionNumber("count", 3.9), 3);
  assert.equal(ctx.actionNumber("rate", 1.25), 1.25);
  assert.equal(ctx.actionNumber("delay", 175), 175);
  assert.deepEqual(structuredClone(ctx.windowSize({ width: 200, height: 3000 })), { width: 320, height: 2160 });
});

test("批量下载模板唯一且常用参数预设与共享 CSS 片段一致", () => {
  const ctx = vm.createContext({});
  vm.runInContext(read("extension/shortcuts.js"), ctx);
  assert.equal(ctx.buildTemplateActions("downloadFiles")[1].defaultValue, "pdf");
  assert.equal(vm.runInContext('CHAIN_TEMPLATES_METAS.filter(t => t.build().some(a => a.type === "batch_download")).length', ctx), 1);

  const optCtx = vm.createContext({
    t: (key, fallback) => fallback || key,
    escapeHtmlAttr: (v) => String(v).replace(/&/g, "&amp;").replace(/"/g, "&quot;").replace(/</g, "&lt;").replace(/>/g, "&gt;"),
  });
  vm.runInContext(read("extension/shortcuts.js"), optCtx);
  const presetsStart = options.indexOf("function normalizeFileTypesKey(");
  const presetsEnd = options.indexOf("// Render clickable template variable chips");
  const { ACTION_VALUE_PRESETS, normalizeFileTypesKey, renderActionPresets } = vm.runInContext(
    `${options.slice(presetsStart, presetsEnd)}\n({ ACTION_VALUE_PRESETS, normalizeFileTypesKey, renderActionPresets })`,
    optCtx,
  );
  assert.deepEqual(
    Object.keys(ACTION_VALUE_PRESETS),
    ["resize_window", "batch_download", "inject_css", "extract_selector", "copy_text"],
  );
  for (const [actionType, cfg] of Object.entries(ACTION_VALUE_PRESETS)) {
    assert.equal(cfg.presets.length, actionType === "resize_window" ? 4 : 5, actionType);
  }
  assert.equal(normalizeFileTypesKey("*.JPG; png, jpg"), "jpg,png");

  const renderedPdf = renderActionPresets("batch_download", "pdf");
  assert.match(renderedPdf, /class="action-preset-chip active" data-preset-value="pdf" aria-pressed="true"/);
  assert.match(renderedPdf, /data-preset-value="jpg, jpeg, png, webp, gif, svg, avif" aria-pressed="false"/);
  const renderedImg = renderActionPresets("batch_download", "*.JPG, jpeg, PNG, webp, gif, svg, avif");
  assert.match(renderedImg, /class="action-preset-chip active" data-preset-value="jpg, jpeg, png, webp, gif, svg, avif" aria-pressed="true"/);

  // Built-in templates should highlight their matching presets out of the box.
  const zenCss = ctx.buildTemplateActions("zenReaderCss")[0].css;
  assert.match(renderActionPresets("inject_css", zenCss), /class="action-preset-chip active"[^>]*aria-pressed="true"[^>]*>极简阅读</);
  const overlayCss = ctx.buildTemplateActions("removeOverlay")[0].css;
  assert.match(renderActionPresets("inject_css", overlayCss), /class="action-preset-chip active"[^>]*aria-pressed="true"[^>]*>移除遮罩</);
  const outlineSel = ctx.buildTemplateActions("pageOutline")[0].selector;
  assert.match(renderActionPresets("extract_selector", outlineSel), /class="action-preset-chip active"[^>]*aria-pressed="true"[^>]*>标题大纲</);
  const articleSel = ctx.buildTemplateActions("readArticle")[0].selector;
  assert.match(renderActionPresets("extract_selector", articleSel), /class="action-preset-chip active"[^>]*aria-pressed="true"[^>]*>文章正文</);
  const bugCopy = ctx.buildTemplateActions("bugReport")[1].text;
  assert.match(renderActionPresets("copy_text", bugCopy), /class="action-preset-chip active"[^>]*aria-pressed="true"[^>]*>问题反馈</);

  assert.match(options, /previousType === ACTION_TYPES\.EXTRACT_FILE_LINKS \|\| previousType === ACTION_TYPES\.EXTRACT_ALL_IMAGES/);
  assert.match(options, /const actionPresetChip = e\.target\.closest\("\.action-preset-chip"\)/);
});

test("网页文件提取解析相对路径、响应式图片和内联资源，保留查询参数并去重", () => {
  const src = read("extension/content.js");
  const collect = vm.runInNewContext(src.slice(src.indexOf("function collectFileLinks"), src.indexOf("async function readContentMessages")) + "\ncollectFileLinks", { URL });
  const attrs = [
    { href: "../a.PDF?q=1#page=2" }, { href: "/a.PDF?q=1" }, { href: "/a.PDF?q=2" },
    { srcset: "small.png 1x, big.webp 2x" }, { "data-src": "//cdn.example.org/a.jpg" },
    { href: "javascript:fake.pdf" }, { href: "blob:https://example.org/a.jpg" }, { href: "/plain" },
  ];
  const result = collect({
    baseURI: "https://example.org/docs/",
    querySelectorAll: () => attrs.map(item => ({ getAttribute: key => item[key] })),
    documentElement: { outerHTML: '<style>body{background:url(bg.svg)}</style><script>const zip="/x.tar.gz"</script>' },
  });
  assert.deepEqual(result.split("\n"), [
    "https://example.org/a.PDF?q=1", "https://example.org/a.PDF?q=2",
    "https://example.org/docs/small.png", "https://example.org/docs/big.webp",
    "https://cdn.example.org/a.jpg", "https://example.org/docs/bg.svg", "https://example.org/x.tar.gz",
  ]);
});

test("批量下载直接调用 Chrome，按后缀匹配并去重，跳过无效链接和未指定的格式", async () => {
  const submitted = [];
  const ctx = createChainTestContext({
    URL,
    t: key => key,
    askUserForInput: () => assert.fail("No download prompt"),
    chrome: { downloads: { download: async ({ url }) => {
      submitted.push(url);
      if (url.endsWith("bad.pdf")) throw new Error("denied");
      return submitted.length;
    } } },
  });
  const run = defaultValue => ctx.executeAction(chainTestTab, { type: "batch_download", defaultValue }, {
    lastOutput: [
      "https://example.org/a.PDF?q=1#page=2", "https://example.org/a.PDF?q=1",
      "file:///secret.pdf", "https://user@example.org/a.pdf", "https://example.org/no?q=.pdf",
      "https://example.org/bad.pdf", "https://example.org/b.tar.gz", "https://example.org/c.gz",
    ].join("\n"),
  });
  assert.equal((await run("")).error, "filePresetHint");
  for (const lastOutput of ["", "not a link", "file:///secret.pdf", "https://user@example.org/a.pdf"]) {
    const result = await ctx.executeAction(chainTestTab, { type: "batch_download", defaultValue: "pdf" }, { lastOutput });
    assert.equal(result.error, "fileSourceHint");
  }
  assert.equal((await run("jpg")).error, "fileNoMatches");
  assert.deepEqual(submitted, []);
  const result = await run("*.Pdf，.tar.gz; pdf");
  assert.deepEqual(submitted, ["https://example.org/a.PDF?q=1", "https://example.org/bad.pdf", "https://example.org/b.tar.gz"]);
  assert.equal(result.output, [submitted[0], submitted[2]].join("\n"));
  assert.equal(result.error, "denied");
});

test("下载回执区分已提交和匹配数，保留失败原因，停止后不再提交", async () => {
  const history = [];
  const progress = [];
  let now = 0;
  let calls = 0;
  const ctx = createChainTestContext({
    URL, Date: { now: () => now },
    sendProgress: step => { if (step.downloads) progress.push(step.downloads.submitted); },
    appendRunHistory: async entry => history.push(entry),
    chrome: { downloads: { download: async () => {
      now += 600;
      calls++;
      if (calls === 2) throw new Error("denied");
      if (calls === 5) ctx.stopChain();
      return calls;
    } } },
  });
  const run = () => ctx.executeChain("files", {
    tabId: 1, lastOutput: "https://example.org/a.pdf\nhttps://example.org/b.pdf\nhttps://example.org/c.pdf",
    chain: { name: "Files", actions: [{ type: "batch_download", defaultValue: "pdf" }] },
  });
  const partial = await run();
  assert.equal(partial.issue.error, "denied");
  assert.deepEqual({ ...partial.downloads }, { submitted: 2, matched: 3 });
  assert.deepEqual(progress, [1]);
  assert.deepEqual(history[0].downloads, partial.downloads);
  const stopped = await run();
  assert.equal(stopped.cancelled, true);
  assert.equal(calls, 5);
  assert.deepEqual({ ...history[1].downloads }, { submitted: 1, matched: 3, unconfirmed: true });
});

test("严格顺序执行且 delay 在上一步完成后才开始计时", async () => {
  const events = [];
  let releaseZoom;
  const ctx = createChainTestContext({
    sleep: async (ms) => { events.push(`delay:${ms}`); },
    chrome: {
      tabs: {
        get: async () => chainTestTab,
        getZoom: async () => 1,
        setZoom: async (_, value) => {
          events.push(`zoom:${Math.round(value * 100)}`);
          await new Promise((resolve) => { releaseZoom = resolve; });
        },
        update: async () => events.push("mute"),
      },
    },
  });
  const actions = [
    { type: "zoom_in" },
    { type: "mute_tab", delay: 200 },
  ];
  const running = ctx.executeChain("seq", { tabId: 1, chain: { name: "Seq", actions } });
  await new Promise((resolve) => setImmediate(resolve));
  assert.deepEqual(events, ["zoom:110"]);
  releaseZoom();
  const result = await running;
  assert.equal(result.errorCount, 0);
  assert.deepEqual(events, ["zoom:110", "delay:200", "mute"]);
});

test("默认单步和失败动作如实上报状态，不吞掉错误也不显示 sent", async () => {
  const history = [];
  const ctx = createChainTestContext({
    sendToContent: async (_tabId, msg) => {
      return { success: false, error: "Element not found" };
    },
    chrome: { tabs: { get: async () => ({ id: 1, title: "t", url: "https://example.org/" }) } },
    copyInExtension: async text => {
      if (text !== "[t](https://example.org/)") throw new Error("Write denied");
    },
    appendRunHistory: async (entry) => history.push(entry),
  });
  const ok = await ctx.executeChain("md", { tabId: 1, chain: { name: "MD", actions: [{ type: "copy_as_markdown" }] } });
  assert.equal(ok.errorCount, 0);
  assert.equal(history[0].status, "success");

  const fail = await ctx.executeChain("bad", {
    tabId: 1,
    chain: { name: "Bad", actions: [{ type: "click_element", selector: "#missing" }] },
  });
  assert.equal(fail.errorCount, 1);
  assert.equal(history[1].status, "error");
  assert.equal(history[1].failedStep, 1);
  assert.equal(history[1].failedAction, "click_element");
  assert.equal(history[1].lastError, "Element not found");

  const copyFail = await ctx.executeChain("copybad", {
    tabId: 1,
    chain: { name: "CopyBad", actions: [{ type: "copy_text", text: "hi" }] },
  });
  assert.equal(copyFail.errorCount, 1);
  assert.equal(history[2].status, "error");
  assert.equal(history[2].lastError, "Write denied");
});

test("continueOnError 允许失败步骤继续执行且不计入 errorCount", async () => {
  const events = [];
  const ctx = createChainTestContext({
    chrome: { tabs: { get: async () => chainTestTab, reload: async () => events.push("reload") } },
    sendToContent: async () => ({ success: false, error: "Element not found" }),
    appendRunHistory: async (entry) => events.push(entry.status),
  });
  const chain = {
    name: "BestEffort",
    actions: [
      { type: "click_element", selector: "#optional", continueOnError: true },
      { type: "reload_page" },
    ],
  };
  const run = await ctx.executeChain("best", { tabId: 1, chain });
  assert.equal(run.errorCount, 0);
  assert.equal(run.stoppedEarly, false);
  assert.deepEqual(events, ["reload", "success"]);
});

test("停止在步骤间隙触发时也不会执行后续步骤", async () => {
  const events = [];
  let ctx;
  ctx = createChainTestContext({
    chrome: {
      tabs: {
        get: async () => chainTestTab,
        reload: async () => events.push("reload"),
      },
      tts: {
        stop: () => {
          events.push("stop");
          ctx.stopChain();
        },
      },
    },
  });
  const chain = { name: "RaceStop", actions: [{ type: "stop_speaking" }, { type: "reload_page" }] };
  const run = await ctx.executeChain("race", { tabId: 1, chain });
  assert.equal(run.cancelled, true);
  assert.equal(run.errorCount, 0);
  assert.deepEqual(events, ["stop"]);
});

test("停止时立刻关闭输入弹窗并注销监听器", async () => {
  const listeners = { connect: 0, winRemoved: 0, tabRemoved: 0 };
  const removedWindows = [];
  const ctx = createChainTestContext({
    crypto: { randomUUID: () => "req-1" },
    localeOverride: "auto",
    chrome: {
      runtime: {
        getURL: (p) => `chrome-extension://test/${p}`,
        onConnect: { addListener: () => listeners.connect++, removeListener: () => listeners.connect-- },
      },
      windows: {
        onRemoved: { addListener: () => listeners.winRemoved++, removeListener: () => listeners.winRemoved-- },
        get: async () => ({ id: 9, focused: true }),
        create: async () => ({ id: 99 }),
        remove: async (id) => { removedWindows.push(id); },
      },
      tabs: {
        onRemoved: { addListener: () => listeners.tabRemoved++, removeListener: () => listeners.tabRemoved-- },
        get: async () => ({ ...chainTestTab, active: true }),
      },
    },
  });
  vm.runInContext(backgroundBetween("const pendingInputDialogs =", "let clipboardSetup;"), ctx);
  const controller = new AbortController();
  const pending = ctx.askUserForInput({ ...chainTestTab, active: true }, "Enter?", "x", { signal: controller.signal });
  await new Promise((resolve) => setImmediate(resolve));
  assert.equal(listeners.connect, 1);
  assert.equal(listeners.winRemoved, 1);
  assert.equal(listeners.tabRemoved, 1);
  controller.abort();
  await assert.rejects(() => pending, (err) => err === vm.runInContext("STOP", ctx));
  assert.deepEqual(removedWindows, [99]);
  assert.equal(listeners.connect, 0);
  assert.equal(listeners.winRemoved, 0);
  assert.equal(listeners.tabRemoved, 0);
});

test("等待加载区分旧页面完成、目标关闭和超时，状态查询挂起也可结束", async () => {
  let updated, removed, expire;
  const tabs = {
    get: async () => ({status: "complete", pendingUrl: "https://next.example/"}),
    onUpdated: {addListener: fn => updated = fn, removeListener: () => updated = null},
    onRemoved: {addListener: fn => removed = fn, removeListener: () => removed = null},
  };
  const ctx = createChainTestContext({
    chrome: {tabs},
    setTimeout: (fn, ms) => { assert.equal(ms, 10000); expire = fn; return 1; },
    clearTimeout: () => { expire = null; },
  });
  const wait = () => ctx.executeAction(chainTestTab, {type: "wait_for_navigation"});
  const pending = wait();
  await new Promise(resolve => setImmediate(resolve));
  updated(1, {status: "complete"}, {pendingUrl: "https://next.example/"});
  updated(2, {status: "complete"});
  removed(2);
  removed(1);
  assert.equal((await pending).stop, true);
  assert.deepEqual([updated, removed, expire], [null, null, null]);
  tabs.get = () => new Promise(() => {});
  const timeout = wait();
  expire();
  assert.deepEqual({...await timeout}, {});
  const done = wait();
  updated(1, {status: "complete"});
  assert.deepEqual({...await done}, {});
  assert.deepEqual([updated, removed, expire], [null, null, null]);
  assert.deepEqual([-20, 7500, 90000].map(ctx.navigationTimeoutMs), [500, 7500, 60000]);
  assert.deepEqual([-1, 400, 90000].map(ctx.stepDelayMs), [0, 400, 30000]);
});

test("读取失败、确认中断或错误正则不会触发条件分支，明确取消才走备用链", async () => {
  let branches = 0;
  const ctx = createChainTestContext({
    console: {error() {}},
    chrome: {scripting: {executeScript: async () => []}},
    askUserForInput: async () => ({confirmed: false, interrupted: true}),
  });
  vm.runInContext(backgroundBetween("async function askUserToConfirm(", "const pendingInputDialogs ="), ctx);
  vm.runInContext(backgroundBetween("async function getSelectionText(", "// Show an OS-level notification"), ctx);
  ctx.runNestedChain = async () => { branches++; return {}; };
  const run = (type, params = {}) => ctx.executeAction({...chainTestTab, active: true}, {type, elseChainKey: "alt", ...params});
  for (const type of ["confirm", "if_has_selection", "if_output_matches"]) {
    const bad = await run(type, {pattern: "/[/", negate: true});
    assert.ok(bad.error && bad.stop, type);
  }
  assert.equal((await run("prompt_input")).stop, true);
  assert.equal(branches, 0);
  ctx.chrome.scripting.executeScript = async () => [{result: false}];
  assert.equal((await run("confirm")).stop, true);
  assert.equal(branches, 1);
  ctx.askUserForInput = async () => ({confirmed: true, value: ""});
  assert.equal((await run("prompt_input")).output, "");
  assert.equal((await run("if_output_matches", {pattern: "", negate: true})).stop, undefined);
  assert.equal(branches, 1);
});

test("停止时 wait_for_navigation 立即注销 tabs 监听器", async () => {
  const listeners = { updated: 0, removed: 0 };
  const ctx = createChainTestContext({
    chrome: {
      tabs: {
        get: async () => ({ ...chainTestTab, status: "loading" }),
        onUpdated: { addListener: () => listeners.updated++, removeListener: () => listeners.updated-- },
        onRemoved: { addListener: () => listeners.removed++, removeListener: () => listeners.removed-- },
      },
    },
  });
  const running = ctx.executeChain("nav", {
    tabId: 1,
    chain: { name: "Nav", actions: [{ type: "wait_for_navigation", timeoutMs: 30000 }] },
  });
  await new Promise((resolve) => setImmediate(resolve));
  assert.equal(listeners.updated, 1);
  assert.equal(listeners.removed, 1);
  ctx.stopChain();
  const run = await running;
  assert.equal(run.cancelled, true);
  assert.equal(listeners.updated, 0);
  assert.equal(listeners.removed, 0);
});

test("前台 RPC 默认不硬超时并提示等待页面响应，后台超时不重复注入", async () => {
  // 1) Foreground default: no RPC hard timeout, shows slow-step hint, finishes when page replies
  let injectCalls = 0;
  let resolveMsg;
  const hints = [];
  const ctxFg = vm.createContext({
    crypto,
    console,
    URL,
    AbortController,
    setTimeout: (fn, ms) => setTimeout(fn, ms === 2500 ? 15 : ms === 10000 ? 5000 : ms / 100),
    clearTimeout,
    setInterval,
    clearInterval,
    getConfig: async () => ({ chains: {} }),
    badgeChainStarted: async () => {},
    badgeChainFinished: async () => {},
    badgeChainStep: async () => {},
    sendProgress: payload => { if (payload.actionName) hints.push(payload.actionName); },
    actionDisplayName: (type) => type,
    appendRunHistory: async () => {},
    sleep: async () => {},
    chainDisplayNameWith: (chain) => chain.name,
    showSystemNotification: async () => {},
    t: (_key, fallback) => fallback,
    askUserForInput: async () => ({ confirmed: false }),
    MAX_CHAIN_DEPTH: 20,
    chrome: {
      tabs: {
        get: async () => chainTestTab,
        sendMessage: () => new Promise((resolve) => { resolveMsg = resolve; }),
      },
      scripting: { executeScript: async () => { injectCalls++; } },
    },
  });
  vm.runInContext(read("extension/shortcuts.js"), ctxFg);
  vm.runInContext([
    objectBlock(background, "ACTION_TYPES") + "};",
    backgroundBetween("const STOP = Symbol", "async function sendToContent("),
    backgroundBetween("async function sendToContent(", "const pendingInputDialogs ="),
    backgroundBetween("function outputMatchesPattern(", "// --- URL pattern matching"),
    backgroundBetween("async function expandTemplate(", "// Read clipboard"),
    backgroundBetween("async function removeTabs(", "async function getActiveTabContext("),
  ].join("\n"), ctxFg);

  const fgRun = ctxFg.executeChain("fg-slow", {
    tabId: 1,
    chain: { name: "FGSlow", actions: [{ type: "scroll_to_top" }] },
  });
  await new Promise((resolve) => setTimeout(resolve, 45));
  assert.ok(hints.some((h) => h.includes("Waiting for page response")));
  resolveMsg({ success: true });
  assert.equal((await fgRun).errorCount, 0);
  assert.equal(injectCalls, 0);

  // 2) Background explicit timeout: hung sendToContent rejects without re-injecting content.js
  await assert.rejects(
    () => ctxFg.sendToContent(1, { action: "scroll_to_top" }, { timeoutMs: 20 }),
    /Timed out/,
  );
  assert.equal(injectCalls, 0);

  const bgRun = await ctxFg.executeChain("bg-hang", {
    tabId: 1,
    background: true,
    chain: { name: "BGHang", actions: [{ type: "scroll_to_top" }] },
  });
  assert.equal(bgRun.errorCount, 1);
  assert.equal(injectCalls, 0);
});

test("callExtension 后台超时不回退 executeScript 二次发送", async () => {
  let injectCalls = 0;
  let sendCalls = 0;
  const ctx = createChainTestContext({
    setTimeout: (fn, ms) => setTimeout(fn, ms === 8000 ? 20 : ms / 100),
    chrome: {
      tabs: { get: async () => chainTestTab },
      runtime: {
        sendMessage: () => {
          sendCalls++;
          return new Promise(() => {});
        },
      },
      scripting: { executeScript: async () => { injectCalls++; } },
    },
  });
  const res = await ctx.executeChain("ext-bg", {
    tabId: 1,
    background: true,
    chain: { name: "ExtBG", actions: [{ type: "call_extension", extensionId: "other", message: "ping" }] },
  });
  assert.equal(res.errorCount, 1);
  assert.equal(sendCalls, 1);
  assert.equal(injectCalls, 0);
});

test("前台关闭超时比后台更长，且 activeTabCreationOps 仅在建标签操作期间计数", async () => {
  // 1) Foreground close survives past BACKGROUND_CLOSE_TIMEOUT_MS (10s scaled to 10ms) and finishes on onRemoved
  let onTabRemovedFg;
  const ctxFg = createChainTestContext({
    setTimeout: (fn, ms) => setTimeout(fn, ms / 1000),
    chrome: {
      tabs: {
        get: async () => chainTestTab,
        remove: () => new Promise(() => {}),
        query: async () => [chainTestTab],
        onRemoved: {
          addListener: (fn) => { onTabRemovedFg = fn; },
          removeListener: () => { onTabRemovedFg = null; },
        },
      },
    },
  });
  const fgClose = ctxFg.executeChain("fg-close", {
    tabId: 1,
    chain: { name: "FGClose", actions: [{ type: "close_tab" }] },
  });
  await new Promise((resolve) => setTimeout(resolve, 18));
  assert.equal(typeof onTabRemovedFg, "function");
  onTabRemovedFg(1);
  assert.equal((await fgClose).errorCount, 0);

  // Background close times out at BACKGROUND_CLOSE_TIMEOUT_MS (10s scaled to 10ms)
  const bgClose = await ctxFg.executeChain("bg-close", {
    tabId: 1,
    background: true,
    chain: { name: "BGClose", actions: [{ type: "close_tab" }] },
  });
  assert.equal(bgClose.errorCount, 1);

  // 2) activeTabCreationOps is 0 during non-creating actions and 1 during tab creation
  let opsDuringZoom = -1;
  let opsDuringCreate = -1;
  const ctxOps = createChainTestContext({
    chrome: {
      tabs: {
        get: async () => chainTestTab,
        setZoom: async () => { opsDuringZoom = vm.runInContext("activeTabCreationOps", ctxOps); },
        create: async () => { opsDuringCreate = vm.runInContext("activeTabCreationOps", ctxOps); },
      },
    },
  });
  await ctxOps.executeChain("ops", {
    tabId: 1,
    chain: { name: "Ops", actions: [{ type: "zoom_reset" }, { type: "new_tab" }] },
  });
  assert.equal(opsDuringZoom, 0);
  assert.equal(opsDuringCreate, 1);
  assert.equal(vm.runInContext("activeTabCreationOps", ctxOps), 0);
});

test("关闭标签与窗口在收到 onRemoved 时提前完成，等待超 1.5s 更新进度，超时按真实状态校验", async () => {
  // 1) onRemoved early completion even if remove() never settles
  let onTabRemoved;
  const hints = [];
  const ctx1 = createChainTestContext({
    setTimeout: (fn, ms) => setTimeout(fn, ms / 100),
    chrome: {
      tabs: {
        get: async () => chainTestTab,
        remove: () => new Promise(() => {}),
        onRemoved: {
          addListener: (fn) => { onTabRemoved = fn; },
          removeListener: () => { onTabRemoved = null; },
        },
      },
    },
    sendProgress: payload => { hints.push(payload.actionName); },
  });
  const closeRun = ctx1.executeChain("close", { tabId: 1, chain: { name: "Close", actions: [{ type: "close_tab" }] } });
  await new Promise((resolve) => setTimeout(resolve, 25));
  assert.ok(hints.some((h) => h && h.includes("Waiting for browser confirmation")));
  onTabRemoved(1);
  const res1 = await closeRun;
  assert.equal(res1.errorCount, 0);
  assert.equal(onTabRemoved, null);

  let fallbackRan = false;
  const ctx2 = createChainTestContext({
    setTimeout: (fn, ms) => setTimeout(fn, ms === 1500 ? 500 : ms / 1000),
    chrome: {
      tabs: { get: async () => chainTestTab },
      windows: {
        remove: () => new Promise(() => {}),
        getAll: async () => [{ id: 1 }],
      },
    },
    getConfig: async () => ({ chains: { backup: { name: "Backup", actions: [{ type: "stop_speaking" }] } } }),
  });
  ctx2.chrome.tts = { stop: () => { fallbackRan = true; } };
  const res2 = await ctx2.executeChain("winclose", {
    tabId: 1,
    chain: { name: "WinClose", actions: [{ type: "close_window" }], fallbackChainKey: "backup" },
  });
  assert.equal(res2.errorCount, 1);
  assert.equal(fallbackRan, false);
});

test("后台自动触发链不劫持前台进度、徽章与停止按钮", async () => {
  const badgeSteps = [];
  const visibleSteps = [];
  let releaseBg;
  let releaseFg;
  const ctx = createChainTestContext({
    badgeChainStep: async (cur, total, label) => {
      badgeSteps.push([cur, total, label]);
    },
    sendProgress: payload => {
      if (payload.phase === "step") visibleSteps.push(payload.chainName);
    },
    chrome: {
      tabs: {
        get: async () => chainTestTab,
        reload: async () => { await new Promise((resolve) => { releaseBg = resolve; }); },
        setZoom: async () => { await new Promise((resolve) => { releaseFg = resolve; }); },
      },
    },
  });
  const bgRun = ctx.executeChain("bg", {
    tabId: 1,
    background: true,
    chain: { name: "BG", actions: [{ type: "reload_page" }] },
  });
  await new Promise((resolve) => setImmediate(resolve));
  const fgRun = ctx.executeChain("fg", {
    tabId: 1,
    chain: { name: "FG", actions: [{ type: "zoom_reset" }] },
  });
  await new Promise((resolve) => setImmediate(resolve));
  assert.deepEqual(visibleSteps, ["FG"]);
  assert.equal(badgeSteps.length, 1);
  ctx.stopChain();
  const fgResult = await fgRun;
  assert.equal(fgResult.cancelled, true);
  releaseBg();
  const bgResult = await bgRun;
  assert.equal(bgResult.cancelled, false);
  assert.equal(bgResult.errorCount, 0);
});

test("reload_extension 在有界等待内先落盘历史，存储卡死也不阻塞重载", async () => {
  const events = [];
  const ctx = createChainTestContext({
    setTimeout: (fn, ms) => setTimeout(fn, ms / 100),
    chrome: {
      runtime: { reload: () => events.push("reload") },
    },
    appendRunHistory: (_entry, reload) => {
      events.push(["history", reload]);
      return new Promise(() => {});
    },
  });
  const run = await ctx.executeChain("rel", {
    tabId: 1,
    chain: { name: "Reload", actions: [{ type: "reload_extension" }] },
  });
  assert.equal(run.errorCount, 0);
  assert.deepEqual(events, [["history", true], "reload"]);
});

test("停止后扩展消息迟到的失败不会再向网页注入重试", async () => {
  let fail, retries = 0;
  const ctx = createChainTestContext({
    chrome: {
      tabs: { get: async () => chainTestTab },
      runtime: { sendMessage: () => new Promise((_, reject) => { fail = reject; }) },
      scripting: { executeScript: async () => retries++ },
    },
  });
  const actions = [{ type: "call_extension", extensionId: "other", message: "test" }, { type: "reload_page" }];
  const running = ctx.executeChain("test", { tabId: 1, chain: { name: "stop", actions } });
  await new Promise((resolve) => setImmediate(resolve));
  ctx.stopChain();
  assert.ok((await running).cancelled);
  fail(new Error("late"));
  await new Promise((resolve) => setImmediate(resolve));
  assert.equal(retries, 0);
});

test("复制文字优先用浏览器剪贴板，失败时只尝试一次备用复制并清理输入框", async () => {
  const calls = [];
  const field = { select() {}, remove() { calls.push("removed"); } };
  const ctx = vm.createContext({
    navigator: { clipboard: { writeText: async text => calls.push(text) } },
    document: {
      createElement: () => ({ ...field, style: {} }),
      body: { append() {} },
      execCommand: command => { calls.push(command); return false; },
    },
  });
  const clipboard = read("extension/clipboard.js");
  vm.runInContext(clipboard.slice(0, clipboard.indexOf("chrome.runtime.onMessage")), ctx);
  assert.equal(await ctx.writeClipboard("hello"), true);
  ctx.navigator.clipboard = undefined;
  assert.equal(await ctx.writeClipboard("fallback"), false);
  assert.deepEqual(calls, ["hello", "copy", "removed"]);
});

test("MHTML 临时文件读取失败只重新归档一次，不重复提交下载", async () => {
  for (const mode of ["NotFoundError", "NotReadableError", "permanent", "abort", "navigate", "download", "denied"]) {
    const tab = { id: 7, url: "https://example.org/" };
    const controller = new AbortController();
    let documentId = "one", captured = 0, submitted = 0;
    const ctx = createChainTestContext({
      console: { error() {} }, t: key => key,
      FileReader: class {
        readAsDataURL(blob) {
          if (mode === "permanent" || (captured === 1 && mode !== "download")) {
            if (mode === "abort") controller.abort();
            if (mode === "navigate") documentId = "two";
            this.error = new DOMException("read failed", mode === "NotFoundError" ? mode : "NotReadableError");
            this.onerror();
          } else {
            this.result = "data:application/octet-stream;base64,b2s=";
            this.onload({loaded: blob.size});
          }
        }
      },
      chrome: {
        webNavigation: {getFrame: async () => ({documentId, url: tab.url})},
        pageCapture: {saveAsMHTML: async () => {
          captured++;
          if (mode === "denied") throw new Error("capture denied");
          return new Blob(["ok"]);
        }},
        downloads: {download: async ({url, filename}) => {
          submitted++;
          if (mode === "download") throw new DOMException("download failed", "NotFoundError");
          assert.equal(url, "data:multipart/related;base64,b2s=");
          assert.match(filename, /^hotkey-chain\/page-.*\.mhtml$/);
          return 1;
        }},
      },
    });
    const result = ctx.executeAction(tab, {type: "save_page_mhtml"}, {signal: controller.signal});
    if (mode === "abort") await assert.rejects(result, e => e === vm.runInContext("STOP", ctx));
    else {
      const res = await result;
      if (mode.endsWith("Error")) assert.equal(res.error, undefined);
      else {
        assert.equal(res.stop, true, mode);
        if (mode === "permanent") assert.equal(res.error.message, "error_pageArchiveFailed");
        if (mode === "denied") assert.equal(res.error.message, "capture denied");
      }
    }
    assert.equal(captured, mode.endsWith("Error") || mode === "permanent" ? 2 : 1, mode);
    assert.equal(submitted, mode.endsWith("Error") || mode === "download" ? 1 : 0, mode);
  }
});

test("截图只保存目标标签页，切换标签、页面跳转或归档为空时停止动作链", async () => {
  const tab = { id: 7, windowId: 4, url: "https://example.org/", active: true };
  let current = tab;
  const downloads = [], captures = [];
  const ctx = createChainTestContext({
    console: { error() {} },
    t: key => key,
    chrome: {
      tabs: {
        get: async id => { assert.equal(id, tab.id); return current; },
        captureVisibleTab: async (id, opts) => {
          captures.push([id, opts.format]);
          return "data:image/png;base64,aQ==";
        },
      },
      webNavigation: {getFrame: async () => ({documentId: "test", url: tab.url})},
      pageCapture: { saveAsMHTML: async ({ tabId }) => { assert.equal(tabId, 7); } },
      downloads: { download: async opts => downloads.push(opts) },
    },
  });
  const capture = () => ctx.executeAction(tab, { type: "capture_screenshot" });
  current = { ...tab, active: false };
  assert.equal((await capture()).stop, true);
  assert.equal(captures.length, 0);
  current = tab;
  assert.equal((await capture()).error, undefined);
  assert.deepEqual(captures, [[4, "png"]]);
  assert.match(downloads[0].filename, /^hotkey-chain\/screenshot-.*\.png$/);
  ctx.chrome.tabs.captureVisibleTab = async () => {
    current = { ...tab, url: "https://example.org/other" };
    return "data:image/png;base64,aQ==";
  };
  assert.equal((await capture()).stop, true);
  const archive = await ctx.executeAction(tab, { type: "save_page_mhtml" });
  assert.equal(archive.stop, true);
  assert.equal(archive.error.message, "error_pageArchiveFailed");
  assert.equal(downloads.length, 1);
});

test("网页脚本异步触发原生打印，不在网页内写剪贴板", () => {
  const content = read("extension/content.js");
  const printBlock = content.slice(content.indexOf('case "print_page":'), content.indexOf('case "toggle_design_mode":'));
  assert.match(printBlock, /setTimeout\(\(\) => window\.print\(\), 0\)/);
  assert.doesNotMatch(content, /clipboard\.writeText|execCommand\("copy"\)/);
  assert.equal(content.includes("progress_sent"), false);
});

test("切换标签完成后才解析下一步要关闭的标签", async () => {
  let active = 1;
  const closed = [];
  const ctx = createChainTestContext({
    getActiveTab: async () => ({ id: active, windowId: 1 }),
    chrome: { tabs: {
      get: async (id) => ({ id, windowId: 1 }),
      query: async () => [{ id: 1, index: 0 }, { id: 2, index: 1 }],
      update: async (id) => { active = id; },
      remove: async (ids) => closed.push(...ids),
    } },
  });
  const chain = { name: "Switch", actions: [{ type: "next_tab" }, { type: "close_tab" }] };
  await ctx.executeChain("test", { noFocus: true, chain });
  assert.deepEqual(closed, [2]);
});

test("ACTION_SPECS 完整覆盖所有动作且字段合法", () => {
  const ctx = createChainTestContext();
  const validScopes = new Set(["none", "tab", "window", "allTabs"]);
  const validBoundaries = new Set(["browser-api", "page-rpc", "interactive", "close"]);
  const validMenus = new Set(["page", "selection", "media"]);
  const validChanges = new Set(["none", "switch", "create", "close"]);
  for (const type of actionValues(background)) {
    const spec = ctx.getActionSpec({ type });
    assert.ok(validScopes.has(spec.scope), `${type} invalid scope: ${spec.scope}`);
    assert.ok(validBoundaries.has(spec.boundary), `${type} invalid boundary: ${spec.boundary}`);
    assert.ok(validMenus.has(spec.menuContext), `${type} invalid menuContext: ${spec.menuContext}`);
    assert.ok(validChanges.has(spec.targetChange), `${type} invalid targetChange: ${spec.targetChange}`);
    assert.equal(typeof spec.idempotent, "boolean", `${type} idempotent must be boolean`);
  }
  assert.equal(ctx.getActionSpec({ type: "open_url", openIn: "current" }).targetChange, "none");
  assert.equal(ctx.getActionSpec({ type: "execute_command" }).scope, "none");
  assert.equal(ctx.getActionSpec({ type: "execute_command", extensionId: "other" }).scope, "none");
  assert.equal(ctx.getActionSpec({ type: "toggle_fullscreen" }).scope, "window");
});

test("run.currentTabId 锁定运行目标，避免中途切换窗口劫持后续步骤", async () => {
  let focused = 1;
  const targets = [];
  const ctx = createChainTestContext({
    getActiveTab: async () => ({ id: focused, windowId: 1 }),
    sendToContent: async (tabId) => {
      targets.push(tabId);
      focused = 99;
      return { success: true };
    },
    chrome: {
      tabs: {
        get: async (id) => ({ id, windowId: 1 }),
        create: async () => ({ id: 2, windowId: 1 }),
        remove: async () => {},
      },
      windows: { update: async () => {} },
    },
  });
  await ctx.executeChain("pin", {
    noFocus: true,
    chain: { name: "Pin", actions: [{ type: "scroll_to_top" }, { type: "scroll_to_bottom" }] },
  });
  assert.deepEqual(targets, [1, 1]);

  targets.length = 0;
  focused = 1;
  await ctx.executeChain("create", {
    noFocus: true,
    chain: { name: "Create", actions: [{ type: "new_tab" }, { type: "scroll_to_top" }] },
  });
  assert.deepEqual(targets, [2]);

  targets.length = 0;
  focused = 5;
  await ctx.executeChain("close", {
    noFocus: true,
    chain: { name: "Close", actions: [{ type: "close_tab" }, { type: "scroll_to_top" }] },
  });
  assert.deepEqual(targets, [5]);
});

test("运行历史记录步骤明细，options.js 渲染明细与 continueOnError 开关", async () => {
  const history = [];
  const ctx = createChainTestContext({
    sendToContent: async (_tabId, msg) => {
      if (msg.selector === "#opt") return { success: false, error: "optional missing" };
      if (msg.selector === "#req") return { success: false, error: "required missing" };
      return { success: true };
    },
    appendRunHistory: async (entry) => history.push(entry),
  });
  const chain = {
    name: "Trace",
    actions: [
      { type: "scroll_to_top" },
      { type: "click_element", selector: "#opt", continueOnError: true },
      { type: "click_element", selector: "#req" },
    ],
  };
  await ctx.executeChain("trace", { tabId: 1, chain });
  assert.equal(history.length, 1);
  assert.equal(history[0].failedStep, 3);
  assert.equal(history[0].failedAction, "click_element");
  assert.deepEqual(
    Array.from(history[0].steps, (s) => [s.index, s.type, s.status]),
    [
      [1, "scroll_to_top", "ok"],
      [2, "click_element", "continued"],
      [3, "click_element", "error"],
    ],
  );
  assert.equal(history[0].steps[1].error, "optional missing");
  assert.equal(history[0].steps[2].error, "required missing");

  const opts = read("extension/options.js");
  assert.ok(opts.includes("run-history-trace"), "options.js 应渲染步骤明细折叠面板");
  assert.ok(opts.includes("continue-on-error-btn"), "options.js 应提供 continueOnError 开关按钮");
  assert.ok(opts.includes("history_stepDetails"), "options.js 应使用 history_stepDetails 文案");
  assert.ok(opts.includes("actions_continueOnError"), "options.js 应使用 actions_continueOnError 文案");
});

test("慢步骤提示仅在 page-rpc 边界触发，纯浏览器 API 不误报等待页面响应", async () => {
  const hints = [];
  let releaseReload;
  let releaseScroll;
  const ctx = createChainTestContext({
    setTimeout: (fn, ms) => setTimeout(fn, ms === 2500 ? 15 : ms === 10000 ? 5000 : ms / 100),
    sendProgress: payload => { if (payload.actionName) hints.push(payload.actionName); },
    sendToContent: async () => new Promise((resolve) => { releaseScroll = resolve; }),
    chrome: {
      tabs: {
        get: async () => chainTestTab,
        reload: () => new Promise((resolve) => { releaseReload = resolve; }),
      },
    },
  });
  const running = ctx.executeChain("boundary", {
    tabId: 1,
    chain: { name: "Boundary", actions: [{ type: "reload_page" }, { type: "scroll_to_top" }] },
  });
  await new Promise((resolve) => setTimeout(resolve, 35));
  assert.equal(hints.some((h) => h.includes("Waiting for page response")), false);
  releaseReload();
  await new Promise((resolve) => setTimeout(resolve, 35));
  assert.equal(hints.some((h) => h.includes("Waiting for page response")), true);
  releaseScroll({ success: true });
  await running;
});

test("提取结果交给 AI，AI 失败时计入错误并运行备用链", async () => {
  let finish;
  const events = [];
  const history = [];
  const ctx = createChainTestContext({
    appendRunHistory: async entry => history.push(entry),
    chrome: { tabs: { get: async () => chainTestTab, reload: async () => events.push("backup") } },
    getConfig: async () => ({ chains: { backup: { name: "Backup", actions: [{ type: "reload_page" }] } } }),
    sendToContent: () => new Promise(resolve => { finish = resolve; }),
    getSelectionText: async () => "",
    resolveAiOutputLanguage: () => "English",
    localeOverride: "auto",
    wrapAiContent: text => text,
    buildAiSystemPrompt: () => "",
    queryPromptAI: async prompt => {
      events.push(prompt.includes("source text"));
      throw new Error("Model download in progress");
    },
  });
  const chain = { name: "AI", fallbackChainKey: "backup", actions: [
    { type: "extract_selector", selector: "p", noCopy: true }, { type: "ai_summarize" }, { type: "reload_page" },
  ] };
  const running = ctx.executeChain("test", { tabId: 1, chain });
  await new Promise(resolve => setImmediate(resolve));
  assert.deepEqual(events, []);
  finish({ success: true, output: "source text" });
  const result = await running;
  assert.equal(result.errorCount, 1);
  assert.equal(result.stoppedEarly, true);
  assert.deepEqual(events, [true, "backup"]);
  assert.equal(history[0].lastError, "Model download in progress");
  assert.equal(history[0].steps[1].error, history[0].lastError);
});

test("慢动作等 Chrome 返回后继续，不因耗时触发失败", async () => {
  const calls = [];
  const ctx = createChainTestContext({
    setTimeout: (fn, ms) => setTimeout(fn, ms / 1000),
    chrome: { tabs: {
      get: async () => chainTestTab,
      getZoom: async () => 1,
      setZoom: async () => {
        await new Promise(resolve => setTimeout(resolve, 50));
        calls.push("zoom");
      },
      reload: async () => calls.push("reload"),
    } },
  });
  const chain = { name: "Slow", actions: [{ type: "zoom_in" }, { type: "reload_page" }] };
  const run = await ctx.executeChain("test", { tabId: 1, chain });
  assert.equal(run.errorCount, 0);
  assert.deepEqual(calls, ["zoom", "reload"]);
});

test("并发运行按启动顺序交接进度，过期停止请求不会打断下一条", { timeout: 1500 }, async () => {
  const events = [], history = [];
  const ctx = createChainTestContext({
    sendProgress: event => events.push(event),
    appendRunHistory: async entry => history.push(entry),
    sleep: (_, signal) => new Promise((_, reject) => signal.addEventListener("abort", () => reject(signal.reason))),
  });
  const start = name => ctx.executeChain(name, { chain: { name, actions: [{ type: "wait", delay: 500 }] } });
  const first = start("A"), second = start("B");
  assert.deepEqual(events.map(e => e.chainName), ["A"]);
  const id = events[0].runId;
  assert.ok(id);
  assert.ok(ctx.stopChain(id));
  assert.ok((await first).cancelled);
  assert.deepEqual(events.map(e => e.phase), ["step", "end", "step"]);
  assert.equal(events[2].chainName, "B");
  assert.equal(ctx.stopChain(id), false);
  assert.ok(ctx.stopChain(events[2].runId));
  assert.ok((await second).cancelled);
  assert.equal(ctx.visibleRun(), undefined);
  assert.deepEqual(history.map(h => h.steps[0].status), ["cancelled", "cancelled"]);
});

test("无目标标签页和未收到运行结果都不能提示成功", async () => {
  const ctx = createChainTestContext({ getActiveTab: async () => null });
  const result = await ctx.executeChain("a", { chain: { name: "A", actions: [{ type: "zoom_in" }] } });
  assert.equal(result.errorCount, 1);
  assert.match(result.issue.error, /No web page/);
  vm.runInContext(read("extension/run-feedback.js").split("(() => {")[0], ctx);
  assert.ok(ctx.runNotice(undefined, "A").failed);
  assert.equal(ctx.runNotice({ success: false, reason: "noWebTab" }, "A").text, result.issue.error);
  assert.equal(ctx.runNotice({ success: true, cancelled: true }, "A").text, "Stopped");
  assert.equal(ctx.runNotice({ success: true }, "A"), null);
});

test("停止能结束无响应的动作和子链，不会执行下一步", { timeout: 1500 }, async () => {
  for (const type of ["zoom_in", "click_element", "run_chain"]) {
    const history = [], phases = [];
    const pending = () => new Promise(() => {});
    let reloaded = false;
    const ctx = createChainTestContext({
      setTimeout: (fn, ms) => setTimeout(fn, ms / 1000),
      chrome: { tabs: {
        get: async () => chainTestTab,
        getZoom: async () => 1,
        setZoom: pending,
        reload: async () => { reloaded = true; },
      } },
      getConfig: async () => ({ chains: { child: { name: "Child", actions: [{ type: "zoom_in" }] } } }),
      sendToContent: pending,
      sendProgress: payload => { phases.push(payload.phase); },
      appendRunHistory: async (entry) => { history.push(entry); },
    });
    const chain = { name: type, actions: [{ type, selector: "#ok", chainKey: "child" }, { type: "reload_page" }] };
    const running = ctx.executeChain("test", { tabId: 1, chain });
    await new Promise(resolve => setImmediate(resolve));
    ctx.stopChain();
    const run = await running;
    assert.equal(run.errorCount, 0);
    assert.equal(run.cancelled, true);
    assert.equal(run.stoppedEarly, true);
    assert.equal(reloaded, false);
    assert.deepEqual(phases, type === "run_chain" ? ["step", "step", "end"] : ["step", "end"]);
    assert.equal(history.length, 1);
    assert.equal(history[0].status, "cancelled");
    assert.equal(ctx.visibleRun(), undefined);
  }
});

test("延迟中停止不会触发备用链，也不影响下一次运行", { timeout: 1000 }, async () => {
  let reloads = 0;
  const backup = { name: "Backup", actions: [{ type: "reload_page" }] };
  const ctx = createChainTestContext({
    getConfig: async () => ({ chains: { backup } }),
    chrome: { tabs: { get: async () => chainTestTab, reload: async () => { reloads++; } } },
  });
  vm.runInContext(backgroundBetween("function sleep(ms, signal)", "chrome.runtime.onMessage.addListener("), ctx);
  const chain = { name: "Wait", actions: [{ type: "reload_page", delay: 30000 }], fallbackChainKey: "backup" };
  const running = ctx.executeChain("test", { tabId: 1, chain });
  await new Promise(resolve => setImmediate(resolve));
  ctx.stopChain();
  assert.equal((await running).cancelled, true);
  assert.equal(reloads, 0);
  assert.equal((await ctx.executeChain("backup", { tabId: 1 })).cancelled, false);
  assert.equal(reloads, 1);
});

test("停止后迟到的标签查询结果不能触发关闭", { timeout: 1000 }, async () => {
  let finishQuery;
  const removed = [];
  const ctx = createChainTestContext({
    setTimeout: (fn, ms) => setTimeout(fn, ms / 1000),
    chrome: { tabs: {
      get: async () => chainTestTab,
      query: () => new Promise(resolve => { finishQuery = resolve; }),
      remove: async ids => { removed.push(...ids); },
    } },
  });
  const chain = { name: "Close", actions: [{ type: "close_left_tabs" }] };
  const running = ctx.executeChain("close", { tabId: 1, chain });
  await new Promise(resolve => setImmediate(resolve));
  ctx.stopChain();
  const run = await running;
  assert.equal(run.cancelled, true);
  finishQuery([{ id: 2, index: 0 }, { ...chainTestTab, index: 1 }]);
  await new Promise(resolve => setImmediate(resolve));
  assert.deepEqual(removed, []);
});

test("子链未能确认关闭结果时不执行父链后续动作或备用链", async () => {
  const reload = { type: "reload_page" };
  let reloads = 0;
  const ctx = createChainTestContext({
    setTimeout: setImmediate,
    clearTimeout: clearImmediate,
    chrome: { tabs: {
      get: async () => chainTestTab,
      query: async () => [chainTestTab],
      remove: () => new Promise(() => {}),
      reload: async () => { reloads++; },
    } },
    getConfig: async () => ({ chains: {
      child: { name: "Child", actions: [{ type: "close_tab" }], fallbackChainKey: "backup" },
      backup: { name: "Backup", actions: [reload] },
    } }),
  });
  const chain = { name: "Parent", actions: [{ type: "run_chain", chainKey: "child" }, reload] };
  const run = await ctx.executeChain("test", { tabId: 1, chain });
  assert.equal(run.errorCount, 1);
  assert.equal(reloads, 0);
});

test("进度消息和徽章无响应也能执行并写入历史", { timeout: 1000 }, async () => {
  const events = [];
  const pending = () => new Promise(() => {});
  const ctx = createChainTestContext({
    chrome: { tabs: { get: async () => chainTestTab, reload: async () => events.push("reload") } },
    badgeChainStep: pending,
    sendProgress: payload => { events.push(payload.phase); return pending(); },
    appendRunHistory: async entry => events.push(entry.status),
  });
  const chain = { name: "Reload", actions: [{ type: "reload_page" }] };
  const run = await ctx.executeChain("test", { tabId: 1, chain });
  assert.equal(run.errorCount, 0);
  assert.deepEqual(events, ["step", "reload", "end", "success"]);
});

test("子链等待用户输入后正常完成", { timeout: 1500 }, async () => {
  const child = { name: "Child", actions: [{ type: "prompt_input" }] };
  const history = [];
  const ctx = createChainTestContext({
    setTimeout: (fn, ms) => setTimeout(fn, ms / 1000),
    getConfig: async () => ({ chains: { child } }),
    askUserForInput: () => new Promise(resolve => {
      setTimeout(() => resolve({ confirmed: true, value: "ok" }), 50);
    }),
    appendRunHistory: async entry => history.push(entry.status),
  });
  const chain = { name: "Parent", actions: [{ type: "run_chain", chainKey: "child" }] };
  const run = await ctx.executeChain("test", { tabId: 1, chain });
  assert.equal(run.errorCount, 0);
  assert.deepEqual(history, ["success"]);
});

test("动作链切换标签页时持续报告当前进度", async () => {
  const events = [];
  const ctx = createChainTestContext({
    getActiveTab: async () => ({ id: 1, windowId: 1 }),
    chrome: {
      tabs: {
        get: async (id) => ({ id, windowId: 1 }),
        query: async () => [{ id: 1, index: 0 }, { id: 2, index: 1 }],
        update: async () => {},
      },
    },
    sendProgress: payload => events.push(payload.phase === "step" ? payload.index : payload.phase),
  });
  const chain = { name: "Switch", actions: [{ type: "next_tab" }, { type: "scroll_to_bottom" }] };
  await ctx.executeChain("test", { noFocus: true, chain });
  assert.deepEqual(events, [1, 2, "end"]);
});

test("等待不为进度查标签，静音和移动只读取一次当前状态，优先输出不读选区", async () => {
  const events = [];
  let reads = 0;
  const ctx = createChainTestContext({
    chrome: {
      tabs: {
        get: async () => ({ ...chainTestTab, index: ++reads, mutedInfo: { muted: true } }),
        update: async (_, { muted }) => events.push(muted),
        move: async (_, { index }) => events.push(index),
      },
      tts: { stop() {}, speak: text => events.push(text) },
      search: { query: async ({ text }) => events.push(text) },
    },
    getSelectionText: async () => events.push("selection"),
  });
  const actions = ["wait", "mute_tab", "move_tab_left", "move_tab_right", "speak_selection", "search_selection"]
    .map(type => ({ type, preferOutput: true }));
  await ctx.executeChain("test", { tabId: 1, chain: { name: "reads", actions }, lastOutput: "title" });
  assert.equal(reads, 5);
  assert.deepEqual(events, [false, 1, 4, "title", "title"]);
});

test("关闭左侧标签页未收到回调时核对结果并结束进度", { timeout: 2000 }, async () => {
  for (const blocked of [true, false]) {
    const current = { ...chainTestTab, index: 3 };
    const tabs = [{ id: 2, index: 0, pinned: true }, { id: 3, index: 1 }, { id: 4, index: 2 }, current];
    const calls = [], phases = [], history = [];
    let continued = false;
    const ctx = createChainTestContext({
      setTimeout: (fn, ms) => setTimeout(fn, ms / 1000),
      chrome: { tabs: {
        get: async () => current,
        query: async () => tabs,
        remove: (ids) => {
          calls.push([...ids]);
          tabs.splice(1, blocked ? 1 : 2);
          return new Promise(() => {});
        },
        reload: async () => { continued = true; },
      } },
      sendProgress: payload => { phases.push(payload.phase); },
      appendRunHistory: async (entry) => { history.push(entry.status); },
    });
    const chain = { name: "Close", actions: [{ type: "close_left_tabs" }, { type: "reload_page" }] };
    const run = await ctx.executeChain("close", { tabId: current.id, chain });
    assert.deepEqual(calls, [[3, 4]]);
    assert.equal(continued, !blocked);
    assert.equal(run.errorCount, blocked ? 1 : 0);
    assert.deepEqual(history, [blocked ? "error" : "success"]);
    assert.equal(phases[0], "step");
    assert.equal(phases.at(-1), "end");
    if (blocked) assert.equal(continued, false);
    assert.equal(ctx.visibleRun(), undefined);
  }
});

test("并发运行各自记入历史，输入和匹配分支失败计入父链", async () => {
  const chains = { child: { name: "Child", actions: [{ type: "click_element", selector: "#missing" }] } };
  const history = [];
  const ctx = createChainTestContext({
    getConfig: async () => ({ chains }),
    appendRunHistory: async (entry) => { history.push(entry); },
  });
  const actions = [
    { type: "prompt_input", elseChainKey: "child" },
    { type: "if_output_matches", pattern: "match", elseChainKey: "child" },
  ];
  const results = await Promise.all(actions.map((action) =>
    ctx.executeChain(action.type, { tabId: chainTestTab.id, chain: { name: action.type, actions: [action] } }),
  ));
  for (const result of results) {
    assert.equal(result.errorCount, 1);
    assert.equal(result.stoppedEarly, true);
  }
  for (const entry of history) {
    assert.equal(entry.steps[0].status, "error");
    assert.equal(entry.steps[0].nestedIssue.chainName, "Child");
    assert.equal(entry.steps[0].nestedIssue.index, 1);
    assert.equal(entry.steps[0].nestedIssue.type, "click_element");
    assert.ok(entry.steps[0].nestedIssue.error);
  }
  assert.deepEqual(history.map(({ chainKey, status }) => [chainKey, status]).sort(), [
    ["if_output_matches", "error"],
    ["prompt_input", "error"],
  ]);
});


test("调研模板只关闭已归档且地址未变的标签，书签失败时停止", async () => {
  const tab = (id, url, options = {}) => ({ ...chainTestTab, id, url, ...options });
  const tabs = [
    tab(1, "https://example.com/active"),
    tab(2, "file:///document.pdf"),
    tab(3, "https://example.com/one"),
    tab(4, "https://example.com/one"),
    tab(5, "https://example.com/pinned", { pinned: true }),
    tab(6, "https://example.com/old"),
  ];
  const saved = [];
  const closed = [];
  let fail = false;
  let confirmed = 0;
  const ctx = createChainTestContext({
    chrome: {
      tabs: {
        get: async () => tabs[0],
        query: async () => tabs,
        remove: async (ids) => { closed.push(...ids); },
      },
      bookmarks: {
        create: async ({ url }) => {
          if (url && fail) throw new Error("Archive failed");
          if (url) saved.push(url);
          return { id: "folder" };
        },
      },
    },
    sendToContent: async () => ({ success: true }),
    askUserToConfirm: async () => { assert.fail("Archive confirmation must not use the website"); },
    askUserForInput: async (_tab, _message, defaultValue) => {
      assert.equal(defaultValue, undefined);
      confirmed++;
      tabs[5].url = "https://example.com/changed";
      return { confirmed: true };
    },
  });
  const chain = { name: "Archive", actions: ctx.buildTemplateActions("researchArchiveClean", ctx.t) };
  const run = () => ctx.executeChain("archive", { tabId: 1, chain });
  assert.equal((await run()).errorCount, 0);
  assert.deepEqual(saved, [tabs[0].url, tabs[2].url, tabs[4].url, "https://example.com/old"]);
  assert.deepEqual(closed, [3, 4]);

  fail = true;
  closed.length = 0;
  const failed = await run();
  assert.equal(failed.errorCount, 1);
  assert.equal(failed.stoppedEarly, true);
  assert.equal(confirmed, 1);
  assert.deepEqual(closed, []);
});

test("盯盘预设保留状态上下文，识别跨行否定和有货用语", () => {
  const ctx = createChainTestContext();
  const { pattern } = ctx.buildTemplateActions("pageWatchMonitor").find((action) => action.type === "if_output_matches");
  for (const text of ["Welcome\nIn stock!\nBuy now", "Available", "Availability: In stock", "Currently in stock", "该商品有货", "有貨", "现货"]) {
    assert.equal(ctx.outputMatchesPattern(text, pattern), true, text);
  }
  for (const text of ["Currently unavailable", "This item is not in stock", "Not\nin stock", "Not currently\navailable", "Isn't in stock", "暂时没\n有货", "暫時沒有貨", "Out of stock", "Available soon"]) {
    assert.equal(ctx.outputMatchesPattern(text, pattern), false, text);
  }
});


test("复制在扩展页面完成，旧导出副本只对清单去重", async () => {
  let writesAllowed = false;
  let created = 0;
  let offscreen = false;
  const clipboardWrites = [];
  const tabs = [
    { ...chainTestTab, url: "http://example.com/", title: "Example" },
    { id: 2, url: "http://example.com/", title: "Another copy" },
    { id: 3, url: "https://example.org/", title: "Private tab" },
  ];
  const ctx = createChainTestContext({
    chrome: {
      tabs: {
        get: async () => tabs[0],
        query: async () => tabs,
        remove: async () => { assert.fail("Copy must not close tabs"); },
      },
      runtime: {
        getURL: (path) => `chrome-extension://test/${path}`,
        getContexts: async () => offscreen ? [{}] : [],
        sendMessage: async ({ target, text }) => {
          assert.equal(target, "extension-clipboard");
          clipboardWrites.push(text);
          return { success: writesAllowed };
        },
      },
      offscreen: { createDocument: async () => { created++; offscreen = true; } },
    },
    sendToContent: async (_tabId, message) => {
      assert.equal(message.action, "show_extension_notification");
      assert.equal(message.text, undefined, "The tab list must not go to the website");
    },
  });
  vm.runInContext(backgroundBetween("let clipboardSetup;", "const pendingCssOperations"), ctx);
  const chain = { name: "Export", actions: ctx.buildTemplateActions("exportAllTabsMarkdown", ctx.t) };
  const run = () => ctx.executeChain("export", { tabId: tabs[0].id, chain });
  assert.equal((await run()).errorCount, 1);
  writesAllowed = true;
  const expected = "- [Example](http://example.com/)\n- [Private tab](https://example.org/)";
  assert.equal((await run()).errorCount, 0);
  assert.deepEqual(clipboardWrites, [expected, expected]);
  assert.equal(created, 1);
  const outputOnly = await ctx.executeAction(tabs[0], { type: "copy_all_tabs", noCopy: true });
  assert.match(outputOnly.output, /Another copy/);
  assert.equal(clipboardWrites.length, 2);
});

test("重载记录直接交给 Chrome，新后台只合并一次并保留最新 20 条", async () => {
  const data = { hotkeyChainRunHistory: Array.from({ length: 20 }, (_, i) => i + 1) };
  const startWorker = async () => {
    const ctx = vm.createContext({ console, chrome: { storage: { local: {
      get: async () => ({ ...data }),
      set: async values => { Object.assign(data, values); },
    } } } });
    vm.runInContext(backgroundBetween("let runHistoryWriteQueue", "function outputMatchesPattern"), ctx);
    await vm.runInContext("runHistoryWriteQueue", ctx);
    return ctx;
  };
  const ctx = await startWorker();
  void ctx.appendRunHistory("reload", true);
  assert.equal(data.hotkeyChainReloadEntry, "reload");
  await startWorker();
  await startWorker();
  assert.equal(data.hotkeyChainReloadEntry, null);
  assert.deepEqual([...data.hotkeyChainRunHistory], ["reload", ...Array.from({ length: 19 }, (_, i) => i + 1)]);
});

test("清空运行历史等待已开始的写入，新记录不会带回旧历史", async () => {
  let history = ["old"];
  let notifyRead;
  let finishRead;
  const firstRead = new Promise((resolve) => { notifyRead = resolve; });
  const readGate = new Promise((resolve) => { finishRead = resolve; });
  const ctx = vm.createContext({
    console,
    chrome: { storage: { local: {
      get: async () => {
        const snapshot = history;
        notifyRead();
        await readGate;
        return { hotkeyChainRunHistory: snapshot };
      },
      set: async (data) => { history = data.hotkeyChainRunHistory; },
    } } },
  });
  vm.runInContext(backgroundBetween("let runHistoryWriteQueue", "function outputMatchesPattern"), ctx);
  const append = ctx.appendRunHistory("in progress");
  await firstRead;
  const clear = ctx.clearRunHistory();
  const newer = ctx.appendRunHistory("after clear");
  finishRead();
  await Promise.all([append, clear, newer]);
  assert.deepEqual(Array.from(history), ["after clear"]);
});

test("同一链内的 CSS 样式标识互相独立，重排行为保持稳定", async () => {
  const ids = [];
  const ctx = createChainTestContext({
    toggleStepCss: async (_tabId, id) => { ids.push(id); return true; },
  });
  const first = { type: "inject_css", css: "p { color: red; }" };
  const second = { type: "inject_css", css: "p { font-size: 20px; }" };
  const run = (actions) => ctx.executeChain("test-css", { tabId: 1, chain: { name: "CSS", actions } });
  await run([first, second]);
  assert.notEqual(ids[0], ids[1]);
  await run([second, first]);
  assert.deepEqual(ids.slice(2), [ids[1], ids[0]]);
});

test("动作图标、分类、右键上下文与交互边界在所有上下文中保持一致", () => {
  const ctx = createChainTestContext();
  const iconKeys = new Set([...objectBlock(options, "ICONS").matchAll(/^\s+([a-zA-Z0-9_]+):/gm)].map((m) => m[1]));
  const actionIconEntries = [...objectBlock(options, "ACTION_ICON_KEYS").matchAll(/\[ACTION_TYPES\.([A-Z0-9_]+)\]:\s*"([^"]+)"/g)];
  for (const [, name, icon] of actionIconEntries) {
    assert.ok(iconKeys.has(icon), `ACTION_ICON_KEYS.${name} 引用了不存在的图标 ${icon}`);
  }

  const catSandbox = vm.createContext({});
  vm.runInContext(`${objectBlock(options, "ACTION_TYPES")}\n};\n${objectBlock(options, "ACTION_CATEGORIES")}\n};\nthis.ACTION_CATEGORIES = ACTION_CATEGORIES;`, catSandbox);
  const optCategoryOf = new Map();
  for (const [cat, list] of Object.entries(catSandbox.ACTION_CATEGORIES)) {
    for (const type of list) optCategoryOf.set(type, cat);
  }
  const selSet = vm.runInContext("SELECTION_CONTEXT_ACTIONS", ctx);
  const medSet = vm.runInContext("MEDIA_CONTEXT_ACTIONS", ctx);

  for (const type of actionValues(background)) {
    const optCat = optCategoryOf.get(type);
    const expectedSharedCat = type.startsWith("ai_") ? "ai" : optCat;
    assert.equal(ctx.chainCategoryOf(type), expectedSharedCat, `${type} 在 shortcuts.chainCategoryOf 与 options.ACTION_CATEGORIES 分类不一致`);

    const spec = ctx.getActionSpec({ type });
    assert.equal(spec.menuContext === "selection", selSet.has(type), `${type} selection menuContext 不同步`);
    assert.equal(spec.menuContext === "media", medSet.has(type), `${type} media menuContext 不同步`);
  }

  for (const type of ["pick_color", "inspect_font", "measure_element", "pick_image_url", "zap_element"]) {
    assert.equal(ctx.getActionSpec({ type }).boundary, "interactive", `${type} 应标记为 interactive 边界`);
  }
});

test("ai_explain 与 ai_translate 支持 noCopy，pipelineSummarySpeak 朗读纯净摘要", async () => {
  const copies = [];
  const spoken = [];
  const ctx = createChainTestContext({
    getSelectionText: async () => "selected text",
    getPageText: async () => "page body",
    resolveAiOutputLanguage: () => "English",
    wrapAiContent: (text) => text,
    buildAiSystemPrompt: () => "system",
    queryPromptAI: async (prompt) => prompt.includes("Explain") ? "clean explanation" : prompt.includes("Translate") ? "clean translation" : "clean summary",
    copyInExtension: async (text) => copies.push(text),
    chrome: {
      tts: {
        speak: async (text) => spoken.push(text),
      },
      tabs: {
        get: async () => ({ id: 1, windowId: 1, url: "https://example.org/post", title: "Demo" }),
      },
    },
  });
  const tab = { id: 1, windowId: 1, url: "https://example.org/post", title: "Demo" };
  const exp = await ctx.executeAction(tab, { type: "ai_explain", noCopy: true });
  assert.equal(exp.output, "clean explanation");
  const tr = await ctx.executeAction(tab, { type: "ai_translate", noCopy: true });
  assert.equal(tr.output, "clean translation");
  assert.deepEqual(copies, []);

  const built = ctx.buildTemplateChainEntries("pipelineSummarySpeak", ctx.t, 9000);
  const chains = Object.fromEntries(built.entries);
  ctx.getConfig = async () => ({ chains, chainOrder: Object.keys(chains), defaultChain: built.chainKey });
  await ctx.executeChain(built.chainKey, { tabId: 1, noFocus: true });
  assert.equal(copies.length, 1);
  assert.match(copies[0], /^## Demo\nhttps:\/\/example\.org\/post\n\nclean summary$/);
  assert.deepEqual(spoken, ["clean summary"]);

  vm.runInContext(backgroundBetween("function templateForRun(", "// Get the current active tab"), ctx);
  ctx.getConfig = () => assert.fail("试跑不应从已保存的链查找后续步骤");
  const preview = await ctx.executeTemplate("pipelineSummarySpeak", { tabId: 1 });
  assert.equal(preview.errorCount, 0);
  assert.deepEqual(spoken, ["clean summary", "clean summary"]);
});

test("定时链经默认命令和编号命令调用时保留窗口焦点策略", async () => {
  const prompts = [];
  const config = {
    defaultChain: "chain_1",
    chains: {
      chain_1: { name: "Prompt", actions: [{ type: "prompt_input", text: "Default" }] },
      custom: { name: "Other", actions: [{ type: "prompt_input", text: "Assigned" }] },
    },
    shortcutTargets: { execute_chain_1: "custom", execute_chain_2: null },
  };
  const ctx = createChainTestContext({
    chrome: { runtime: { id: "test" }, tabs: { get: async () => chainTestTab } },
    getConfig: async () => config,
    askUserForInput: async (_tab, text, _default, context) => {
      prompts.push({ text, noFocus: context.noFocus, explicit: context.focusPrompt });
      return { confirmed: true, value: "" };
    },
  });
  vm.runInContext(backgroundBetween("async function executeChainByNumber(", "async function syncActionPopup("), ctx);
  const chain = { name: "Scheduled", actions: [
    { type: "execute_command", command: "execute_default_chain" },
    { type: "execute_command", command: "_execute_action" },
    { type: "execute_command", command: "execute_chain_1" },
    { type: "execute_command", command: "execute_chain_2" },
  ] };
  await ctx.executeChain("scheduled", { tabId: chainTestTab.id, noFocus: true, focusPrompt: false, chain });
  assert.deepEqual(prompts, ["Default", "Default", "Assigned"].map(text => ({ text, noFocus: true, explicit: false })));
});

test("共享搜索索引保留顺序、未命名序号、独立字段和合法的多项命中", () => {
  const ctx = vm.createContext({});
  vm.runInContext(read("extension/shortcuts.js"), ctx);
  const chains = {
    a: { name: " Alpha ", description: "Beta", actions: [{ type: "copy_url" }], nextChainKey: "b" },
    b: { actions: [], description: "复制", nextChainKey: "b" },
    c: { name: "Alpha", actions: [], nextChainKey: "c" },
  };
  const index = ctx.createChainIndex(chains, ["c", "missing", "b", "a"],
    (_, fallback, n) => fallback.replace("$1", n), () => "复制链接");
  const search = q => Array.from(index.search(q));
  assert.deepEqual(search("  ALPHA "), ["c", "a"]);
  assert.deepEqual(search("复制"), ["b", "a"]);
  assert.deepEqual(search("COPY_URL"), ["a"]);
  assert.deepEqual(search("未命名动作链 3"), ["b"]);
  assert.deepEqual(search("alphabeta"), []);
  assert.deepEqual(search(""), ["c", "b", "a"]);
  assert.deepEqual([...index.incoming], ["b"]);
});

test("分组搜索跨字段匹配全部关键词，兼容重音和全角字符，不索引动作参数", () => {
  const ctx = vm.createContext({});
  vm.runInContext(read("extension/shortcuts.js"), ctx);
  const chains = {
    a: { name: "Café", groupName: " 项目Ａ ", description: "周报", actions: [{ type: "copy_text", text: "private" }] },
    b: { name: "CAFE", groupName: "项目B", actions: [{ type: "copy_text" }] },
    c: { name: "Cafe", groupName: { label: "项目A" }, actions: [] },
  };
  const index = ctx.createChainIndex(chains, ["b", "c", "a"], null, () => "复制文本");
  const search = query => Array.from(index.search(query));
  assert.equal(ctx.chainGroupName(chains.a), "项目Ａ");
  assert.equal(ctx.chainGroupName(chains.c), "");
  assert.deepEqual(search("复制  ＣＡＦÉ"), ["b", "a"]);
  assert.deepEqual(search("项目a　copy_text 周报 cafe"), ["a"]);
  assert.deepEqual(search("项目A"), ["a"]);
  assert.deepEqual(search("private"), []);
});

test("动作点击行为规范化与默认链 1 号槽位快捷键解耦", () => {
  const ctx = vm.createContext({});
  vm.runInContext(read("extension/shortcuts.js"), ctx);

  assert.equal(ctx.normalizeActionClickBehavior(undefined), "popup");
  assert.equal(ctx.normalizeActionClickBehavior("invalid"), "popup");
  for (const mode of ["popup", "sidePanel", "defaultChain", "options"]) {
    assert.equal(ctx.normalizeActionClickBehavior(mode), mode);
  }

  const shortcuts = new Map(Object.entries({ execute_default_chain: 'Ctrl+Shift+H', execute_chain_1: 'Ctrl+Shift+1', execute_chain_2: 'Ctrl+Shift+2' }));
  const order = ["chain_1", "chain_2", "chain_3"];
  const chains = { chain_1: { name: "A" }, chain_2: { name: "B" }, chain_3: { name: "C" } };

  for (const mode of ["popup", "sidePanel", "options"]) {
    const cfg = { actionClickBehavior: mode, defaultChain: "chain_1", chains };
    assert.equal(ctx.hotkeyChainCommandName("chain_1", order, cfg, shortcuts), "execute_default_chain");
    assert.equal(ctx.hotkeyChainCommandName("chain_2", order, cfg, shortcuts), "execute_chain_2");
  }
  const defaultChainCfg = { actionClickBehavior: "defaultChain", defaultChain: "chain_1", chains };
  assert.equal(ctx.hotkeyChainCommandName("chain_1", order, defaultChainCfg, shortcuts), "execute_default_chain");
  shortcuts.set("execute_default_chain", "");
  assert.equal(ctx.hotkeyChainCommandName("chain_1", order, defaultChainCfg, shortcuts), "execute_chain_1");
  shortcuts.set("execute_chain_1", "");
  assert.equal(ctx.hotkeyChainCommandName("chain_1", order, defaultChainCfg, shortcuts), "execute_default_chain");
  assert.equal(ctx.hotkeyChainCommandName("other", ["other", ...order], {...defaultChainCfg, chains: {...chains, other: {}}}, shortcuts), null);

  // A reordered literal chain can also receive a vacant display-order slot.
  const sparse = { defaultChain: "chain_1", chains: { chain_1: {}, custom: {} } };
  assert.equal(ctx.hotkeyChainCommandName("chain_1", ["custom", "chain_1"], sparse, shortcuts), "execute_chain_2");
  assert.equal(ctx.hotkeyChainCommandName("custom", ["custom", "chain_1"], sparse, shortcuts), null);
});

test("快捷键分配、清空和删除与命令执行、选择器及卡片一致", async () => {
  const config = {
    chains: { chain_1: { name: "Original" }, work: { name: "Work" }, other: { name: "Other" } },
    chainOrder: ["other", "work", "chain_1"],
    defaultChain: "other",
  };
  const commands = new Map([["execute_chain_1", "Ctrl+Shift+1"], ["execute_chain_2", ""]]);
  const runs = [];
  const ctx = vm.createContext({
    chrome: { commands: { getAll: async () => Array.from(commands, ([name, shortcut], i) => ({ name, shortcut, description: `Slot ${i + 1}` })) } },
    getConfig: async () => config,
    t: (key, fallback) => fallback,
    executeChain: async key => runs.push(key),
  });
  vm.runInContext(read("extension/shortcuts.js"), ctx);
  vm.runInContext(backgroundBetween("const chainDisplayName =", "async function buildContextMenus("), ctx);
  vm.runInContext(backgroundBetween("async function executeChainByNumber(", "async function syncActionPopup("), ctx);
  ctx.currentConfig = config;
  vm.runInContext(options.slice(options.indexOf("function getOrderedKeys()"), options.indexOf("let actionPickerTargetChainKey")), ctx);
  const settings = read("extension/shortcut-settings.js");
  vm.runInContext(settings.slice(settings.indexOf("function shortcutCommands("), settings.indexOf("function showTargetEditor(")), ctx);
  ctx.commandShortcuts = commands;
  ctx.commandLabels = new Map([["execute_chain_1", "Slot 1"]]);
  vm.runInContext(options.slice(options.indexOf("function buildOwnCommands("), options.indexOf("function buildManagementCommands(")), ctx);
  const badge = key => ctx.hotkeyChainCommandName(key, config.chainOrder, config, commands);
  await ctx.executeChainByNumber(1);
  await ctx.executeChainByNumber(2);
  assert.deepEqual(runs, ["chain_1", "work"]);
  assert.equal(badge("chain_1"), "execute_chain_1");
  assert.equal(badge("work"), "execute_chain_2");
  config.shortcutTargets = { execute_chain_1: "work", execute_chain_2: null };
  config.chainOrder = ["work", "other", "chain_1"];
  assert.equal(badge("chain_1"), null);
  assert.equal(badge("work"), "execute_chain_1");
  assert.equal(ctx.buildOwnCommands()[0].name, "Work");
  await ctx.executeChainByNumber(1);
  await ctx.executeChainByNumber(2);
  assert.deepEqual(runs, ["chain_1", "work", "work"]);
  delete config.chains.work;
  config.chainOrder.shift();
  assert.equal(badge("chain_1"), null);
  assert.equal(ctx.buildOwnCommands()[0].name, "Slot 1");
  await ctx.executeChainByNumber(1);
  assert.equal(runs.length, 3);
  delete config.shortcutTargets.execute_chain_1;
  await ctx.executeChainByNumber(1);
  assert.deepEqual(runs, ["chain_1", "work", "work", "chain_1"]);
});

test("Ctrl+Shift+H routes to the default chain instead of the toolbar action", async () => {
  const { commands } = JSON.parse(read("extension/manifest.json"));
  assert.equal(commands.execute_default_chain.suggested_key.default, "Ctrl+Shift+H");
  assert.equal(commands._execute_action, undefined);
  let listener;
  const runs = [];
  const ctx = vm.createContext({
    chrome: { commands: { onCommand: { addListener: fn => { listener = fn; } } } },
    executeDefaultChain: async context => runs.push(["default", context.tabId]),
    executeChainByNumber: async number => runs.push(["number", number]),
  });
  vm.runInContext(backgroundBetween("// Handle command events (hotkeys)", "async function executeChainByNumber("), ctx);
  await listener("execute_default_chain", { id: 12 });
  await listener("execute_chain_2");
  await listener("_execute_action");
  assert.deepEqual(runs, [["default", 12], ["number", 2]]);
});

test("图标弹窗与侧栏交给 Chrome，默认链点击仅读取一次配置", async () => {
  let click, actionClickBehavior, reads = 0;
  const calls = [];
  const ctx = vm.createContext({
    chrome: {
      action: { onClicked: { addListener: fn => { click = fn; } } },
      runtime: { openOptionsPage: () => calls.push("options") },
    },
    getConfig: async () => {
      reads++;
      return { actionClickBehavior, chains: { first: {}, second: {} }, chainOrder: ["second", "first"] };
    },
    executeChain: (key, { tabId }) => calls.push([key, tabId]),
  });
  vm.runInContext(read("extension/shortcuts.js"), ctx);
  vm.runInContext(backgroundBetween("chrome.action.onClicked.addListener(", "// Execute template directly"), ctx);
  for (actionClickBehavior of ["popup", "sidePanel", "options", "defaultChain"]) {
    await click({ windowId: 12, id: 42 });
  }
  assert.equal(reads, 4);
  assert.deepEqual(calls, ["options", ["second", 42]]);
});

test("面板和弹窗只在本窗口执行，模板只构建一次，编辑器保留网页回退", async () => {
  let message, builds = 0, url = "chrome://settings/";
  const calls = [];
  const ctx = vm.createContext({
    chrome: { runtime: { id: "test", onMessage: { addListener: fn => message = fn } } },
    getActiveTab: async windowId => ({ id: windowId + 1, url }),
    resolveUserRunContext: async () => ({ tabId: 99 }),
    getConfig: async () => ({ chains: { page: { web: true }, browser: {} } }),
    chainNeedsWebTab: chain => chain.web || !!chain.actions,
    buildTemplateChainEntries: key => key === "known" && {
      entries: [["template:known", { actions: [++builds] }]],
    },
    t: (_, fallback) => fallback,
    executeChain: async (key, target) => {
      calls.push([key, target.tabId, target.inlineFeedback]);
      return { errorCount: 1 };
    },
  });
  vm.runInContext(backgroundBetween("function templateForRun(", "async function executeTemplate("), ctx);
  vm.runInContext(background.slice(background.indexOf("chrome.runtime.onMessage.addListener(")), ctx);
  const send = extra => new Promise(resolve => message({
    action: "executeChain", chainKey: "page", expectWebTab: true, windowId: 7, activeTabOnly: true, ...extra,
  }, { id: "test" }, resolve));
  assert.equal((await send({ fireAndForget: true })).reason, "noWebTab");
  assert.equal((await send({ chainKey: "browser" })).hadErrors, true);
  assert.equal((await send({ activeTabOnly: false })).tabId, 99);
  url = "https://example.org/";
  assert.equal((await send({ action: "executeTemplate", templateKey: "missing", fireAndForget: true })).success, false);
  assert.equal((await send({ action: "executeTemplate", templateKey: "known", fireAndForget: true })).started, true);
  assert.equal(builds, 1);
  assert.deepEqual(calls, [["browser", 8, true], ["page", 99, true], ["template:known", 8, false]]);
});

test("按页面上下文和最近使用标记动作链，保持手动顺序", () => {
  const ctx = vm.createContext({});
  vm.runInContext(read("extension/shortcuts.js"), ctx);

  const chains = {
    plain1: { name: "Plain 1", actions: [{ type: "scroll_to_top" }] },
    plain2: { name: "Plain 2", actions: [{ type: "copy_url" }] },
    recentOld: { name: "Recent Old", actions: [{ type: "copy_title" }] },
    recentNew: { name: "Recent New", actions: [{ type: "reload_page" }] },
    media: { name: "Media", actions: [{ type: "media_speed_up" }] },
    selAction: { name: "Sel Action", actions: [{ type: "ai_explain" }] },
    selVar: { name: "Sel Var", actions: [{ type: "copy_text", text: "> {selection}" }] },
    urlAuto: { name: "URL Auto", autoRunPatterns: "*github.com*", actions: [{ type: "copy_url" }] },
    urlCond: { name: "URL Cond", actions: [{ type: "if_url_matches", pattern: "github.com/rockbenben" }] },
  };
  const order = Object.keys(chains);
  const history = [
    { chainKey: "template:aiExplain", ts: 9999 },
    { chainKey: "missing", ts: 9998 },
    { chainKey: "recentOld", ts: 100 },
    { chainKey: "recentNew", ts: 200 },
    { chainKey: "recentOld", ts: 50 },
  ];

  const ranked = ctx.chainContextReasons(
    order,
    chains,
    { url: "https://github.com/rockbenben/hotkey-chain", hasSelection: true, hasMedia: true },
    history
  );
  assert.deepEqual(Array.from(ranked.keys()), order.filter(key => !key.startsWith("plain")));
  assert.equal(ranked.get("urlAuto"), "url");
  assert.equal(ranked.get("urlCond"), "url");
  assert.equal(ranked.get("selAction"), "selection");
  assert.equal(ranked.get("selVar"), "selection");
  assert.equal(ranked.get("media"), "media");
  assert.equal(ranked.get("recentNew"), "recent");
  assert.equal(ranked.get("recentOld"), "recent");
  assert.equal(ranked.has("plain1"), false);
  assert.equal(ranked.has("plain2"), false);

  const plainRanked = ctx.chainContextReasons(order, chains, {}, []);
  assert.equal(plainRanked.size, 0);
});

test("快捷选择器弹窗、默认固定右键菜单与智能推荐接线完整", () => {
  const manifest = JSON.parse(read("extension/manifest.json"));
  assert.equal(manifest.action?.default_popup, "sidepanel.html?mode=popup");

  const defaultCfg = background.slice(background.indexOf("function createDefaultConfig("), background.indexOf("let configWriteQueue"));
  assert.ok(defaultCfg.includes('actionClickBehavior: "popup"'), "createDefaultConfig 应默认使用 popup");
  assert.ok((defaultCfg.match(/pinToMenu:\s*true/g) || []).length >= 3, "默认链至少应有 3 条默认固定到右键菜单");

  assert.ok(background.includes("async function syncActionPopup("), "缺少 syncActionPopup");
  assert.ok(background.includes("chrome.action.setPopup"), "缺少 chrome.action.setPopup 动态切换");
  assert.ok(background.includes("async function getActiveTabContext("), "缺少 getActiveTabContext");
  assert.ok(background.includes('request.action === "getActiveTabContext"'), "onMessage 缺少 getActiveTabContext");
  assert.ok(background.includes("request.fireAndForget"), "executeChain/executeTemplate 缺少 fireAndForget");
  const omniboxBlock = background.slice(
    background.indexOf("function matchingChains("),
    background.indexOf("chrome.omnibox.onInputEntered.addListener")
  );
  assert.ok(omniboxBlock.includes("const ordered = getOrderedChainKeys(config);"), "omnibox 应遵循手动 chainOrder");
  assert.ok(!omniboxBlock.includes("chainContextReasons("), "omnibox 不得覆盖手动 chainOrder");

  const sp = read("extension/sidepanel.js");
  assert.ok(sp.includes("createChainIndex(currentConfig.chains, rawOrder, t, actionLabel)"), "sidepanel 应按手动 rawOrder 渲染动作链");
  assert.ok(sp.includes("searchInput?.focus()"), "打开面板时应自动聚焦搜索框");
  assert.ok(sp.includes("dockSidePanelBtn"), "缺少弹窗切回侧边栏按钮逻辑");
  assert.ok(sp.includes("window.close()"), "弹窗触发运行后应自动关闭");
  assert.ok(sp.includes("/^[1-9]$/"), "缺少 1-9 数字键直达逻辑");
  assert.ok(read("extension/sidepanel.html").includes('id="dockSidePanelBtn"'), "sidepanel.html 缺少 dockSidePanelBtn");
  assert.ok(read("extension/options.html").includes('value="popup"'), "options.html 缺少 popup 图标点击选项");
});

test("ai_summarize 响应划选上下文，findSuggestedTemplates 联动搜索与上下文", () => {
  const ctx = vm.createContext({});
  vm.runInContext(read("extension/shortcuts.js"), ctx);

  const chains = {
    sum: { name: "AI Sum", actions: [{ type: "ai_summarize" }] },
    plain: { name: "Plain", actions: [{ type: "scroll_to_top" }] },
  };
  const ranked = ctx.chainContextReasons(["plain", "sum"], chains, { hasSelection: true }, []);
  assert.equal(ranked.get("sum"), "selection");

  const metas = vm.runInContext("CHAIN_TEMPLATES_METAS", ctx);
  const searchRes = ctx.findSuggestedTemplates(metas, {}, "pdf", (_k, f) => f, ranked);
  assert.equal(searchRes.mode, "search");
  assert.ok(searchRes.templates.some((tpl) => tpl.key === "downloadFiles"));

  // Selection already covered by user chain -> do not duplicate selection templates; media not covered -> suggest media templates.
  const ctxRes = ctx.findSuggestedTemplates(metas, { hasSelection: true, hasMedia: true }, "", (_k, f) => f, ranked);
  assert.equal(ctxRes.mode, "context");
  assert.ok(ctxRes.templates.length > 0 && ctxRes.templates.length <= 2);
  assert.ok(ctxRes.templates.every((tpl) => tpl.category === "reading"));

  // When nothing is covered and both signals exist, cap at 2 non-AI templates.
  const bothRes = ctx.findSuggestedTemplates(metas, { hasSelection: true, hasMedia: true }, "", (_k, f) => f, new Map());
  assert.equal(bothRes.templates.length, 2);
  assert.ok(bothRes.templates.every((tpl) => !tpl.requiresAi));
});

test("模板推荐能按本地化动作名和分类搜索", () => {
  const ctx = createChainTestContext();
  const metas = vm.runInContext("CHAIN_TEMPLATES_METAS", ctx);
  const labels = { actionName_media_pip: "Floating video window", tmpl_cat_tabs: "Tab tools" };
  const search = (query) => ctx.findSuggestedTemplates(metas, {}, query, (key, fallback) => labels[key] || fallback).templates;
  assert.deepEqual(Array.from(search("  FLOATING video "), (tpl) => tpl.key), ["mediaPip"]);
  const tabs = search("Tab tools");
  assert.ok(tabs.length && tabs.every((tpl) => tpl.category === "tabs"));
  assert.equal(search("missing template xyz").length, 0);
  labels.actionName_speak_text = "Énoncer le texte";
  assert.deepEqual(Array.from(search("  enoncer  AI_SUMMARIZE "), t => t.key), ["pipelineSummarySpeak"]);
  assert.deepEqual(Array.from(search("if_has_selection translate_page"), t => t.key), ["smartTranslate"]);
});

test("chainNeedsWebTab 放行纯浏览器链并拦截依赖网页的链", () => {
  const ctx = createChainTestContext();
  const chains = {
    reading: { actions: [{ type: "scroll_to_top" }, { type: "zoom_in" }] },
    tidy: { actions: [{ type: "close_duplicate_tabs" }, { type: "sort_tabs_by_url" }, { type: "group_tabs_by_domain" }] },
    workstation: {
      actions: [
        { type: "open_top_sites", count: 5 },
        { type: "run_chain", chainKey: "tidy" },
        { type: "show_notification", text: "Ready" },
      ],
    },
    workstationNeedsPage: {
      actions: [
        { type: "open_top_sites", count: 5 },
        { type: "run_chain", chainKey: "reading" },
      ],
    },
    copyMd: { actions: [{ type: "copy_as_markdown" }] },
    openUrlWithSel: { actions: [{ type: "open_url", url: "https://example.com/?q={selection}", openIn: "new" }] },
    openFixedUrl: { actions: [{ type: "open_url", url: "https://example.com/", openIn: "new" }] },
    copyTabs: { actions: [{ type: "copy_all_tabs", format: "markdown" }] },
  };
  assert.equal(ctx.chainNeedsWebTab(chains.reading, chains), true);
  assert.equal(ctx.chainNeedsWebTab(chains.tidy, chains), false);
  assert.equal(ctx.chainNeedsWebTab(chains.workstation, chains), false);
  assert.equal(ctx.chainNeedsWebTab(chains.workstationNeedsPage, chains), true);
  assert.equal(ctx.chainNeedsWebTab(chains.copyMd, chains), true);
  assert.equal(ctx.chainNeedsWebTab(chains.openUrlWithSel, chains), true);
  assert.equal(ctx.chainNeedsWebTab(chains.openFixedUrl, chains), false);
  assert.equal(ctx.chainNeedsWebTab(chains.copyTabs, chains), false);
});

test("resolveUserRunContext 优先选择来源窗口的活动网页标签", async () => {
  const ctx = vm.createContext({
    chrome: {
      storage: { session: { get: async () => ({ lastUserTabId: 101 }) } },
      tabs: {
        get: async (id) => (id === 101 ? { id: 101, windowId: 1, url: "https://win-a.example/" } : null),
        query: async (q) => {
          if (q.active && q.windowId === 2) return [{ id: 202, windowId: 2, url: "https://win-b.example/" }];
          return [{ id: 101, windowId: 1, url: "https://win-a.example/" }];
        },
      },
    },
    lastUserTabId: 101,
  });
  vm.runInContext(backgroundBetween("async function resolveUserRunContext(", "// --- Run-state badge feedback"), ctx);
  const picked = await ctx.resolveUserRunContext(2);
  assert.equal(picked.tabId, 202);
  const fallback = await ctx.resolveUserRunContext(undefined);
  assert.equal(fallback.tabId, 101);
});

test("sidepanel 保持手动 chainOrder 并保留上下文/最近徽章与归一化槽位", async () => {
  const spSrc = read("extension/sidepanel.js");
  const makeClassList = () => {
    const set = new Set();
    return {
      add: (c) => set.add(c),
      remove: (c) => set.delete(c),
      contains: (c) => set.has(c),
      toggle: (c, force) => {
        const next = force === undefined ? !set.has(c) : Boolean(force);
        if (next) set.add(c);
        else set.delete(c);
        return next;
      },
    };
  };
  const makeRow = (key) => {
    const run = { classList: makeClassList() };
    const kbd = { textContent: "", classList: makeClassList() };
    const reason = { textContent: "", classList: makeClassList() };
    return {
      dataset: { chainKey: key, chainName: "" },
      querySelector: (sel) => (sel === ".chain-index-kbd" ? kbd : sel === ".reason-chip" ? reason : sel === ".btn-run" ? run : null),
    };
  };
  const chainsList = { children: [], innerHTML: "", after: () => {} };
  const suggestedSection = { classList: makeClassList() };
  const suggestedList = { innerHTML: "", appendChild: () => {} };
  const emptyState = { classList: makeClassList() };
  const chainCountEl = { textContent: "" };
  const elements = {
    chainsList,
    suggestedTemplatesSection: suggestedSection,
    suggestedTemplatesList: suggestedList,
    emptyState,
    chainCount: chainCountEl,
    quickHint: {}, numberHint: {},
    searchInput: { value: "" },
  };
  const sentMessages = [];
  const ctx = vm.createContext({
    Map,
    Set,
    Array,
    Object,
    String,
    Number,
    Boolean,
    console,
    currentConfig: {
      chains: {
        first: { name: "First", actions: [{ type: "scroll_to_top" }] },
        second: { name: "Second", actions: [{ type: "copy_title" }] },
        third: { name: "Third", actions: [{ type: "media_speed_up" }] },
        fourth: { name: "Fourth", actions: [{ type: "ai_explain" }] },
        fifth: { name: "Fifth", autoRunPatterns: "github.com", actions: [{ type: "copy_url" }] },
        sixth: { name: "Sixth", actions: [{ type: "reload_page" }] },
      },
      // Duplicate, stale, and missing ("sixth") entries
      chainOrder: ["first", "stale", "first", "second", "third", "fourth", "fifth"],
    },
    chainIndex: null,
    showChainRows: null,
    rankedReasons: new Map(),
    isPopupMode: false,
    currentTab: "chains",
    commandShortcuts: new Map(Array.from({ length: 9 }, (_, i) => [`execute_chain_${i + 1}`, `Ctrl+Shift+${i + 1}`])),
    runHistory: [{ chainKey: "second", ts: 99999 }],
    activeTabContext: { url: "https://github.com/rockbenben/hotkey-chain", hasSelection: true, hasMedia: true },
    REASON_LABELS: {
      url: ["sidepanel_badge_thisSite", "This site"],
      selection: ["sidepanel_badge_selection", "Selection"],
      media: ["sidepanel_badge_media", "Media"],
      recent: ["sidepanel_badge_recent", "Recent"],
    },
    t: (_k, fallback) => fallback || _k,
    actionLabel: (type) => type,
    document: {
      activeElement: { closest: () => null },
      querySelector: () => ({ insertBefore: () => {} }),
      getElementById: (id) => elements[id] || null,
    },
    createChainRow: makeRow,
    createChainList: (container, createItem) => (keys) => {
      container.children = keys.map((k) => createItem(k));
    },
    createTemplateRow: () => ({}),
    showEmptyState: () => {},
    chrome: {
      runtime: {
        sendMessage: async (msg) => {
          sentMessages.push(msg);
          return ctx.currentConfig;
        },
      },
      commands: {
        getAll: async () => Array.from({ length: 9 }, (_, i) => ({ name: `execute_chain_${i + 1}`, shortcut: `Ctrl+Shift+${i + 1}` })),
      },
    },
    getVisibleRows: () => chainsList.children,
  });
  vm.runInContext(read("extension/shortcuts.js"), ctx);
  const fnBetween = (start, end) => spSrc.slice(spSrc.indexOf(start), spSrc.indexOf(end));
  vm.runInContext(read("extension/chain-list.js").split("function createChainList(")[0], ctx);
  vm.runInContext(fnBetween("function shortcutForChain(", "async function applyPanelLocale("), ctx);
  vm.runInContext(fnBetween("async function loadChains(", "function renderTemplateCategories("), ctx);
  vm.runInContext(fnBetween("function renderChains(", "function createChainRow("), ctx);

  await ctx.loadChains();

  const expectedOrder = ["first", "second", "third", "fourth", "fifth", "sixth"];
  assert.deepEqual(Array.from(ctx.getOrderedKeys()), expectedOrder);
  assert.equal(ctx.shortcutForChain("second"), "Ctrl+Shift+2");
  assert.equal(ctx.shortcutForChain("sixth"), "Ctrl+Shift+6");

  // Even with url/selection/media/recent matches on later chains, rendered rows stay in manual chainOrder.
  assert.deepEqual(Array.from(chainsList.children, (r) => r.dataset.chainKey), expectedOrder);
  assert.deepEqual(Array.from(chainsList.children, (r) => r.querySelector(".chain-index-kbd").textContent), ["1", "2", "3", "4", "5", "6"]);
  assert.deepEqual(Array.from(chainsList.children, r => r.querySelector(".btn-run").ariaKeyShortcuts), ["1", "2", "3", "4", "5", "6"]);
  assert.equal(chainsList.children[0].querySelector(".reason-chip").classList.contains("d-none"), true);
  assert.equal(chainsList.children[1].querySelector(".reason-chip").textContent, "Recent");
  assert.equal(chainsList.children[2].querySelector(".reason-chip").textContent, "Media");
  assert.equal(chainsList.children[3].querySelector(".reason-chip").textContent, "Selection");
  assert.equal(chainsList.children[4].querySelector(".reason-chip").textContent, "This site");
  assert.equal(chainsList.children[5].querySelector(".reason-chip").classList.contains("d-none"), true);
});

test("options 立即保存排序、归一化顺序并保留外部前置新增位置", async () => {
  const optSrc = read("extension/options.js");
  const sent = [];
  const timers = [];
  const cleared = [];
  const ctx = vm.createContext({
    Map,
    Set,
    Array,
    Object,
    JSON,
    console,
    editingChainId: null,
    currentConfig: {
      chains: {
        a: { name: "A", actions: [] },
        b: { name: "B", actions: [] },
        c: { name: "C", actions: [] },
      },
      chainOrder: ["b", "stale", "b", "a"],
    },
    setTimeout: (fn, ms) => {
      const id = timers.length + 1;
      timers.push({ id, fn, ms });
      return id;
    },
    clearTimeout: (id) => cleared.push(id),
    setSaveStatus: () => {},
    showMessage: () => {},
    t: (_k, fallback) => fallback || _k,
    chrome: {
      runtime: {
        sendMessage: async (msg) => {
          sent.push(JSON.parse(JSON.stringify(msg)));
          return { success: true };
        },
      },
    },
  });
  vm.runInContext(read("extension/shortcuts.js"), ctx);
  vm.runInContext(optSrc.slice(optSrc.indexOf("function getOrderedKeys()"), optSrc.indexOf("function displayNameOf(")), ctx);
  vm.runInContext(optSrc.slice(optSrc.indexOf("let saveConfigTimer ="), optSrc.indexOf("function readCountdownSeconds(")), ctx);

  // Normalization drops stale/duplicate keys and appends missing keys.
  assert.deepEqual(Array.from(ctx.getOrderedKeys()), ["b", "a", "c"]);

  // Debounced edit queues a 400ms timer without sending immediately.
  ctx.saveConfig();
  assert.equal(sent.length, 0);
  assert.equal(timers.length, 1);
  assert.equal(timers[0].ms, 400);

  // Immediate reorder cancels pending timer and flushes right away.
  await ctx.saveConfig({ full: true, immediate: true });
  assert.ok(cleared.includes(timers[0].id));
  assert.equal(sent.length, 1);
  assert.equal(sent[0].action, "saveConfig");
  assert.deepEqual(sent[0].config.chainOrder, ["b", "stale", "b", "a"]);

  // External additions prepended before existing chains keep their front position.
  ctx.currentConfig.chainOrder = ["b", "a", "c"];
  ctx.mergeExternalAdditions({
    chains: {
      extFront1: { name: "Front 1", actions: [] },
      extFront2: { name: "Front 2", actions: [] },
      a: { name: "A", actions: [] },
      b: { name: "B", actions: [] },
      c: { name: "C", actions: [] },
      extBack: { name: "Back", actions: [] },
    },
    chainOrder: ["extFront1", "extFront2", "b", "a", "c", "extBack"],
  });
  assert.deepEqual(Array.from(ctx.currentConfig.chainOrder), ["extFront1", "extFront2", "b", "a", "c", "extBack"]);
});

test("连续排序后试运行等待最新步骤保存，写入失败时不执行旧链", async () => {
  let release;
  const events = [];
  const ctx = vm.createContext({
    currentConfig: { chains: { a: { name: "A", actions: [{ type: "wait", delay: 1 }] } } },
    editingChainId: "a", setSaveStatus() {}, showMessage() {}, t: key => key,
    console: { error() {} }, setTimeout, clearTimeout,
    chrome: { tabs: { getCurrent: async () => ({ windowId: 1 }) }, runtime: {
      sendMessage: async msg => {
        if (msg.action === "saveChains") {
          events.push(msg.chains.a.actions[0].delay);
          return new Promise(resolve => { release = resolve; });
        }
        events.push(msg.action);
        return { success: true };
      },
    } },
    displayNameOf: () => "A", runNotice: () => null,
  });
  vm.runInContext(options.slice(options.indexOf("let saveConfigTimer ="), options.indexOf("function readCountdownSeconds(")), ctx);
  vm.runInContext(options.slice(options.indexOf("async function executeChain("), options.indexOf("// Set default chain")), ctx);
  const first = ctx.saveConfig({ immediate: true });
  ctx.currentConfig.chains.a.actions[0].delay = 2;
  ctx.saveConfig();
  const testRun = ctx.executeChain("a");
  assert.deepEqual(events, [1]);
  release({ success: true });
  await new Promise(resolve => setImmediate(resolve));
  assert.deepEqual(events, [1, 2]);
  release({ success: true });
  await Promise.all([first, testRun]);
  assert.deepEqual(events, [1, 2, "executeChain"]);
  ctx.saveConfig();
  const failed = ctx.executeChain("a");
  release({ success: false, error: "quota" });
  await failed;
  assert.deepEqual(events, [1, 2, "executeChain", 2]);
  assert.ok(vm.runInContext("saveConfigDirty", ctx));
});

test("替换保留步骤输出变量及适用的分支，复制独立嵌套参数，越界操作不改变步骤", async () => {
  const actions = [{ type: "prompt_input", delay: 350, outputVar: "answer", continueOnError: true,
    elseChainKey: "other", defaultValue: "old" }];
  const ctx = createChainTestContext({
    crypto, structuredClone, currentConfig: { chains: { a: { actions } } }, editingChainId: "a",
    commitStepEdit() {}, focusActionStep() {},
  });
  vm.runInContext(options.slice(options.indexOf("function createAction("), options.indexOf("async function pickElementForAction(")), ctx);
  ctx.commitStepEdit = () => {};
  ctx.focusActionStep = () => {};
  await ctx.addActionToChain("a", "confirm", 0);
  assert.equal(actions[0].elseChainKey, "other");
  assert.equal(actions[0].outputVar, "answer");
  assert.equal(actions[0].delay, 350);
  assert.ok(actions[0].continueOnError);
  assert.ok(!Object.hasOwn(actions[0], "defaultValue"));
  await ctx.addActionToChain("a", "copy_title", 0);
  assert.equal(actions[0].elseChainKey, undefined);
  assert.equal(actions[0].outputVar, "answer");
  await ctx.addActionToChain("a", "wait", 7);
  await ctx.moveAction("a", -1, 1);
  ctx.removeAction("a", 3);
  assert.equal(actions.length, 1);
  actions.push({ type: "call_extension", message: { list: [1] } });
  await ctx.duplicateAction("a", 1);
  actions[2].message.list.push(2);
  assert.deepEqual(actions[1].message.list, [1]);
  await ctx.addActionToChain("a", "inject_css");
  await ctx.duplicateAction("a", 3);
  assert.notEqual(actions[3].cssStepId, actions[4].cssStepId);
});

function batchFixture() {
  const context = vm.createContext({ crypto, structuredClone });
  vm.runInContext(read("extension/shortcuts.js") + "\n" + read("extension/transfer-data.js") + "\n" + read("extension/batch-data.js"), context);
  const config = {
    chains: {
      a: { name: "A", actions: [{ type: "call_chain", chainKey: "b", elseChainKey: "c" }],
        groupName: "Work", nextChainKey: "b", scheduleMinutes: 5, countdownSeconds: 60,
        autoRunPatterns: "https://example.org/*", pinToMenu: true },
      b: { name: "B", actions: [], fallbackChainKey: "a" },
      c: { name: "C", actions: [], nextChainKey: "a" },
      d: { name: "D", actions: [] },
    },
    chainOrder: ["c", "a", "b", "d"],
    defaultChain: "b",
    shortcutTargets: { execute_chain_1: "b", execute_chain_2: "d" },
  };
  return { config, context };
}

test("筛选后移动只重排匹配位置，保留所选相对顺序与其他设置，撤销保留后续修改", () => {
  const { config, context } = batchFixture();
  const original = structuredClone(config);
  const restore = context.moveSelectedChains(config, ["d", "a"], {
    position: "before", anchor: "c", scope: ["c", "a", "d"], groupName: "  Home  ",
  });
  assert.deepEqual(Array.from(config.chainOrder), ["a", "d", "b", "c"]);
  assert.deepEqual(config.chains.a, { ...original.chains.a, groupName: "Home" });
  assert.equal(config.chains.d.groupName, "Home");
  assert.deepEqual(config.shortcutTargets, original.shortcutTargets);
  const latest = structuredClone(config);
  latest.chains.e = { name: "E", actions: [] };
  latest.chainOrder.splice(2, 0, "e");
  latest.chains.d.groupName = "Later";
  latest.chains.a.name = "Renamed";
  restore(latest);
  assert.deepEqual(Array.from(latest.chainOrder), ["c", "a", "e", "b", "d"]);
  assert.equal(latest.chains.d.groupName, "Later");
  assert.deepEqual(latest.chains.a, { ...original.chains.a, name: "Renamed" });
});

test("移动到首尾、指定链后方和移出分组，空操作不写入", () => {
  const { config, context } = batchFixture();
  const move = (keys, position, options) => context.moveSelectedChains(config, keys, { position, ...options });
  assert.equal(move(["c"], "top"), null);
  move(["a"], "keep", { groupName: "" });
  assert.equal(config.chains.a.groupName, undefined);
  assert.deepEqual(config.chainOrder, ["c", "a", "b", "d"]);
  assert.equal(move(["a"], "keep", { groupName: "" }), null);
  move(["b", "d"], "top");
  assert.deepEqual(Array.from(config.chainOrder), ["b", "d", "c", "a"]);
  move(["b"], "bottom");
  assert.deepEqual(Array.from(config.chainOrder), ["d", "c", "a", "b"]);
  move(["a", "c"], "after", { anchor: "b" });
  assert.deepEqual(Array.from(config.chainOrder), ["d", "b", "c", "a"]);
});

test("移动遇到过期筛选顺序、未知目标或非法分组时不改动配置", () => {
  const { config, context } = batchFixture();
  const original = structuredClone(config);
  for (const options of [
    { scope: ["a", "c", "d"] }, { scope: ["c", "b"] }, { scope: ["a", "a", "d"] },
    { anchor: "a" }, { anchor: "gone" }, { position: "invalid" }, { groupName: "x".repeat(65) },
  ]) {
    assert.throws(() => context.moveSelectedChains(config, ["a"], {
      position: "after", anchor: "d", groupName: "Home", ...options,
    }));
    assert.deepEqual(config, original);
  }
});

test("单条副本紧邻原链且不继承触发器和置顶", () => {
  const { config, context } = batchFixture();
  const [copy] = context.duplicateSelectedChains(config, ["a"], "(copy)");
  assert.deepEqual(Array.from(config.chainOrder), ["c", "a", copy, "b", "d"]);
  assert.deepEqual(config.chains[copy], {
    name: "A (copy)", groupName: "Work", nextChainKey: "b",
    actions: config.chains.a.actions,
  });
});

test("连续复制和复制空白名称时，副本有可识别的独立名称", () => {
  const { config, context } = batchFixture();
  const copy = key => config.chains[context.duplicateSelectedChains(config, [key], "(copy)", (_, fallback, n) => "Chain " + n)[0]];
  assert.equal(copy("a").name, "A (copy)");
  assert.equal(copy("a").name, "A (copy) 2");
  config.chains.c.name = "  ";
  assert.equal(copy("c").name, "Chain 1 (copy)");
});

test("批量复制保留分组和外部链接，内部引用指向副本，副本不会自动运行", () => {
  const { config, context } = batchFixture();
  const original = structuredClone(config.chains);
  const [b, a] = context.duplicateSelectedChains(config, ["b", "a"], "(copy)");
  assert.notEqual(a, b);
  assert.deepEqual(Array.from(config.chainOrder), ["c", "a", "b", "d", b, a]);
  assert.equal(config.chains[b].fallbackChainKey, a);
  assert.deepEqual(config.chains[a], {
    name: "A (copy)", groupName: "Work", nextChainKey: b,
    actions: [{ type: "call_chain", chainKey: b, elseChainKey: "c" }],
  });
  for (const key of Object.keys(original)) assert.deepEqual(config.chains[key], original[key]);
});

test("批量删除保护最后一条，撤销能恢复顺序、默认链、分支与快捷键并保留后续编辑", () => {
  const { config, context } = batchFixture();
  const original = structuredClone(config);
  assert.throws(() => context.removeSelectedChains(config, config.chainOrder), { name: "RangeError" });
  assert.deepEqual(config, original);
  const restore = context.removeSelectedChains(config, ["b", "c"]);
  assert.deepEqual(Array.from(config.chainOrder), ["a", "d"]);
  assert.equal(config.defaultChain, "a");
  assert.equal(config.chains.a.nextChainKey, undefined);
  assert.equal(config.chains.a.actions[0].chainKey, "");
  assert.equal(config.chains.a.actions[0].elseChainKey, "");
  assert.deepEqual(config.shortcutTargets, { execute_chain_1: null, execute_chain_2: "d" });
  const latest = structuredClone(config);
  latest.chains.a.name = "Renamed";
  latest.chains.d.nextChainKey = "a";
  latest.chains.e = { name: "E", actions: [] };
  latest.chainOrder.unshift("e");
  restore(latest);
  assert.deepEqual(Array.from(latest.chainOrder), ["e", "c", "a", "b", "d"]);
  assert.equal(latest.defaultChain, "b");
  assert.deepEqual(latest.shortcutTargets, original.shortcutTargets);
  assert.deepEqual(latest.chains.a, { ...original.chains.a, name: "Renamed" });
  assert.equal(latest.chains.d.nextChainKey, "a");
  assert.deepEqual(latest.chains.b, original.chains.b);
  assert.deepEqual(latest.chains.c, original.chains.c);
});

test("stripTracking 仅移除常见追踪参数，保留功能参数与默认行为", async () => {
  const writes = [];
  const rawUrl = "https://example.org/watch?v=abc&t=42&utm_source=newsletter&fbclid=xyz&spm_id_from=333.1007&vd_source=999&ref=main#top";
  const cleanUrl = "https://example.org/watch?v=abc&t=42&ref=main#top";
  const tab = { id: 1, title: "Demo", url: rawUrl };
  const ctx = createChainTestContext({
    copyInExtension: async (text) => writes.push(text),
    sendToContent: async () => ({ success: true }),
  });

  await ctx.executeAction(tab, { type: "copy_url" });
  await ctx.executeAction(tab, { type: "copy_url", stripTracking: true });
  await ctx.executeAction(tab, { type: "copy_as_markdown" });
  await ctx.executeAction(tab, { type: "copy_as_markdown", stripTracking: true });
  assert.deepEqual(writes, [
    rawUrl,
    cleanUrl,
    `[Demo](${rawUrl})`,
    `[Demo](${cleanUrl})`,
  ]);
  // Non-HTTP URLs remain unchanged
  assert.equal(ctx.cleanTrackingUrl("chrome://extensions/?utm_source=x"), "chrome://extensions/?utm_source=x");
});

test("unlock_copy 在隔离环境放行复制与右键，仅注入到目标网页", async () => {
  const calls = [];
  const notices = [];
  const ctx = createChainTestContext({
    sendToContent: async (_, msg) => notices.push(msg),
    chrome: {
      scripting: {
        insertCSS: async opts => calls.push(opts),
        executeScript: async (opts) => {
          calls.push(opts);
          return [{ result: true, documentId: "test" }];
        },
      },
    },
  });

  const nonWeb = await ctx.executeAction({ id: 1, url: "chrome://settings" }, { type: "unlock_copy" });
  assert.ok(nonWeb.error);
  assert.equal(calls.length, 0);

  const web = await ctx.executeAction({ id: 2, url: "https://example.org/article" }, { type: "unlock_copy" });
  assert.equal(web.error, undefined);
  assert.equal(calls.length, 2);
  assert.notEqual(calls[0].world, "MAIN");
  assert.equal(calls[1].origin, "USER");
  assert.deepEqual(structuredClone(calls[1].target), { tabId: 2, documentIds: ["test"] });
  assert.deepEqual(structuredClone(calls[0].target), { tabId: 2, frameIds: [0] });
  assert.equal(notices.length, 1);
  assert.equal(notices[0].isError, false);
});

test("media_pip 进入和退出画中画，并处理无视频或拒绝错误", async () => {
  const makeContentHarness = (videos, { enabled = true, activePip = null } = {}) => {
    const events = [];
    const doc = {
      pictureInPictureEnabled: enabled,
      pictureInPictureElement: activePip,
      exitPictureInPicture: async () => {
        events.push("exit");
        doc.pictureInPictureElement = null;
      },
      querySelectorAll: (sel) => (sel === "video" ? videos : []),
      body: { appendChild: () => {} },
      createElement: () => ({ setAttribute: () => {}, remove: () => {}, style: {} }),
    };
    const ctx = vm.createContext({
      window: {},
      document: doc,
      loadLocaleMessages: async () => {},
      t: (_k, f) => f,
      chrome: {
        runtime: { onMessage: { addListener: () => {} } },
        i18n: { getMessage: () => "" },
        storage: { local: { get: async () => ({}) }, onChanged: { addListener: () => {} } },
      },
      setTimeout,
      clearTimeout,
      URL,
      console,
    });
    vm.runInContext(read("extension/content.js"), ctx);
    const dispatch = () => new Promise((resolve) => {
      ctx.handleBackgroundMessage({ action: "media_pip" }, {}, resolve);
    });
    return { dispatch, events, doc };
  };

  // No video
  const none = makeContentHarness([]);
  assert.equal((await none.dispatch()).success, false);

  // Picks playing video over paused larger one and clears disablePictureInPicture
  const pipCalls = [];
  const pausedBig = {
    paused: true, readyState: 4, disablePictureInPicture: false,
    getBoundingClientRect: () => ({ width: 800, height: 600 }),
    requestPictureInPicture: async () => pipCalls.push("big"),
  };
  const playingSmall = {
    paused: false, readyState: 4, disablePictureInPicture: true,
    getBoundingClientRect: () => ({ width: 320, height: 180 }),
    requestPictureInPicture: async () => pipCalls.push("playing"),
  };
  const enter = makeContentHarness([pausedBig, playingSmall]);
  assert.equal((await enter.dispatch()).success, true);
  assert.equal(playingSmall.disablePictureInPicture, false);
  assert.deepEqual(pipCalls, ["playing"]);

  // Exits when already in PiP
  const exit = makeContentHarness([], { activePip: playingSmall });
  assert.equal((await exit.dispatch()).success, true);
  assert.deepEqual(exit.events, ["exit"]);
});

test("buildTemplateChainEntries 为双链模板完整创建主链与伴侣链", () => {
  const ctx = vm.createContext({});
  vm.runInContext(read("extension/shortcuts.js"), ctx);
  const tFn = (k, f) => f;

  const branch = ctx.buildTemplateChainEntries("askAiSelection", tFn, 1000);
  assert.equal(branch.chainKey, "chain_1000");
  assert.equal(branch.companionKey, "chain_1001");
  assert.equal(branch.entries.length, 2);
  assert.equal(branch.entries[0][1].actions[0].elseChainKey, "chain_1001");
  assert.equal(branch.entries[1][1].actions[0].type, "show_notification");

  const pipe = ctx.buildTemplateChainEntries("pipelineSummarySpeak", tFn, 2000);
  assert.equal(pipe.entries.length, 2);
  assert.equal(pipe.entries[0][1].nextChainKey, "chain_2001");
  assert.equal(pipe.entries[0][1].passOutput, true);
  assert.equal(pipe.entries[0][1].actions[0].outputVar, "summary");
  assert.equal(pipe.entries[1][1].actions[0].type, "speak_text");
  assert.equal(pipe.entries[1][1].actions[0].text, "{summary}");

  const single = ctx.buildTemplateChainEntries("mediaPip", tFn, 3000);
  assert.equal(single.entries.length, 1);
  assert.equal(single.companionKey, null);

  const translateBranch = ctx.buildTemplateChainEntries("smartTranslate", tFn, 4000);
  assert.equal(translateBranch.entries.length, 2);
  assert.equal(translateBranch.entries[0][1].actions[0].elseChainKey, "chain_4001");
  assert.equal(translateBranch.entries[1][1].actions[0].type, "translate_page");

  const blockerBranch = ctx.buildTemplateChainEntries("siteBlockerGuard", tFn, 5000);
  assert.equal(blockerBranch.entries.length, 2);
  assert.equal(blockerBranch.entries[0][1].actions[0].elseChainKey, "chain_5001");
  assert.equal(blockerBranch.entries[1][1].actions[0].type, "close_tab");
});

test("tile_window 按屏幕可用区与回退尺寸计算半屏贴靠坐标", async () => {
  const updates = [];
  const ctx = createChainTestContext({
    chrome: {
      windows: {
        get: async () => ({ id: 7, left: 100, top: 50, width: 1200, height: 800, state: "maximized" }),
        update: async (id, patch) => {
          updates.push({ id, ...patch });
          return { id, ...patch };
        },
      },
      scripting: {
        executeScript: async () => [{ result: { left: 0, top: 0, width: 1920, height: 1040 } }],
      },
    },
  });

  await ctx.executeAction({ id: 1, windowId: 7, url: "https://example.org" }, { type: "tile_window", position: "left" });
  await ctx.executeAction({ id: 1, windowId: 7, url: "https://example.org" }, { type: "tile_window", position: "right" });
  await ctx.executeAction({ id: 1, windowId: 7, url: "https://example.org" }, { type: "tile_window", position: "bottom" });
  // Non-web page falls back to window bounds
  await ctx.executeAction({ id: 2, windowId: 7, url: "chrome://extensions" }, { type: "tile_window", position: "top" });

  assert.deepEqual(updates, [
    { id: 7, state: "normal", left: 0, top: 0, width: 960, height: 1040 },
    { id: 7, state: "normal", left: 960, top: 0, width: 960, height: 1040 },
    { id: 7, state: "normal", left: 0, top: 520, width: 1920, height: 520 },
    { id: 7, state: "normal", left: 100, top: 50, width: 1200, height: 400 },
  ]);
});

test("取色通过原生 EyeDropper 获取颜色，取消或超时不返回色值", async () => {
  let failure;
  const ctx = vm.createContext({
    window: { __hotkeyChainContentLoaded: true },
    AbortSignal,
    EyeDropper: class {
      async open({ signal }) {
        assert.ok(signal instanceof AbortSignal);
        if (failure) throw new DOMException("", failure);
        return { sRGBHex: "#654321" };
      }
    },
  });
  vm.runInContext(read("extension/content.js"), ctx);
  const pick = () => new Promise(resolve => ctx.handleBackgroundMessage({action: "pick_color"}, {}, resolve));
  assert.equal((await pick()).output, "#654321");
  for (failure of ["AbortError", "TimeoutError"]) {
    assert.deepEqual(structuredClone(await pick()), {success: true, output: "", cancelled: true});
  }
});

test("pick_color 复制十六进制色值，支持 noCopy 与取消中止", async () => {
  const writes = [];
  let reply = { success: true, output: "#3b82f6" };
  const ctx = createChainTestContext({
    copyInExtension: async (text) => writes.push(text),
    sendToContent: async () => reply,
  });
  const tab = { id: 1, url: "https://example.org" };

  const copied = await ctx.executeAction(tab, { type: "pick_color" });
  assert.equal(copied.output, "#3b82f6");
  assert.deepEqual(writes, ["#3b82f6"]);

  const quiet = await ctx.executeAction(tab, { type: "pick_color", noCopy: true });
  assert.equal(quiet.output, "#3b82f6");
  assert.equal(writes.length, 1);

  reply = { success: true, output: "", cancelled: true };
  const cancelled = await ctx.executeAction(tab, { type: "pick_color" });
  assert.equal(cancelled.stop, true);
  assert.equal(cancelled.output, "");
});

test("show_qrcode 净化追踪参数并本地编码标准 QR 矩阵", async () => {
  const sent = [];
  const ctx = createChainTestContext({
    sendToContent: async (_tabId, msg) => {
      sent.push(msg);
      return { success: true, output: msg.text };
    },
  });
  const tab = { id: 1, title: "Demo", url: "https://example.org/p?id=5&utm_source=x&fbclid=y" };
  const res = await ctx.executeAction(tab, { type: "show_qrcode", stripTracking: true });
  assert.equal(res.output, "https://example.org/p?id=5");
  assert.equal(sent[0].action, "show_qrcode");
  assert.equal(sent[0].text, "https://example.org/p?id=5");

  // Verify local ISO/IEC 18004 QR matrix encoder across short, medium, v7+ and overflow inputs
  const contentCtx = vm.createContext({
    window: {},
    document: { body: { appendChild: () => {} }, createElement: () => ({ setAttribute: () => {}, remove: () => {}, style: {} }) },
    loadLocaleMessages: async () => {},
    t: (_k, f) => f,
    chrome: {
      runtime: { onMessage: { addListener: () => {} } },
      i18n: { getMessage: () => "" },
      storage: { local: { get: async () => ({}) }, onChanged: { addListener: () => {} } },
    },
    TextEncoder,
    setTimeout,
    clearTimeout,
    URL,
    console,
  });
  vm.runInContext(read("extension/content.js"), contentCtx);

  const m1 = contentCtx.encodeQrMatrix("https://a.co");
  assert.equal(m1.length, 21); // Version 1
  // Top-left finder 7x7 outer ring & 3x3 center
  assert.equal(m1[0][0], 1);
  assert.equal(m1[1][1], 0);
  assert.equal(m1[3][3], 1);
  // Dark module at (4*v + 9, 8)
  assert.equal(m1[13][8], 1);

  const m7 = contentCtx.encodeQrMatrix("https://example.org/" + "a".repeat(120));
  assert.ok(m7 && m7.length >= 45, "Long URL should produce Version 7+ matrix");
  assert.equal(m7[m7.length - 8][8], 1);

  const overflow = contentCtx.encodeQrMatrix("x".repeat(600));
  assert.equal(overflow, null);
});

test("extract_selector 支持 Markdown 离线转换标题、链接、代码块与表格", () => {
  const makeNode = (tag, attrs = {}, children = []) => {
    const node = {
      nodeType: 1,
      tagName: tag.toUpperCase(),
      hidden: false,
      className: attrs.class || "",
      getAttribute: (name) => attrs[name] ?? null,
      childNodes: [],
      children: [],
      querySelector: () => null,
      querySelectorAll: () => [],
    };
    for (const c of children) {
      const child = typeof c === "string" ? { nodeType: 3, nodeValue: c } : c;
      node.childNodes.push(child);
      if (child.nodeType === 1) node.children.push(child);
    }
    Object.defineProperty(node, "textContent", {
      get: () => node.childNodes.map((c) => (c.nodeType === 3 ? c.nodeValue : c.textContent)).join(""),
    });
    node.querySelector = (sel) => (sel === "code" ? node.children.find((c) => c.tagName === "CODE") || null : null);
    node.querySelectorAll = (sel) => {
      if (sel !== "tr") return [];
      const rows = [];
      const visit = (n) => {
        for (const ch of n.children || []) {
          if (ch.tagName === "TR") rows.push(ch);
          visit(ch);
        }
      };
      visit(node);
      return rows;
    };
    return node;
  };

  const article = makeNode("article", {}, [
    makeNode("h2", {}, ["Release Notes"]),
    makeNode("p", {}, ["See ", makeNode("a", { href: "/docs" }, ["the docs"]), " for ", makeNode("strong", {}, ["details"]), "."]),
    makeNode("pre", {}, [makeNode("code", { class: "language-js" }, ["const x = 1;"])]),
    makeNode("table", {}, [
      makeNode("tr", {}, [makeNode("th", {}, ["Key"]), makeNode("th", {}, ["Val"])]),
      makeNode("tr", {}, [makeNode("td", {}, ["A"]), makeNode("td", {}, ["1"])]),
    ]),
  ]);

  const contentCtx = vm.createContext({
    window: {},
    document: { baseURI: "https://example.org/blog/post" },
    loadLocaleMessages: async () => {},
    t: (_k, f) => f,
    chrome: {
      runtime: { onMessage: { addListener: () => {} } },
      i18n: { getMessage: () => "" },
      storage: { local: { get: async () => ({}) }, onChanged: { addListener: () => {} } },
    },
    URL,
    console,
  });
  vm.runInContext(read("extension/content.js"), contentCtx);

  const md = contentCtx.elementToMarkdown(article);
  assert.ok(md.includes("## Release Notes"), md);
  assert.ok(md.includes("[the docs](https://example.org/docs)"), md);
  assert.ok(md.includes("**details**"), md);
  assert.ok(md.includes("```js\nconst x = 1;\n```"), md);
  assert.ok(md.includes("| Key | Val |\n| --- | --- |\n| A | 1 |"), md);
});

test("copy_title 支持 noCopy 仅输出变量而不覆盖剪贴板", async () => {
  const writes = [];
  const ctx = createChainTestContext({
    copyInExtension: async (text) => writes.push(text),
    sendToContent: async () => ({ success: true }),
  });
  const tab = { id: 1, title: "Original Title", url: "https://example.org" };
  const silent = await ctx.executeAction(tab, { type: "copy_title", noCopy: true });
  assert.equal(silent.output, "Original Title");
  assert.equal(writes.length, 0);

  const loud = await ctx.executeAction(tab, { type: "copy_title" });
  assert.equal(loud.output, "Original Title");
  assert.deepEqual(writes, ["Original Title"]);
});

test("缩放使用 Chromium 原生档位、用户自定义默认档及 Chrome 重置", async () => {
  const values = [];
  let zoom = 1.1, defaultZoomFactor = 1;
  const ctx = createChainTestContext({chrome: {tabs: {
    getZoom: async () => zoom,
    getZoomSettings: async () => ({ defaultZoomFactor }),
    setZoom: async (id, value) => values.push([id, value]),
  }}});
  const run = type => ctx.executeAction({id: 7}, {type});
  await run("zoom_in");
  await run("zoom_out");
  zoom = 4;
  await run("zoom_in");
  zoom = 5;
  await run("zoom_in");
  zoom = 0.25;
  await run("zoom_out");
  zoom = 1.1;
  defaultZoomFactor = 1.2;
  await run("zoom_in");
  zoom = 1 / 3 + 0.000001;
  await run("zoom_out");
  await run("zoom_reset");
  assert.deepEqual(values, [[7, 1.25], [7, 1], [7, 5], [7, 1.2], [7, 0.25], [7, 0]]);
});

test("原生新标签和常访站点归属动作来源窗口，使用 Promise API", async () => {
  const opened = [], notices = [];
  const ctx = createChainTestContext({
    chrome: {
      tabs: { create: async options => { opened.push(structuredClone(options)); return { id: 8 }; } },
      topSites: { get: async () => [{url: "https://example.org"}, {url: ""}, {url: "https://example.org"}, {url: "https://example.com"}] },
    },
    showSystemNotification: async message => notices.push(message),
  });
  const tab = {id: 7, windowId: 3};
  await ctx.executeAction(tab, {type: "new_tab"});
  const result = await ctx.executeAction(tab, {type: "open_top_sites", count: 2});
  assert.deepEqual(opened, [{windowId: 3}, {url: "https://example.org", active: false, windowId: 3}, {url: "https://example.com", active: false, windowId: 3}]);
  assert.equal(result.output, "https://example.org\nhttps://example.com");
  assert.equal(notices.length, 0);
  ctx.chrome.topSites.get = async () => [];
  assert.ok((await ctx.executeAction(tab, {type: "open_top_sites"})).error);
});

test("系统通知保留标题和模板输出，原生拒绝时动作失败但辅助提示不影响原操作", async () => {
  const messages = [];
  const ctx = createChainTestContext({ console: {warn() {}, error() {}},
    chrome: { notifications: { create: async opts => messages.push(opts.message) } } });
  vm.runInContext(backgroundBetween("async function showSystemNotification(", "// Language name mappings"), ctx);
  const action = {type: "show_notification", text: "{output}!"};
  assert.equal(ctx.actionNeedsTab(action), false);
  assert.equal((await ctx.executeAction(null, action, {lastOutput: "OK"})).output, "OK!");
  for (const text of ["", "{title}", "{selection}", "{clipboard}"]) assert.ok(ctx.actionNeedsTab({...action, text}));
  await ctx.executeAction({title: "Title"}, {...action, text: ""});
  assert.deepEqual(messages, ["OK!", "Title"]);
  const failure = new Error("Notifications denied");
  let attempts = 0;
  ctx.chrome.notifications.create = async () => { attempts++; throw failure; };
  assert.equal((await ctx.executeAction(null, action)).error, failure);
  await ctx.showSystemNotification("Optional");
  const result = await ctx.executeChain("notify", {chain: {name: "Reminder", actions: [action]}});
  assert.equal(result.errorCount, 1);
  assert.equal(attempts, 3, "A rejected notification must not trigger another error notification");
});

test("连续切换保持唤醒按顺序执行，写入失败恢复原状态，启动只恢复已开启的请求", async () => {
  const calls = [], notices = [];
  let keepAwake = false, fail = false;
  const ctx = createChainTestContext({
    console: {error() {}},
    chrome: { power: {requestKeepAwake: level => calls.push(level), releaseKeepAwake: () => calls.push("release")},
      storage: { local: { get: async () => ({keepAwake}), set: async data => {
        if (fail) throw Error("storage");
        keepAwake = data.keepAwake;
      } } } },
    showSystemNotification: async text => notices.push(text),
  });
  vm.runInContext(backgroundBetween("let configWriteQueue =", "const PAGE_MENU_SIZE") +
    backgroundBetween("async function reapplyKeepAwake(", "// --- Scheduled trigger"), ctx);
  const toggle = () => ctx.executeAction(null, {type: "toggle_keep_awake"});
  await ctx.reapplyKeepAwake();
  await Promise.all([toggle(), toggle()]);
  assert.equal(keepAwake, false);
  assert.deepEqual(calls, ["display", "release"]);
  assert.deepEqual(notices, ["Keep awake on", "Keep awake off"]);
  fail = true;
  assert.equal((await toggle()).error.message, "storage");
  assert.deepEqual(calls.slice(2), ["display", "release"]);
  assert.equal(notices.length, 2);
  keepAwake = true;
  await ctx.reapplyKeepAwake();
  assert.equal(calls.at(-1), "display");
});

test("原生弹窗与侧栏调用来源窗口，拒绝或不支持时不伪报成功", async () => {
  const seen = [];
  const ctx = createChainTestContext({console: {error() {}}, chrome: {
    action: {openPopup: async options => { seen.push(["popup", options.windowId]); }},
    sidePanel: {open: async options => { seen.push(["panel", options.windowId]); }},
  }});
  const tab = {id: 7, windowId: 3};
  assert.equal((await ctx.executeAction(tab, {type:"open_action_popup"})).error, undefined);
  assert.equal((await ctx.executeAction(tab, {type:"open_side_panel"})).error, undefined);
  assert.deepEqual(seen, [["popup",3],["panel",3]]);
  ctx.chrome.action.openPopup = async () => {throw Error("Popup unavailable");};
  ctx.chrome.sidePanel.open = async () => {throw Error("User gesture required");};
  assert.match(String((await ctx.executeAction(tab,{type:"open_action_popup"})).error), /Popup unavailable/);
  assert.match(String((await ctx.executeAction(tab,{type:"open_side_panel"})).error), /User gesture required/);
  delete ctx.chrome.action.openPopup;
  assert.ok((await ctx.executeAction(tab,{type:"open_action_popup"})).error);
});

test("休眠活动标签切换到已有标签，不创建临时页，失败回滚且后台不抢焦点", async () => {
  const calls=[], tab={id:1,index:0,windowId:4,active:true};
  let activeId=1, alternate=true, canDiscard=true;
  const ctx=createChainTestContext({console:{error(){}}, chrome:{tabs:{
    query: async options => {
      if(options.active) return [{id:activeId}];
      return alternate ? [tab,{id:2,index:1,windowId:4,active:false}] : [tab];
    },
    update: async (id, options) => {calls.push(["activate",id]); activeId=id; return {id,...options};},
    discard: async id => {calls.push(["discard",id]); return {id,discarded:canDiscard};},
  }}});
  const target=[];
  let result=await ctx.executeAction(tab,{type:"discard_current_tab"},{setCurrentTabId:id=>target.push(id)});
  assert.equal(result.error,undefined);
  assert.deepEqual(calls,[["activate",2],["discard",1]]);
  assert.deepEqual(target,[2]);
  calls.length=0;
  canDiscard=false;
  result=await ctx.executeAction(tab,{type:"discard_current_tab"});
  assert.ok(result.error);
  assert.deepEqual(calls,[["activate",2],["discard",1],["activate",1]]);
  calls.length=0;
  alternate=false;
  assert.ok((await ctx.executeAction(tab,{type:"discard_current_tab"})).error);
  alternate=true;
  assert.ok((await ctx.executeAction(tab,{type:"discard_current_tab"},{background:true})).error);
  assert.deepEqual(calls,[]);
  canDiscard=true;
  assert.equal((await ctx.executeAction({...tab,active:false},{type:"discard_current_tab"})).error,undefined);
  assert.deepEqual(calls,[["discard",1]]);
});

test("批量原生刷新、休眠与切换音频失败时保留实际错误", async () => {
  const calls=[];
  const ctx=createChainTestContext({console:{error(){}},chrome:{tabs:{
    query:async options=>options.audible?[]:[{id:1,pinned:false},{id:2,pinned:false},{id:3,pinned:true}],
    reload:async id=>{calls.push(["refresh",id]); if(id===2)throw Error("Reload failed");},
    discard:async id=>{calls.push(["discard",id]);return {id,discarded:id!==2};},
  }}});
  const tab={id:7,windowId:4};
  assert.match(String((await ctx.executeAction(tab,{type:"reload_all_tabs"})).error),/Reload failed/);
  assert.ok((await ctx.executeAction(tab,{type:"discard_other_tabs"})).error);
  assert.ok((await ctx.executeAction(tab,{type:"goto_audible_tab"})).error);
  assert.deepEqual(calls,[["refresh",1],["refresh",2],["refresh",3],["discard",1],["discard",2]]);
});

test("打开网址区分完整输出和查询参数，拒绝无效协议并在来源窗口打开", async () => {
  const opened = [];
  const ctx = createChainTestContext({chrome: { tabs: {
    create: async opts => { opened.push([opts.windowId, opts.url]); return {id: 8}; },
    update: async (id, opts) => opened.push([id, opts.url]),
  } }});
  const tab = {id: 7, windowId: 3};
  const open = (url, lastOutput, openIn) => ctx.executeAction(tab, {type: "open_url", url, openIn}, {lastOutput});
  await open("{output}", "https://example.org/a?x=1&y=2");
  await open("example.org:8080/?q={output}", "a & b", "current");
  await open("file:///tmp/test.html");
  for (const bad of ["", "javascript:alert(1)", "chrome://settings", "data:text/plain,hi", "https://", "{output}"]) {
    assert.equal((await open(bad, "")).stop, true);
  }
  assert.deepEqual(opened, [[3, "https://example.org/a?x=1&y=2"], [7, "https://example.org:8080/?q=a%20%26%20b"], [3, "file:///tmp/test.html"]]);
});

test("原生搜索跟随结果标签，后台搜索不抢焦点，空选区或导航失败时停止", async () => {
  const calls = [];
  const ctx = createChainTestContext({
    console: {error() {}},
    getSelectionText: async () => "",
    chrome: {
      tabs: {
        create: async ({windowId, active}) => { calls.push([windowId, active]); return {id: 9}; },
        goBack: async () => { throw Error("No history"); },
      },
      search: {query: async ({text, tabId, disposition}) => calls.push([text, tabId, disposition])},
    },
  });
  const action = {type: "search_selection", preferOutput: true};
  const tab = {id: 2, windowId: 4};
  const run = opts => ctx.executeAction(tab, action, {lastOutput: "term", setCurrentTabId: id => calls.push(id), ...opts});
  await run({});
  await run({hasFollowingSteps: true});
  await run({background: true});
  assert.equal((await run({lastOutput: "  "})).stop, true);
  assert.equal((await ctx.executeAction(tab, {type: "go_back"})).stop, true);
  assert.deepEqual(calls, [
    ["term", undefined, "NEW_TAB"],
    [4, true], ["term", 9, undefined], 9,
    [4, false], ["term", 9, undefined],
  ]);
});

test("open_multiple_urls 提取去重链接并尊重 maxTabs 上限", async () => {
  const created = [];
  const ctx = createChainTestContext({
    chrome: {
      tabs: {
        create: async (opts) => {
          created.push(opts);
          return { id: 100 + created.length, ...opts };
        },
      },
    },
  });
  const tab = { id: 1, windowId: 9, url: "https://example.org" };
  const text = "Check https://a.example/1, https://b.example/2. Also https://a.example/1 and https://c.example/3!";
  const res = await ctx.executeAction(tab, { type: "open_multiple_urls", text, maxTabs: 2 });
  assert.equal(res.error, undefined);
  assert.deepEqual(created.map((t) => [t.url, t.active, t.windowId]), [
    ["https://a.example/1", false, 9],
    ["https://b.example/2", false, 9],
  ]);
  assert.equal(res.output, "https://a.example/1\nhttps://b.example/2");

  const empty = await ctx.executeAction(tab, { type: "open_multiple_urls", text: "no links here" });
  assert.ok(empty.error);
});

test("copy_text_fragment 生成带 #:~:text= 的定位链接并支持净化追踪参数与长选区缩写", async () => {
  const writes = [];
  let selected = "Hello world - test";
  const ctx = createChainTestContext({
    copyInExtension: async (text) => writes.push(text),
    sendToContent: async () => ({ success: true }),
    getSelectionText: async () => selected,
  });
  const tab = { id: 1, url: "https://example.org/doc?a=1&utm_source=x#old" };

  const shortRes = await ctx.executeAction(tab, { type: "copy_text_fragment", stripTracking: true });
  assert.equal(shortRes.output, "https://example.org/doc?a=1#:~:text=Hello%20world%20%2D%20test");
  assert.deepEqual(writes, [shortRes.output]);

  selected = "One two three four five six seven eight nine ten eleven twelve thirteen fourteen fifteen sixteen";
  const longRes = await ctx.executeAction(tab, { type: "copy_text_fragment", stripTracking: true, noCopy: true });
  assert.equal(longRes.output, "https://example.org/doc?a=1#:~:text=One%20two%20three%20four,thirteen%20fourteen%20fifteen%20sixteen");
  assert.equal(writes.length, 1);
});

test("resize_window 按像素尺寸调整窗口并限制上下边界", async () => {
  const updates = [];
  const ctx = createChainTestContext({
    chrome: {
      windows: {
        update: async (id, patch) => {
          updates.push({ id, ...patch });
          return { id, ...patch };
        },
      },
    },
  });
  const tab = { id: 1, windowId: 5, url: "https://example.org" };
  const mobile = await ctx.executeAction(tab, { type: "resize_window", width: 375, height: 812 });
  assert.equal(mobile.output, "375x812");
  const clamped = await ctx.executeAction(tab, { type: "resize_window", width: 100, height: 9999 });
  assert.equal(clamped.output, "320x2160");
  assert.deepEqual(updates, [
    { id: 5, state: "normal", width: 375, height: 812 },
    { id: 5, state: "normal", width: 320, height: 2160 },
  ]);
});

test("count_words 与 extract_page_seo 在内容脚本离线统计中英文字数和 SEO 元数据", () => {
  const makeEl = (attrs = {}, text = "") => ({
    innerText: text,
    textContent: text,
    getAttribute: (k) => attrs[k] ?? null,
  });
  const contentCtx = vm.createContext({
    window: {
      location: { href: "https://example.org/post", host: "example.org" },
      getSelection: () => ({ toString: () => "Hello world 你好世界" }),
    },
    document: {
      title: "Demo SEO Page",
      images: [null, "", "Hero"].map(alt => ({hasAttribute: () => alt !== null, alt})),
      links: [new URL("https://example.org/about"), new URL("https://other.org/x"), new URL("mailto:user@example.org")],
      baseURI: "https://example.org/post",
      documentElement: makeEl({ lang: "en" }),
      body: makeEl({}, "Fallback body text"),
      querySelector: (sel) => {
        if (sel === 'meta[name="description" i]') return makeEl({ content: "A clean description." });
        if (sel === 'link[rel~="canonical" i][href]') return {href: "https://example.org/post"};
        if (sel === 'meta[name="robots" i]') return makeEl({ content: "index, follow" });
        if (sel === 'meta[property="og:title"]') return makeEl({ content: "OG Title" });
        return null;
      },
      querySelectorAll: (sel) => {
        if (sel === "h1") return [makeEl({}, "Main Heading")];
        if (sel === "h2") return [makeEl({}, "Sub 1"), makeEl({}, "Sub 2")];
        if (sel === "h3") return [];
        return [];
      },
    },
    loadLocaleMessages: async () => {},
    t: (_k, f, args) => (Array.isArray(args) ? f.replace(/\$(\d)/g, (_, i) => args[Number(i) - 1] ?? "") : f),
    chrome: {
      runtime: { onMessage: { addListener: () => {} } },
      i18n: { getMessage: () => "" },
      storage: { local: { get: async () => ({}) }, onChanged: { addListener: () => {} } },
    },
    URL,
    console,
  });
  vm.runInContext(read("extension/content.js"), contentCtx);

  const stats = contentCtx.computeWordStats();
  assert.equal(stats.words, 6); // 2 Latin + 4 CJK
  assert.equal(stats.minutes, 1);

  const seo = contentCtx.collectPageSeoReport();
  assert.ok(seo.includes("Demo SEO Page"), seo);
  assert.ok(seo.includes("H1=1, H2=2, H3=0"), seo);
  assert.ok(seo.includes("3 total, 1 missing alt, 1 empty alt"), seo);
  assert.ok(seo.includes("1 internal, 1 external"), seo);
  assert.ok(seo.includes("title=yes, description=no, image=no"), seo);
});

test("capture_video_frame 下载原画 PNG 并处理无视频错误", async () => {
  const downloads = [];
  let reply = { success: true, output: "data:image/png;base64,iVBORw0KGgo=" };
  const ctx = createChainTestContext({
    sendToContent: async () => reply,
    chrome: {
      downloads: {
        download: async (opts) => {
          downloads.push(opts);
          return 1;
        },
      },
    },
  });
  const tab = { id: 1, url: "https://example.org/video" };
  const ok = await ctx.executeAction(tab, { type: "capture_video_frame" });
  assert.equal(ok.error, undefined);
  assert.match(ok.output, /^hotkey-chain\/video-frame-.*\.png$/);
  assert.equal(downloads.length, 1);

  reply = { success: true, output: "" };
  const bad = await ctx.executeAction(tab, { type: "capture_video_frame" });
  assert.ok(bad.error);
});

test("{host} 模板变量解析当前网页域名且在无痕/非网页地址下安全降级", async () => {
  const opened = [];
  const ctx = createChainTestContext({
    chrome: {
      tabs: {
        create: async (opts) => {
          opened.push(opts.url);
          return { id: 50, ...opts };
        },
      },
    },
  });
  await ctx.executeAction(
    { id: 1, url: "https://docs.github.com/en/actions?ref=nav" },
    { type: "open_url", url: "https://who.is/whois/{host}", openIn: "new" },
  );
  await ctx.executeAction(
    { id: 2, url: "https://example.org/blog" },
    { type: "open_url", url: "https://www.google.com/search?q=site:{host}+{output}", openIn: "new" },
    { lastOutput: "hotkey chain" },
  );
  assert.deepEqual(opened, [
    "https://who.is/whois/docs.github.com",
    "https://www.google.com/search?q=site:example.org+hotkey%20chain",
  ]);
});

test("merge_all_windows 只合并同无痕状态的普通窗口并保留固定标签", async () => {
  const moves = [];
  const pinUpdates = [];
  const ctx = createChainTestContext({
    sendToContent: async () => ({ success: true }),
    chrome: {
      windows: {
        getAll: async () => [
          { id: 1, incognito: false, tabs: [{ id: 10, pinned: false }] },
          { id: 2, incognito: false, tabs: [{ id: 20, pinned: true }, { id: 21, pinned: false }] },
          { id: 3, incognito: true, tabs: [{ id: 30, pinned: false }] },
        ],
      },
      tabs: {
        move: async (tabId, opts) => {
          moves.push({ tabId, ...opts });
          return { id: tabId };
        },
        update: async (tabId, patch) => {
          pinUpdates.push({ tabId, ...patch });
          return { id: tabId };
        },
      },
    },
  });
  const res = await ctx.executeAction({ id: 10, windowId: 1, incognito: false, url: "https://example.org" }, { type: "merge_all_windows" });
  assert.equal(res.output, "2");
  assert.deepEqual(moves, [
    { tabId: 20, windowId: 1, index: -1 },
    { tabId: 21, windowId: 1, index: -1 },
  ]);
  assert.deepEqual(pinUpdates, [{ tabId: 20, pinned: true }]);
});

test("detect_tech_stack 与 pick_image_url 支持主世界探测、noCopy 与取消中止", async () => {
  const writes = [];
  let imgReply = { success: true, output: "https://cdn.example.org/pic.png" };
  const ctx = createChainTestContext({
    copyInExtension: async (text) => writes.push(text),
    sendToContent: async () => imgReply,
    chrome: {
      scripting: {
        executeScript: async () => [{ result: ["React", "Next.js", "Tailwind CSS"] }],
      },
    },
  });
  const tab = { id: 1, url: "https://example.org" };

  const tech = await ctx.executeAction(tab, { type: "detect_tech_stack" });
  assert.equal(tech.output, "React, Next.js, Tailwind CSS");
  assert.deepEqual(writes, ["React, Next.js, Tailwind CSS"]);

  const imgQuiet = await ctx.executeAction(tab, { type: "pick_image_url", noCopy: true });
  assert.equal(imgQuiet.output, "https://cdn.example.org/pic.png");
  assert.equal(writes.length, 1);

  imgReply = { success: true, output: "", cancelled: true };
  const imgCancel = await ctx.executeAction(tab, { type: "pick_image_url" });
  assert.equal(imgCancel.stop, true);
});

test("content.js 邮箱提取、密码明文切换、视频变换与 RSVP 分词逻辑正确", () => {
  const video = {
    tagName: "VIDEO",
    paused: false,
    dataset: {},
    style: {},
    getBoundingClientRect: () => ({ width: 640, height: 360 }),
  };
  const pwInput = { type: "password", dataset: {} };
  const contentCtx = vm.createContext({
    window: {},
    document: {
      body: { innerText: "Contact Admin@Example.ORG or sales@example.org for info." },
      links: [new URL("mailto:support%40example.org?subject=hi"), new URL("mailto:invalid%ZZ"), new URL("mailto:sales@example.org")],
      querySelectorAll: (sel) => {
        if (sel === 'input[data-hc-pw-revealed="1"]') return pwInput.dataset.hcPwRevealed === "1" ? [pwInput] : [];
        if (sel === 'input[type="password"]') return pwInput.type === "password" ? [pwInput] : [];
        if (sel === "video") return [video];
        return [];
      },
    },
    loadLocaleMessages: async () => {},
    t: (_k, f) => f,
    chrome: {
      runtime: { onMessage: { addListener: () => {} } },
      i18n: { getMessage: () => "" },
      storage: { local: { get: async () => ({}) }, onChanged: { addListener: () => {} } },
    },
    URL,
    console,
  });
  vm.runInContext(read("extension/content.js"), contentCtx);

  assert.equal(contentCtx.collectPageEmails(), "support@example.org\nsales@example.org\nadmin@example.org");

  const shown = contentCtx.togglePasswordFields();
  assert.equal(shown.shown, true);
  assert.equal(pwInput.type, "text");
  const hidden = contentCtx.togglePasswordFields();
  assert.equal(hidden.shown, false);
  assert.equal(pwInput.type, "password");

  assert.equal(contentCtx.transformActiveVideo("mirror").output, "scaleX(-1)");
  assert.equal(contentCtx.transformActiveVideo("rotate90").output, "scaleX(-1) rotate(90deg)");
  assert.equal(contentCtx.transformActiveVideo("reset").output, "normal");

  assert.deepEqual(Array.from(contentCtx.tokenizeRsvpText("Fast reading 测试中文长句分词")), ["Fast", "reading", "测试中", "文长句", "分词"]);
});

test("链图标净化、悬浮栏配置规范化与按网址/黑名单筛选正确", () => {
  const ctx = vm.createContext({ URL, Intl });
  vm.runInContext(read("extension/shortcuts.js"), ctx);

  assert.equal(ctx.sanitizeChainIcon("  ⚡  "), "⚡");
  assert.equal(ctx.sanitizeChainIcon("👨‍💻🚀🔥"), "👨‍💻🚀");
  assert.equal(ctx.sanitizeChainIcon(" \u0007 "), "");

  const norm = ctx.normalizeDockSettings({
    enabled: true,
    edge: "invalid",
    mode: "expanded",
    size: "lg",
    showLabels: true,
    offset: 120,
    hiddenHosts: ["https://Example.COM/foo", "example.com", "bad host!!", "docs.github.com"],
  });
  assert.equal(norm.enabled, true);
  assert.equal(norm.edge, "right");
  assert.equal(norm.mode, "expanded");
  assert.equal(norm.size, "lg");
  assert.equal(norm.showLabels, true);
  assert.equal(norm.offset, 90);
  assert.deepEqual(Array.from(norm.hiddenHosts), ["example.com", "docs.github.com"]);
  assert.equal(ctx.normalizeDockSettings({ size: "huge" }).size, "md");
  assert.equal(ctx.normalizeDockSettings({}).showLabels, false);

  const config = {
    dock: { enabled: true, edge: "left", mode: "collapsed", offset: 30, hiddenHosts: ["blocked.example"] },
    chainOrder: ["b", "a", "c"],
    chains: {
      a: { name: "Global", icon: "🚀", pinToDock: true, actions: [{ type: "scroll_to_top" }] },
      b: { name: "GitHub Only", pinToDock: true, dockMatchOnly: true, autoRunPatterns: "*github.com*", actions: [{ type: "copy_url" }] },
      c: { name: "Not Docked", actions: [{ type: "zoom_in" }] },
    },
  };

  const gh = ctx.dockChainsForUrl(config, "https://github.com/rockbenben/hotkey-chain", (_k, f) => f);
  assert.deepEqual(Array.from(gh.chains, (c) => c.key), ["b", "a"]);
  assert.equal(gh.chains[1].icon, "🚀");

  const other = ctx.dockChainsForUrl(config, "https://news.ycombinator.com/", (_k, f) => f);
  assert.deepEqual(Array.from(other.chains, (c) => c.key), ["a"]);

  const blocked = ctx.dockChainsForUrl(config, "https://blocked.example/page", (_k, f) => f);
  assert.equal(blocked.hidden, true);
  assert.deepEqual(Array.from(blocked.chains), []);
});

test("复制动作链保留自定义图标但清除悬浮栏置顶与网址限制", () => {
  const ctx = vm.createContext({ crypto, structuredClone });
  vm.runInContext(read("extension/shortcuts.js") + "\n" + read("extension/transfer-data.js") + "\n" + read("extension/batch-data.js"), ctx);
  const config = {
    chainOrder: ["c1"],
    chains: {
      c1: { name: "Read", icon: "📖", pinToMenu: true, pinToDock: true, dockMatchOnly: true, actions: [{ type: "scroll_to_top" }] },
    },
  };
  const [copyKey] = ctx.duplicateSelectedChains(config, ["c1"], "Copy");
  assert.equal(config.chains[copyKey].icon, "📖");
  assert.equal(config.chains[copyKey].pinToMenu, undefined);
  assert.equal(config.chains[copyKey].pinToDock, undefined);
  assert.equal(config.chains[copyKey].dockMatchOnly, undefined);
});

test("快捷图标墙、网页悬浮栏与安全书签栏启动页接线完整", () => {
  const manifest = JSON.parse(read("extension/manifest.json"));
  // run.html 绝不放进 web_accessible_resources，防止外部网页恶意触发动作链
  const war = JSON.stringify(manifest.web_accessible_resources || []);
  assert.ok(!war.includes("run.html"), "run.html 不应暴露在 web_accessible_resources 中");

  const sidepanelHtml = read("extension/sidepanel.html");
  assert.ok(sidepanelHtml.includes('id="quickPinDock"'), "sidepanel.html 缺少 quickPinDock");
  assert.ok(sidepanelHtml.includes('id="quickPinGrid"'), "sidepanel.html 缺少 quickPinGrid");

  const optionsHtml = read("extension/options.html");
  assert.ok(optionsHtml.includes('id="dockEnabledCheck"'), "options.html 缺少悬浮栏开关");
  assert.ok(optionsHtml.includes('id="chainIconBtn"'), "options.html 缺少链图标选择器");
  assert.ok(optionsHtml.includes('id="chainPinDockCheck"'), "options.html 缺少固定到悬浮栏勾选项");
  assert.ok(optionsHtml.includes('id="addBookmarkBarBtn"'), "options.html 缺少添加到书签栏按钮");

  const dockSrc = read("extension/dock.js");
  assert.ok(dockSrc.includes("attachShadow("), "dock.js 必须使用 Shadow DOM 隔离样式");
  assert.ok(!dockSrc.includes("window.open("), "dock.js 不应直接 window.open 内部扩展页");
  assert.ok(dockSrc.includes('action: "openOptionsPage"'), "dock.js 应通过后台消息打开设置页");

  const bgSrc = read("extension/background.js");
  assert.ok(bgSrc.includes("registerContentScripts"), "background.js 应按需动态注册悬浮栏脚本");
  assert.ok(bgSrc.includes('action === "addBookmarkButton"'), "background.js 缺少 addBookmarkButton 处理");
  assert.ok(bgSrc.includes('action === "executeFromLauncher"'), "background.js 缺少 executeFromLauncher 处理");
  assert.ok(bgSrc.includes('sender.url?.startsWith(chrome.runtime.getURL("run.html"))'), "executeFromLauncher 必须校验 run.html 来源");

  const runHtml = read("extension/run.html");
  assert.ok(!/<script\b(?![^>]*\bsrc=)/i.test(runHtml), "run.html 不允许内联 script（MV3 CSP）");
  assert.ok(runHtml.includes("direction.js"), "run.html 应加载 direction.js 支持 RTL");
  assert.ok(read("extension/run.js").includes("executeFromLauncher"), "run.js 缺少 executeFromLauncher 调用");
});

test("已有独立内容脚本监听消息返回 undefined 时，sendToContent 仍会按需注入 content.js", async () => {
  let injected = false;
  const calls = [];
  const ctx = vm.createContext({
    STOP: Symbol("STOP"),
    checkAborted: () => {},
    awaitWithSignal: (p) => p,
    console,
    chrome: {
      tabs: {
        sendMessage: async (tabId, message) => {
          calls.push({ tabId, action: message.action, injected });
          return injected ? { success: true } : undefined;
        },
      },
      scripting: {
        executeScript: async ({ files }) => {
          if (files.includes("content.js")) injected = true;
          return [];
        },
      },
    },
  });
  vm.runInContext(backgroundBetween("async function sendToContent(", "async function askUserToConfirm("), ctx);
  const res = await ctx.sendToContent(42, { action: "scroll_to_top" });
  assert.deepEqual(res, { success: true });
  assert.equal(injected, true);
  assert.equal(calls.length, 2);
});

test("主功能页入口去设置化，首次安装自动打开主页，地址栏空回车与新建链直达接线完整", async () => {
  // 1. UI 入口去设置化检查
  const sidepanelHtml = read("extension/sidepanel.html");
  assert.ok(sidepanelHtml.includes('id="brandHomeBtn"'), "sidepanel.html 缺少品牌回主页按钮");
  assert.ok(sidepanelHtml.includes('id="newChainBtn"'), "sidepanel.html 缺少新建动作链按钮");
  assert.ok(sidepanelHtml.includes('data-i18n="sidepanel_newChain"'), "sidepanel.html 缺少新建按钮短文案");
  assert.ok(sidepanelHtml.includes('data-i18n="sidepanel_manage"'), "sidepanel.html 缺少管理按钮短文案");
  assert.ok(sidepanelHtml.includes('data-i18n-title="openManager"'), "sidepanel.html 应使用管理主页提示文案");
  assert.ok(!sidepanelHtml.includes("sidepanel_openSettings"), "sidepanel.html 不应把主功能页标成设置");

  const runHtml = read("extension/run.html");
  assert.ok(runHtml.includes('data-i18n="openManager"'), "run.html 入口应标为管理动作链");
  assert.ok(!runHtml.includes("sidepanel_openSettings"), "run.html 不应把主功能页标成设置");

  const optionsHtml = read("extension/options.html");
  assert.ok(optionsHtml.includes('value="options"'), "options.html 应保留图标点击打开主页选项");
  assert.ok(optionsHtml.includes('id="preferencesDropdownBtn"'), "options.html 应保留偏好设置按钮");
  const optionsJs = read("extension/options.js");
  assert.ok(optionsJs.includes('urlParams.has("new")'), "options.js 应支持 ?new=1 直达新建动作链");
  assert.ok(optionsJs.includes('request.action === "startNewChain"'), "options.js 应响应 startNewChain 消息");

  // 2. 首次安装自动打开主功能页，升级与浏览器启动不打扰且不报错
  let onInstalled, onStartup;
  const opened = [];
  const installCtx = vm.createContext({
    chrome: {
      runtime: {
        onInstalled: { addListener: fn => { onInstalled = fn; } },
        onStartup: { addListener: fn => { onStartup = fn; } },
        openOptionsPage: async () => opened.push("options"),
      },
      storage: {
        local: { get: async () => ({ hotkeyChainConfig: { chains: {} } }), set: async () => {} },
        sync: { get: async () => ({}), remove: async () => {} },
        onChanged: { addListener: () => {} },
      },
    },
    createDefaultConfig: () => ({ chains: {} }),
    loadLocaleMessages: async () => {},
    syncActionPopup: async () => {},
    buildContextMenus: async () => {},
    withConfigWrite: async fn => fn(),
    syncScheduleAlarms: async () => {},
    syncFloatingDockScript: async () => {},
    reapplyKeepAwake: async () => {},
  });
  vm.runInContext(backgroundBetween("// Initialize extension", "const DOCK_SCRIPT_ID ="), installCtx);
  await onInstalled({ reason: "install" });
  await onInstalled({ reason: "update" });
  await onStartup();
  assert.deepEqual(opened, ["options"]);

  // 3. syncActionPopup 按行为动态同步悬停标题
  const titles = [];
  const popups = [];
  const syncCtx = vm.createContext({
    console,
    t: (key, fallback) => fallback || key,
    chrome: {
      action: {
        setPopup: async data => popups.push(data.popup),
        setTitle: async data => titles.push(data.title),
      },
      sidePanel: { setPanelBehavior: async () => {} },
      runtime: { getManifest: () => ({ action: { default_popup: "sidepanel.html?mode=popup" } }) },
    },
    getConfig: async () => ({ actionClickBehavior: "popup" }),
  });
  vm.runInContext(read("extension/shortcuts.js"), syncCtx);
  vm.runInContext(backgroundBetween("function actionTitleForBehavior(", "// Chrome owns popup display"), syncCtx);
  for (const behavior of ["popup", "sidePanel", "defaultChain", "options"]) {
    await syncCtx.syncActionPopup({ actionClickBehavior: behavior });
  }
  assert.deepEqual(popups, ["sidepanel.html?mode=popup", "", "", ""]);
  assert.deepEqual(titles, [
    "Hotkey Chain - Run or manage chains",
    "Hotkey Chain - Open side panel",
    "Hotkey Chain - Run default chain",
    "Hotkey Chain - Open chain manager",
  ]);

  // 4. 地址栏 hc 直接回车打开主功能页
  let omniboxEnter;
  const omniOpened = [];
  const omniCtx = vm.createContext({
    console, CHAIN_TEMPLATES_METAS: [], t: (_, fallback) => fallback,
    chrome: {
      omnibox: {
        onInputChanged: { addListener: () => {} },
        onInputEntered: { addListener: fn => { omniboxEnter = fn; } },
      },
      runtime: { openOptionsPage: async () => omniOpened.push("options") },
    },
    getActiveTab: async () => ({ id: 1 }),
    getConfig: async () => ({ chains: {} }),
  });
  vm.runInContext(read("extension/shortcuts.js"), omniCtx);
  vm.runInContext(backgroundBetween("const chainDisplayName =", "async function buildContextMenus(") +
    backgroundBetween("// --- Omnibox trigger", "// Handle context menu clicks"), omniCtx);
  await omniboxEnter("   ");
  assert.deepEqual(omniOpened, ["options"]);

  // 5. openNewChain / openEditChain 复用已有主页标签页，未响应、加载中或休眠时回退 URL
  let onMessage;
  let existingTabs = [];
  let messageReply = { handled: true };
  const tabOps = [];
  const msgCtx = vm.createContext({
    chrome: {
      runtime: {
        id: "test",
        onMessage: { addListener: fn => { onMessage = fn; } },
        getURL: path => `chrome-extension://test/${path}`,
        sendMessage: async msg => { tabOps.push(["msg", msg]); return messageReply; },
      },
      tabs: {
        query: async () => existingTabs,
        create: async opts => tabOps.push(["create", opts]),
        update: async (id, opts) => tabOps.push(["update", id, opts]),
      },
      windows: {
        update: async (id, opts) => tabOps.push(["window", id, opts]),
      },
    },
  });
  vm.runInContext(background.slice(background.indexOf("chrome.runtime.onMessage.addListener(")), msgCtx);
  const sendAction = payload => new Promise(resolve => onMessage(payload, { id: "test" }, resolve));
  assert.equal((await sendAction({ action: "openNewChain" })).success, true);
  existingTabs = [{ id: 11, windowId: 2, discarded: false, status: "complete" }];
  assert.equal((await sendAction({ action: "openNewChain" })).success, true);
  assert.equal((await sendAction({ action: "openEditChain", chainKey: "chain_1" })).success, true);
  messageReply = null;
  assert.equal((await sendAction({ action: "openNewChain" })).success, true);
  existingTabs = [{ id: 12, windowId: 3, discarded: true, status: "unloaded" }];
  assert.equal((await sendAction({ action: "openNewChain" })).success, true);
  assert.equal((await sendAction({ action: "openEditChain", chainKey: "" })).success, false);
  assert.deepEqual(JSON.parse(JSON.stringify(tabOps)), [
    ["create", { url: "chrome-extension://test/options.html?new=1" }],
    ["update", 11, { active: true }],
    ["window", 2, { focused: true }],
    ["msg", { action: "startNewChain", tabId: 11 }],
    ["update", 11, { active: true }],
    ["window", 2, { focused: true }],
    ["msg", { action: "openChainEditor", tabId: 11, chainKey: "chain_1" }],
    ["update", 11, { active: true }],
    ["window", 2, { focused: true }],
    ["msg", { action: "startNewChain", tabId: 11 }],
    ["update", 11, { active: true, url: "chrome-extension://test/options.html?new=1" }],
    ["update", 12, { active: true, url: "chrome-extension://test/options.html?new=1" }],
    ["window", 3, { focused: true }],
  ]);
});

test("MV3 服务工作线程冷启动语言就绪、批量撤销会话持久化与标签页防循环", async () => {
  // 1. i18n.js ensureLocaleLoaded 去重并在并发 loadLocaleMessages 时确保译表落盘后再返回
  let storageReads = 0;
  let fetchReads = 0;
  const i18nCtx = vm.createContext({
    chrome: {
      i18n: { getMessage: () => "native" },
      runtime: { getURL: p => `chrome-extension://test/${p}` },
      storage: { local: { get: async () => { storageReads++; return { localeOverride: "zh_CN" }; } } },
    },
    fetch: async () => {
      fetchReads++;
      return { ok: true, json: async () => ({ extName: { message: "热键链" } }) };
    },
  });
  vm.runInContext(read("extension/i18n.js"), i18nCtx);
  await Promise.all([i18nCtx.ensureLocaleLoaded(), i18nCtx.ensureLocaleLoaded()]);
  assert.equal(storageReads, 1);
  assert.equal(fetchReads, 1);
  assert.equal(i18nCtx.t("extName", "Hotkey Chain"), "热键链");
  await i18nCtx.ensureLocaleLoaded();
  assert.equal(storageReads, 1);

  // 2. batchChains 撤销状态写入 chrome.storage.session，服务工作线程重启后仍可撤销
  const sessionStore = {};
  const localStore = {
    hotkeyChainConfig: {
      defaultChain: "a",
      chainOrder: ["a", "b"],
      chains: {
        a: { name: "Alpha", actions: [{ type: "copy_url" }] },
        b: { name: "Beta", actions: [{ type: "copy_title" }] },
      },
    },
  };
  const makeBatchSw = () => {
    let onMessage;
    const ctx = vm.createContext({
      crypto,
      structuredClone,
      Date,
      t: (_k, fallback) => fallback || "",
      getConfig: async () => structuredClone(localStore.hotkeyChainConfig),
      chrome: {
        runtime: {
          id: "test",
          getURL: p => `chrome-extension://test/${p}`,
          onMessage: { addListener: fn => { onMessage = fn; } },
        },
        storage: {
          local: {
            get: async () => structuredClone(localStore),
            set: async patch => Object.assign(localStore, structuredClone(patch)),
          },
          session: {
            get: async key => ({ [key]: structuredClone(sessionStore[key]) }),
            set: async patch => Object.assign(sessionStore, structuredClone(patch)),
          },
        },
      },
    });
    vm.runInContext(read("extension/shortcuts.js") + "\n" + read("extension/transfer-data.js") + "\n" + read("extension/batch-data.js"), ctx);
    vm.runInContext(backgroundBetween("const batchUndos = new Map();", "const PAGE_MENU_SIZE"), ctx);
    vm.runInContext(background.slice(background.indexOf("chrome.runtime.onMessage.addListener(")), ctx);
    return payload => new Promise(resolve => onMessage(payload, { id: "test", url: "chrome-extension://test/options.html" }, resolve));
  };

  const sw1 = makeBatchSw();
  const del = await sw1({ action: "batchChains", operation: "delete", keys: ["b"] });
  assert.equal(del.success, true);
  assert.ok(del.token);
  assert.equal(Object.hasOwn(localStore.hotkeyChainConfig.chains, "b"), false);

  // 模拟 SW 重启（新 VM 上下文，内存 batchUndos 为空，仅 sessionStorage 保留）
  const sw2 = makeBatchSw();
  const undone = await sw2({ action: "batchChains", operation: "undo", token: del.token });
  assert.equal(undone.success, true);
  assert.equal(Object.hasOwn(localStore.hotkeyChainConfig.chains, "b"), true);
  assert.deepEqual(Array.from(localStore.hotkeyChainConfig.chainOrder), ["a", "b"]);

  // 3. chainCreatedTabs 写入 chrome.storage.session，SW 重启后仍阻止自动运行死循环
  const tabSession = {};
  const makeAutoRunSw = (runs) => {
    let created, completed;
    const ctx = createChainTestContext({
      activeTabCreationOps: 1,
      getConfig: async () => ({ chains: { loop: { autoRunPatterns: "example.com" } } }),
      isDockScriptActive: () => false,
      chrome: {
        storage: {
          session: {
            get: async key => ({ [key]: structuredClone(tabSession[key]) }),
            set: async patch => Object.assign(tabSession, structuredClone(patch)),
          },
        },
        tabs: {
          onCreated: { addListener: fn => { created = fn; } },
          onRemoved: { addListener() {} },
        },
        webNavigation: {
          getFrame: async () => ({ tabId: 42, frameId: 0, documentId: "doc1", url: "https://example.com/" }),
          onCompleted: { addListener: fn => { completed = fn; } },
          onHistoryStateUpdated: { addListener() {} },
        },
      },
    });
    vm.runInContext(backgroundBetween("// --- Auto-run trigger", "// --- Omnibox trigger"), ctx);
    ctx.executeChain = async key => runs.push(key);
    return { created, completed, trackTabCreation: ctx.trackTabCreation };
  };
  const autoRuns = [];
  const auto1 = makeAutoRunSw(autoRuns);
  await auto1.trackTabCreation(async () => auto1.created({ id: 42 }));
  await new Promise(resolve => setTimeout(resolve, 0));
  const auto2 = makeAutoRunSw(autoRuns);
  await auto2.completed({ tabId: 42, frameId: 0, documentId: "doc1", documentLifecycle: "active", url: "https://example.com/" });
  assert.deepEqual(autoRuns, []);
  await auto2.completed({ tabId: 42, frameId: 0, documentId: "doc1", documentLifecycle: "active", url: "https://example.com/" });
  assert.deepEqual(autoRuns, ["loop"]);
});

test("MV3 命令转发目标标签、右键菜单错误重置签名、侧栏同步手势及内容脚本忽略 dockRefresh", async () => {
  // 1. chrome.commands.onCommand 转发 tab 给 execute_chain_1..9
  let onCommand;
  const cmdRuns = [];
  const cmdCtx = vm.createContext({
    chrome: { commands: { onCommand: { addListener: fn => { onCommand = fn; } } } },
    executeDefaultChain: async ctx => cmdRuns.push(["default", ctx.tabId]),
    executeChainByNumber: async (n, ctx) => cmdRuns.push(["slot", n, ctx?.tabId]),
  });
  vm.runInContext(backgroundBetween("// Handle command events (hotkeys)", "async function executeChainByNumber("), cmdCtx);
  await onCommand("execute_chain_3", { id: 88 });
  assert.deepEqual(cmdRuns, [["slot", 3, 88]]);

  // 2. chrome.contextMenus.create 回调消费 runtime.lastError 并在失败后重置签名以允许下次重建
  let failOnce = true;
  let createCalls = 0;
  const menuCtx = menuContext(
    { defaultChain: "a", chainOrder: ["a"], chains: { a: { name: "Alpha", pinToMenu: true, actions: [{ type: "copy_url" }] } } },
    {
      console: { warn() {} },
    },
  );
  // 单独验证带 lastError 的 create 回调会清空 menuSignature
  let lastError = null;
  let buildRuns = 0;
  const errCtx = vm.createContext({
    console: { warn() {} },
    ACTION_TYPES: {},
    t: (_k, f) => f || "",
    getConfig: async () => ({ defaultChain: "a", chainOrder: ["a"], chains: { a: { name: "Alpha", pinToMenu: true, actions: [{ type: "copy_url" }] } } }),
    chrome: {
      runtime: { get lastError() { return lastError; } },
      contextMenus: {
        removeAll: async () => { buildRuns++; },
        create: (_item, cb) => {
          createCalls++;
          lastError = failOnce ? { message: "duplicate id" } : null;
          failOnce = false;
          cb?.();
          lastError = null;
        },
      },
    },
  });
  vm.runInContext(read("extension/shortcuts.js") + "\n" + read("extension/transfer-data.js") + "\n" + read("extension/batch-data.js"), errCtx);
  vm.runInContext(backgroundBetween("let configWriteQueue =", "// Initialize extension"), errCtx);
  vm.runInContext(backgroundBetween("const DEFAULT_ACTION_SPEC =", "function actionNeedsTab("), errCtx);
  await errCtx.buildContextMenus();
  await errCtx.buildContextMenus();
  assert.equal(buildRuns, 2);
  assert.ok(createCalls >= 2);
  assert.ok(menuCtx);

  // 3. openCurrentSidePanel 传入 windowId 时跳过 windows.getCurrent 保持用户手势同步
  let getCurrentCalled = 0;
  const openedPanels = [];
  const bpCtx = vm.createContext({
    chrome: {
      windows: { getCurrent: async () => { getCurrentCalled++; return { id: 9 }; } },
      sidePanel: { open: async opts => openedPanels.push(opts) },
    },
  });
  vm.runInContext(read("extension/browser-pages.js"), bpCtx);
  await bpCtx.openCurrentSidePanel(7);
  assert.equal(getCurrentCalled, 0);
  assert.deepEqual(JSON.parse(JSON.stringify(openedPanels)), [{ windowId: 7 }]);
  await bpCtx.openCurrentSidePanel();
  assert.equal(getCurrentCalled, 1);
  assert.deepEqual(JSON.parse(JSON.stringify(openedPanels)), [{ windowId: 7 }, { windowId: 9 }]);

  // 4. content.js 忽略 dockRefresh 与非本扩展来源消息，不输出误报警告也不响应
  const warns = [];
  const replies = [];
  let contentListener;
  const contentCtx = vm.createContext({
    window: {},
    console: { warn: (...a) => warns.push(a.join(" ")), error() {} },
    loadLocaleMessages: async () => {},
    chrome: {
      runtime: {
        id: "ext-id",
        onMessage: { addListener: fn => { contentListener = fn; } },
      },
      storage: { onChanged: { addListener() {} } },
    },
  });
  vm.runInContext(read("extension/content.js"), contentCtx);
  contentListener({ action: "dockRefresh" }, { id: "ext-id" }, r => replies.push(r));
  contentListener({ action: "scroll_to_top" }, { id: "other-ext" }, r => replies.push(r));
  assert.deepEqual(warns, []);
  assert.deepEqual(replies, []);
});
