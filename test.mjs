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
test("所有动作链模板具有完备的元数据和合法动作", () => {
  const start = options.indexOf("const CHAIN_TEMPLATES = [");
  assert.notEqual(start, -1, "源码里找不到 CHAIN_TEMPLATES");
  const end = options.indexOf("\n];", start);
  const templatesBlock = options.slice(start, end + 3);

  const templateKeys = [...templatesBlock.matchAll(/key:\s*"([^"]+)"/g)].map((m) => m[1]);
  const categories = [...templatesBlock.matchAll(/category:\s*"([^"]+)"/g)].map((m) => m[1]);
  const nameKeys = [...templatesBlock.matchAll(/nameKey:\s*"([^"]+)"/g)].map((m) => m[1]);
  const descKeys = [...templatesBlock.matchAll(/descKey:\s*"([^"]+)"/g)].map((m) => m[1]);
  // 模板可以带一条「伴侣链」(companion) —— 流水线编排和条件分支都需要第二条链，
  // 它同样要声明 nameKey/descKey，所以元数据数量是「模板数 + 伴侣链数」。
  const companionCount = [...templatesBlock.matchAll(/^\s*companion:\s*\{/gm)].length;
  const metaCount = templateKeys.length + companionCount;

  assert.ok(templateKeys.length >= 25, `模板数量应至少包含25个，当前为 ${templateKeys.length}`);
  assert.equal(templateKeys.length, categories.length, "每个模板都必须声明 category");
  assert.equal(metaCount, nameKeys.length, `每个模板和伴侣链都必须声明 nameKey（${templateKeys.length} + ${companionCount}）`);
  assert.equal(metaCount, descKeys.length, `每个模板和伴侣链都必须声明 descKey（${templateKeys.length} + ${companionCount}）`);

  // "@companion" 是实例化时替换成真实链 key 的占位符。声明了伴侣链才解析得出来，
  // 否则模板生成的链会指向一个不存在的 key，运行时静默什么都不做。
  const segments = [...templatesBlock.matchAll(/\r?\n  \{\r?\n    (?:key|companion):/g)];
  for (let i = 0; i < segments.length; i++) {
    const seg = templatesBlock.slice(segments[i].index, segments[i + 1] ? segments[i + 1].index : templatesBlock.length);
    if (seg.includes('"@companion"')) {
      assert.ok(seg.includes("companion: {"), "模板引用了 @companion 但没有声明 companion 链");
    }
  }

  const validCategories = new Set(["ai", "tabs", "reading", "developer", "privacy", "workflow"]);
  for (const cat of categories) {
    assert.ok(validCategories.has(cat), `未知的模板分类: ${cat}`);
  }
  for (const nk of nameKeys) {
    assert.ok(EN_KEYS.has(nk), `模板 nameKey ${nk} 在 en/messages.json 中不存在`);
  }
  for (const dk of descKeys) {
    assert.ok(EN_KEYS.has(dk), `模板 descKey ${dk} 在 en/messages.json 中不存在`);
  }
  const catNameKeys = [...options.matchAll(/nameKey:\s*"(tmpl_cat_[^"]+)"/g)].map((m) => m[1]);
  for (const cnk of catNameKeys) {
    assert.ok(EN_KEYS.has(cnk), `分类 nameKey ${cnk} 在 en/messages.json 中不存在`);
  }
  assert.ok(templateKeys.includes("workflowAiResearch"), "缺少 workflowAiResearch 工作流模板");
  assert.ok(templateKeys.includes("workflowReadLater"), "缺少 workflowReadLater 工作流模板");
  assert.ok(templateKeys.includes("pureReader"), "缺少 pureReader 纯净阅读模板");
  assert.ok(templateKeys.includes("siteScriptShield"), "缺少 siteScriptShield 脚本防护模板");
  assert.ok(templateKeys.includes("workstationLaunch"), "缺少 workstationLaunch 工作台模板");

  // 验证模板使用的每一个 ACTION_TYPES 常量都真实存在
  const templateActionTypes = [...templatesBlock.matchAll(/type:\s*ACTION_TYPES\.(\w+)/g)].map((m) => m[1]);
  const actionConstants = new Set([...objectBlock(options, "ACTION_TYPES").matchAll(/^\s+(\w+):/gm)].map((m) => m[1]));
  for (const at of templateActionTypes) {
    assert.ok(actionConstants.has(at), `模板中使用了未在 ACTION_TYPES 中定义的动作常量: ACTION_TYPES.${at}`);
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
  assert.ok(optionsHtml.includes('id="actionPickerModal"'), "缺少 actionPickerModal");
  assert.ok(optionsHtml.includes('id="actionPickerSearchInput"'), "缺少 actionPickerSearchInput");
  assert.ok(optionsHtml.includes('id="actionPickerCategoryFilters"'), "缺少 actionPickerCategoryFilters");
  assert.ok(optionsHtml.includes('id="actionPickerListContainer"'), "缺少 actionPickerListContainer");
});

test("options.js 包含动作挑选器与快捷键感知相关逻辑", () => {
  assert.ok(options.includes("function openActionPicker("), "缺少 openActionPicker 函数");
  assert.ok(options.includes("function addActionToChain("), "缺少 addActionToChain 函数");
  // 快捷键徽章必须读 Chrome 实际登记的值，不能按槽位猜
  // （原来写死 shortcut_badge_slot1/2/3，用户改过或没分配时显示的是假值）
  assert.ok(options.includes("refreshCommandShortcuts"), "缺少真实快捷键读取");
  assert.ok(options.includes("shortcut_badge_withKey"), "缺少快捷键徽章标识引用");
  assert.ok(options.includes("empty_cta_templates"), "空状态缺少从模板库挑选引导");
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
  for (const file of ["extension/background.js", "extension/options.js", "extension/content.js", "extension/sidepanel.js"]) {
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
  for (const prefix of ["browserPage_", "cmd_execute_chain_"]) {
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
  const dynamicPrefixes = ["browserPage_", "cmd_execute_chain_"];
  const src = ["background.js", "options.js", "content.js", "sidepanel.js"]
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
  for (const file of ["extension/background.js", "extension/content.js", "extension/options.js", "extension/sidepanel.js"]) {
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

test("右键菜单只列用户勾选的链，并按右键上下文分组", () => {
  const bg = read("extension/background.js");
  const menu = bg.slice(bg.indexOf("async function buildContextMenus"), bg.indexOf("function getOrderedChainKeys"));

  // B：进菜单的必须是显式勾选的链。原先是无条件取 chainOrder 前 N 条，
  // 而 chainOrder 把新链插在最前 —— 加到第 11 条时，最老的链会静默消失。
  assert.ok(
    /\.pinToMenu/.test(menu),
    "菜单必须只收录 pinToMenu 为真的链",
  );
  assert.ok(
    !/getOrderedChainKeys\(config\)\s*\n?\s*\.slice\(0, MAX_MENU_CHAINS\)/.test(menu),
    "菜单不得再无条件取 chainOrder 前 N 条（那会挤掉老链）",
  );

  // C：分组。选区类动作不该出现在图片右键里。
  for (const group of ["selection", "media", "link", "page"]) {
    assert.ok(menu.includes(`"${group}"`) || menu.includes(`hotkey-chain-parent-${group}`), `缺少 ${group} 分组`);
  }
  assert.ok(menu.includes("chainContextKey"), "缺少按动作推断上下文的 chainContextKey");

  // 卡片上要有勾选入口
  assert.ok(read("extension/options.js").includes("pin-menu-btn"), "设置页缺少 pin-menu-btn");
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

test("page-execute 菜单 id 带分组前缀，点击时必须剥掉分组再取 chainKey", () => {
  // id 形如 page-execute-<group>-<chainKey>。实测踩过的坑：
  //   1) 按 indexOf("-") 切会停在 group 名内部的连字符上，剥出来的不是 chainKey；
  //      chainKey 自己也可能带 "-"（例如 chain_1-2），所以按分隔符位置切根本不成立。
  //   2) 分组 id 必须与 chainContextKey 的返回值一致 —— 写成 "sel" 而返回值是
  //      "selection" 时，选区型链会静默地不出现在任何菜单里。
  const bg = read("extension/background.js");
  assert.ok(
    /page-execute-\$\{group\.id\}-\$\{chainKey\}/.test(bg),
    "菜单 id 必须带上分组前缀",
  );

  // 分组清单必须在模块级，供构建与解析共用，且 id 与 chainContextKey 返回值一致
  const groupsSrc = bg.slice(bg.indexOf("const MENU_CONTEXT_GROUPS"), bg.indexOf("async function buildContextMenus"));
  const groupIds = [...groupsSrc.matchAll(/id:\s*"(\w+)"/g)].map((m) => m[1]);
  for (const want of ["selection", "media", "link", "page"]) {
    assert.ok(groupIds.includes(want), `MENU_CONTEXT_GROUPS 缺少 ${want} 分组`);
  }

  // 解析必须遍历已知分组前缀，不能按连字符位置猜
  const handler = bg.slice(bg.indexOf('menuItemId.startsWith("page-execute-")'));
  assert.ok(handler.includes("MENU_CONTEXT_GROUPS"), "点击处理必须复用 MENU_CONTEXT_GROUPS");
  assert.ok(
    /rest\.slice\(prefix\.length\)/.test(handler),
    "必须按分组前缀长度切分 chainKey",
  );
  assert.ok(
    !/rest\.indexOf\("-"\)/.test(handler),
    "不得按连字符位置切分：group 名与 chainKey 都可能含连字符",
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

test("静音其它标签：没有正在发声的标签时不得全静音", () => {
  // 实测发现的缺陷：原先只要 audible 集合为空，keepIds 就是空集，
  // 于是「静音其它」退化成了 mute_all_tabs —— 把用户正在用的标签也静掉。
  // 前提不成立（没有「那个」）时应当什么都不做。
  const bg = read("extension/background.js");
  const start = bg.indexOf("case ACTION_TYPES.MUTE_OTHER_TABS: {");
  assert.notEqual(start, -1, "缺少 MUTE_OTHER_TABS 分支");
  const seg = bg.slice(start, start + 900);

  const audibleAt = seg.indexOf("audible: true");
  assert.notEqual(audibleAt, -1, "MUTE_OTHER_TABS 必须先查询 audible 标签");
  const guardAt = seg.indexOf("audibleTabs.length === 0");
  assert.notEqual(guardAt, -1, "缺少「没有 audible 标签则不作为」的守卫");
  // 守卫必须在构造 keepIds 之前，否则空集合会先被当成「全部都要静音」
  const keepAt = seg.indexOf("keepIds");
  assert.ok(guardAt < keepAt, "守卫必须早于 keepIds 构造");
  // 先查 audible 再改静音状态：反过来做就查不到了
  const firstUpdate = seg.indexOf("chrome.tabs.update");
  assert.ok(audibleAt < firstUpdate, "必须先取 audible 再改静音状态");
});

test("倒计时走 when 计时，不受周期 alarm 的 1 分钟下限影响", () => {
  const bg = read("extension/background.js");
  assert.ok(bg.includes('countdown:'), "缺少 countdown: alarm 前缀");
  assert.ok(
    /chrome\.alarms\.create\(name, \{ when: Date\.now\(\) \+ seconds \* 1000 \}\)/.test(bg),
    "倒计时必须用 when（一次性）而不是 periodInMinutes",
  );
  assert.ok(bg.includes('alarm.name.startsWith("countdown:")'), "缺少 countdown 的 onAlarm 分支");
  // 触发后清零，避免设置面板留一个不会再触发的数字
  assert.ok(bg.includes("delete config.chains[key].countdownSeconds"), "倒计时触发后应清零配置");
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

test("options.js 中 deleteChain 包含工作流断链引用清理逻辑", () => {
  assert.ok(options.includes("c.nextChainKey === chainKey"), "deleteChain 必须清理下游 nextChainKey 引用");
  assert.ok(options.includes("c.fallbackChainKey === chainKey"), "deleteChain 必须清理下游 fallbackChainKey 引用");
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

  // importScripts 只在真实 service worker 里存在；这里给一个 stub，
  // 顺带确认 background.js 没有往共享模块里塞自己独有的依赖
  // （否则真机上 importScripts 之后那些函数会 ReferenceError）。
  const imported = [];
  const ctx = vm.createContext({
    chrome: chromeMock,
    console,
    fetch: async () => ({ ok: false }),
    importScripts: (f) => imported.push(f),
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
  assert.equal(await vm.runInContext('queryPromptAI("p", "", 7)', ctx), null);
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
  assert.ok(optionsJs.includes("<pre"), "诊断结果应放在 <pre> 里保留换行");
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

test("执行链会报分步进度（徽章 + 页面 HUD）", () => {
  // 原来徽章只有一个 ▶：用户知道有事发生，但不知道到哪一步、还有几步，
  // 长链尤其难判断是卡住了还是快好了。
  assert.ok(background.includes("async function badgeChainStep("), "缺少分步徽章");
  assert.ok(background.includes("async function sendProgress("), "缺少进度上报");
  assert.ok(background.includes('phase: "step"'), "没有上报 step 阶段");
  assert.ok(background.includes('phase: "end"'), "没有上报 end 阶段");

  // 进度必须在动作执行**之前**上报：AI 总结、等待导航这类动作本身可能耗好几秒，
  // 报在之后的话用户看到的永远是上一步。
  const loopIdx = background.indexOf("for (const action of actions) {");
  const stepIdx = background.indexOf('phase: "step"');
  const execIdx = background.indexOf("result = await executeAction(tab, action, actionCtx);");
  assert.ok(loopIdx !== -1 && loopIdx < stepIdx && stepIdx < execIdx, `进度上报位置不对：loop=${loopIdx} step=${stepIdx} exec=${execIdx}`);

  // 嵌套链（run_chain）与后台自动运行链不该覆盖前台进度
  assert.ok(background.includes("if (!isVisible) return;"), "嵌套链或后台链会覆盖前台徽章");
  assert.ok(background.includes("const isOutermost = callStack.length === 0 && run.foreground && !foregroundRun;"), "缺少前台最外层判定");

  // 进度用 tabs.sendMessage 直连：sendToContent 在失败时会注入整个 content.js，
  // 只为显示一个进度条不值得那个副作用。
  const sendStart = background.indexOf("async function sendProgress(");
  const sendBody = background.slice(sendStart, background.indexOf("\n}", sendStart));
  assert.ok(sendBody.includes("chrome.tabs.sendMessage"), "sendProgress 应直连 tabs.sendMessage");
  assert.ok(!sendBody.includes("sendToContent"), "sendProgress 不应触发 content.js 注入");

  // 内容脚本侧
  const content = read("extension/content.js");
  assert.ok(content.includes('case "chain_progress"'), "内容脚本没有接 chain_progress");
  assert.ok(content.includes("function showChainProgress("), "缺少 HUD 渲染函数");
  assert.ok(content.includes("function paintChainProgress("), "缺少 HUD 更新函数");
  // 链名是用户自己填的、动作名来自 locale 文件，都不能拼 innerHTML
  const hudStart = content.indexOf("function buildChainProgressEl(");
  const hudEnd = content.indexOf("function showNotification(");
  const hud = content.slice(hudStart, hudEnd);
  assert.ok(!hud.includes("innerHTML"), "HUD 不应使用 innerHTML 拼接动态文本");
  assert.ok(hud.includes("textContent"), "HUD 应用 textContent 写入动态文本");
});

test("进度里要出现当前动作的名字，而不只是序号", () => {
  // 徽章文本只够放几个字符，塞不下动作名。所以动作名要出现在两处：
  // 悬停提示（链跑在别的标签页时唯一的线索）和页面 HUD 的主行。
  assert.ok(background.includes("function actionDisplayName("), "缺少动作显示名解析");
  assert.ok(
    background.includes("t(`actionName_${type}`, type)"),
    "动作显示名应复用 locale 的 actionName_<type>，不要另建映射表",
  );
  // 进度载荷里必须带上动作名
  assert.ok(background.includes("actionName: stepLabel"), "进度载荷没有带动作名");
  assert.ok(background.includes("actionDisplayName(action.type)"), "没有解析当前动作名");
  // 徽章悬停提示
  assert.ok(background.includes("chrome.action.setTitle"), "徽章没有设置悬停提示");
  assert.ok(background.includes("badgeChainStep(stepIndex, totalSteps, stepLabel)"), "徽章没传动作名");
  // 结束后要恢复默认提示，否则上一次的动作名会一直留在图标上
  assert.ok(
    background.includes('chrome.action.setTitle({ title: t("action_defaultTitle"'),
    "结束后没有恢复默认悬停提示",
  );

  // HUD 主行应是动作名（data-role="name"），链名与计数退到次要行（data-role="meta"）
  const content = read("extension/content.js");
  const hudStart = content.indexOf("function buildChainProgressEl(");
  const hud = content.slice(hudStart, content.indexOf("function showNotification("));
  assert.ok(hud.includes('name.dataset.role = "name"'), "HUD 缺少主行节点");
  assert.ok(hud.includes('meta.dataset.role = "meta"'), "HUD 缺少次要行节点");
  assert.ok(hud.includes("actionName") && hud.includes("label = actionName"), "HUD 主行没有优先用后台给的动作名");
  assert.ok(!hud.includes('data-role="count"'), "计数不应再占据主行");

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

  // 1 处定义 + 3 处调用
  const calls = (background.match(/buildAiSystemPrompt\(/g) || []).length;
  assert.equal(calls, 4, `buildAiSystemPrompt 应出现 4 次（1 定义 + 3 调用），实际 ${calls}`);
  assert.ok(background.includes("buildAiSystemPrompt(langName)"), "摘要/解释没有把语言传进系统提示");
  assert.ok(background.includes("buildAiSystemPrompt(targetLangName)"), "翻译没有把目标语言传进系统提示");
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

test("文档里的动作数与语言 key 数与代码一致", () => {
  // 这两个数字散在很多文件、几十处（含每种语言的 extDescription 与商店长描述）。
  // 手写记不住，实测漂移过，所以改成从 SSOT 生成 + 这里守着。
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
  // 用 CHAIN_TEMPLATES 当 SSOT 逐行比对，动作名序列必须一致。
  const api = read("docs/API.md");
  const zh = JSON.parse(read("extension/_locales/zh_CN/messages.json"));

  const ctx = vm.createContext({ console, t: (k, f) => f || k });
  // CHAIN_TEMPLATES 是数组（objectBlock 只认对象字面量），单独切片。
  // 模板的 build() 里引用了 ACTION_TYPES，所以要把表也注入进去 ——
  // 注意 objectBlock 不含结尾的 `};`，得自己补上。
  const tplStart = options.indexOf("const CHAIN_TEMPLATES = [");
  assert.notEqual(tplStart, -1, "源码里找不到 CHAIN_TEMPLATES");
  const tplSrc = options.slice(tplStart, options.indexOf("\n];", tplStart) + 3);
  const atSrc = objectBlock(background, "ACTION_TYPES").replace("const ACTION_TYPES = ", "") + "};";
  vm.runInContext(read("extension/shortcuts.js"), ctx);
  new vm.Script(
    `globalThis.ACTION_TYPES = ${atSrc}\n${tplSrc.replace("const CHAIN_TEMPLATES = ", "globalThis.__TPL = ")}`,
  ).runInContext(ctx);
  const TPL = ctx.__TPL;
  const AT = ctx.ACTION_TYPES;
  assert.ok(Array.isArray(TPL) && TPL.length > 0, "没能从源码取出 CHAIN_TEMPLATES");
  assert.ok(AT && typeof AT === "object", "没能从源码取出 ACTION_TYPES");
  const actionNames = new Set(Object.values(AT));

  // 模板 key -> 中文名（表格里用的是中文名）
  const nameOf = new Map();
  const base = options.indexOf("const CHAIN_TEMPLATES = [");
  for (const m of options.slice(base).matchAll(/\r?\n  \{\r?\n(?:    \/\/[^\r\n]*\r?\n)*    key: "([^"]+)",/g)) {
    const seg = options.slice(base + m.index, base + m.index + 900);
    const nk = (seg.match(/nameKey:\s*"([^"]+)"/) || [])[1];
    nameOf.set(m[1], zh[nk]?.message || m[1]);
  }
  const keyByName = new Map([...nameOf.entries()].map(([k, n]) => [n, k]));

  const rows = [...api.matchAll(/^\|\s*\*\*(.+?)\*\*\s*\|\s*(.+?)\s*\|\s*(.+?)\s*\|\s*(.+?)\s*\|$/gm)];
  assert.ok(rows.length >= TPL.length, `API.md 模板表只有 ${rows.length} 行，代码里有 ${TPL.length} 个模板`);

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

  // manifest 声明了 content_scripts 对 <all_urls> 在 document_idle 运行 —— 也就是
  // 每个页面都会加载。两份文档此前都只说「按需、用户触发」，没有一句解释它，
  // 而审核看到 manifest 一定会问「为什么每个页面都要跑」。
  assert.ok(manifest.content_scripts?.length, "manifest 已不再声明 content_scripts，本测试需同步更新");
  for (const [name, text] of [
    ["store-permissions.md", sp],
    ["CHROMEWEBSTORE.md", cw],
  ]) {
    assert.ok(text.includes("Why a content script is declared for all URLs"), `${name} 没有解释常驻内容脚本`);
  }
});

test("快捷键徽章显示 Chrome 实际登记的值，不按槽位猜", () => {
  // 用户反馈「有些快捷键没在 chrome 上登记，却显示了快捷键」。
  // 原因：徽章按槽位写死 "快捷键: Ctrl+Shift+1/2/3" 和默认链的 Ctrl+Shift+H，
  // 而用户可能在 chrome://extensions/shortcuts 里改过或清空过，
  // 也可能因为冲突（被别的扩展或系统占用）Chrome 压根没分配。
  const optionsSrc = read("extension/options.js");

  // 必须读真实值
  assert.ok(optionsSrc.includes("chrome.commands.getAll()"), "没有读取已登记的命令");
  assert.ok(optionsSrc.includes("async function refreshCommandShortcuts()"), "缺少快捷键刷新函数");
  assert.ok(optionsSrc.includes("commandShortcuts.get(cmdName)"), "徽章没有用实际快捷键");
  // 回到本页时要重读（用户可能刚从 chrome://extensions/shortcuts 回来）
  assert.ok(optionsSrc.includes('document.addEventListener("visibilitychange"'), "没有在回到页面时刷新快捷键");

  // 不能残留按槽位写死的徽章文案
  for (const dead of ["shortcut_badge_default", "shortcut_badge_slot1", "shortcut_badge_slot2", "shortcut_badge_slot3"]) {
    assert.equal(optionsSrc.includes(dead), false, `仍在按槽位猜快捷键：${dead}`);
  }
  // 没分配到快捷键时要明说，而不是显示一个假的
  assert.ok(optionsSrc.includes("shortcut_badge_unset"), "没有处理「未设置快捷键」的状态");

  // 链 → 命令的解析必须和 background 的 executeChainByNumber 一致。
  // 它现在住在 shortcuts.js：设置页和侧边栏都要显示同一件事，两处各写一份必然漂移。
  const sharedSrc = read("extension/shortcuts.js");
  assert.ok(sharedSrc.includes("function hotkeyChainCommandName("), "缺少链到命令的解析");
  assert.ok(sharedSrc.includes('const defaultCommand = "execute_default_chain"'), "默认链应绑定独立命令");
  assert.ok(sharedSrc.includes("!config.chains[`chain_${slot}`]"), "槽位回退条件与 background 不一致");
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

test("AI 失败时必须中止，不能让下游拼出「有壳没内容」的假卡片", () => {
  // 原来三个 AI 动作在拿不到结果时都是静默 break，链继续往下跑，
  // 后面的 copy_text 会拿**上一步的产物**拼出一张「有卡片壳、没有内容」的卡片 ——
  // 看起来像成功了，实际 AI 压根没跑。这是典型的「假完成」。
  const aiCases = ["AI_SUMMARIZE", "AI_EXPLAIN", "AI_TRANSLATE"];
  for (const name of aiCases) {
    const i = background.indexOf(`case ACTION_TYPES.${name}:`);
    assert.notEqual(i, -1, `找不到 ${name}`);
    const body = background.slice(i, background.indexOf("case ACTION_TYPES.", i + 10));
    assert.ok(
      body.includes('return { error: "ai-unavailable", stop: true }'),
      `${name} 在 AI 无产出时应返回 { error, stop }，而不是静默 break`,
    );
    assert.ok(body.includes('return { error: "ai-no-text", stop: true }'), `${name} 在无文字时应返回 { error, stop }`);
    // 不能残留「通知一下就 break」的写法
    const notifyThenBreak = /showSystemNotification\([\s\S]{0,200}?\);\r?\n\s+break;/.test(body);
    assert.equal(notifyThenBreak, false, `${name} 仍有「提示后静默 break」的路径`);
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
  // 动作级语言会覆盖全局，界面上要说明
  assert.equal(
    (optionsJs.match(/hint_actionLangOverrides/g) || []).length,
    3,
    "三个 AI 语言下拉都应带「动作级会覆盖全局」的提示",
  );
});

test("模板不再重复弹系统通知", () => {
  // 每个模板末尾原本都挂一个 show_notification，而它是**系统级（OS）弹窗**。
  // 但前一步动作自己就会弹提示（copy_text / bookmark / clear_* / ai_* …），
  // 或效果本身肉眼可见（页面变暗、侧边栏打开、窗口移动），再弹一次纯属打扰。
  // 唯一该保留的是 selectionSearch 的引导提示 —— 没有它，没选中文字时链会静默什么都不做。
  const optionsSrc = read("extension/options.js");
  const start = optionsSrc.indexOf("const CHAIN_TEMPLATES = [");
  const endIdx = optionsSrc.indexOf("\n];", start);
  const block = optionsSrc.slice(start, endIdx);
  const notifCount = (block.match(/ACTION_TYPES\.SHOW_NOTIFICATION/g) || []).length;
  assert.equal(notifCount, 1, `模板里应只剩 1 处系统通知（划词即搜的引导），当前 ${notifCount} 处`);
  assert.ok(block.includes("tmpl_selectionSearch_elseMsg"), "引导提示必须保留");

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

  // AI 工作流不该让 AI_SUMMARIZE 先抢一次剪贴板（后面紧跟 COPY_TEXT 格式化）
  const aiResearch = block.slice(block.indexOf('key: "workflowAiResearch"'), block.indexOf('key: "workflowReadLater"'));
  assert.ok(
    /AI_SUMMARIZE[^}]*noCopy: true/.test(aiResearch),
    "workflowAiResearch 的 AI_SUMMARIZE 应设 noCopy: true，否则会多弹一条误导的「已复制」",
  );
});

test("提取动作支持 noCopy，避免中间结果先占剪贴板", () => {
  // 模板里常把多个提取结果合并后再复制。若每个提取动作都顺手写剪贴板并弹提示，
  // 用户会看到「已复制图片」「已复制链接」「已复制」三条，而前两条是误导 ——
  // 剪贴板最终只有最后那份。所以提取动作要支持「只要输出、不要剪贴板」。
  const content = read("extension/content.js");
  const errorKeys = { extract_all_links: "content_noLinksFound", extract_all_images: "content_noImagesFound" };
  for (const act of ["extract_all_links", "extract_all_images"]) {
    const i = content.indexOf(`case "${act}": {`);
    assert.notEqual(i, -1, `找不到 ${act} 的处理器`);
    const body = content.slice(i, content.indexOf('case "', i + 10));
    assert.ok(body.includes("request.noCopy"), `${act} 没有处理 noCopy`);
    // 「没找到内容」是错误路径，提示必须保留（不受 noCopy 影响）
    assert.ok(body.includes(errorKeys[act]), `${act} 的错误提示不应被 noCopy 关掉`);
  }
  // 后台要把参数转发给内容脚本（原来只传 action.type）
  assert.ok(
    background.includes('{ action: action.type, noCopy: !!action.noCopy }'),
    "后台没有把 noCopy 转发给内容脚本",
  );
  // 提取动作要从 COPY_* 的共用分组里拆出来，否则会往复制类动作上挂一个无意义的参数
  const copyGroup = background.slice(
    background.indexOf("case ACTION_TYPES.COPY_URL:"),
    background.indexOf("case ACTION_TYPES.EXTRACT_ALL_LINKS:"),
  );
  assert.ok(!copyGroup.includes("EXTRACT_ALL_LINKS"), "提取动作不应和 COPY_* 混在同一分组");

  // 模板里确实用上了
  const optionsSrc = read("extension/options.js");
  const extractMedia = optionsSrc.slice(
    optionsSrc.indexOf('key: "extractMedia"'),
    optionsSrc.indexOf('key: "cinema"'),
  );
  assert.ok(
    /EXTRACT_ALL_IMAGES[^}]*noCopy: true/.test(extractMedia) &&
      /EXTRACT_ALL_LINKS[^}]*noCopy: true/.test(extractMedia),
    "extractMedia 的两个提取步骤都应设 noCopy: true",
  );
  // 参数要有界面开关，不能只靠模板写死
  assert.ok(optionsSrc.includes("extract-nocopy-check"), "缺少 noCopy 的界面开关");
  assert.ok(optionsSrc.includes('target.matches(".extract-nocopy-check")'), "缺少 noCopy 开关的事件处理");
});

test("稍后读模板真的用了阅读清单动作", () => {
  // 模板名叫「稍后读」，而 Chrome 的「稍后读」就是阅读清单（read_later）。
  // 只加书签是另一回事 —— 名不副实会让用户以为进了阅读清单。
  const optionsSrc = read("extension/options.js");
  const blk = optionsSrc.slice(
    optionsSrc.indexOf('key: "workflowReadLater"'),
    optionsSrc.indexOf('key: "aiKnowledgeCard"'),
  );
  assert.ok(blk.includes("ACTION_TYPES.READ_LATER"), "workflowReadLater 没有用 read_later");
  assert.ok(blk.includes("ACTION_TYPES.COPY_AS_MARKDOWN"), "workflowReadLater 应保留 Markdown 提取");
  assert.ok(blk.includes("ACTION_TYPES.BOOKMARK"), "workflowReadLater 应保留书签");
  // 名字里两件事都要有：稍后读（阅读清单）+ 归档（Markdown / 书签）
  assert.ok(blk.includes("tmpl_workflowReadLater_desc"), "缺少模板描述 key");
});

test("AI 动作清单在所有判定 AI 徽章的地方保持一致", () => {
  // 徽章判定写在三个地方：options.js 的 hasAi、sidepanel.js 的 hasAi、
  // 以及模板的 requiresAi。新增第 4 个 AI 动作时漏掉任何一处，
  // 卡片就不会显示「需端侧 AI」，用户点下去才发现跑不了。
  const aiValues = [...objectBlock(background, "ACTION_TYPES").matchAll(/^\s+AI_\w+:\s*"(\w+)"/gm)].map((m) => m[1]);
  assert.ok(aiValues.length >= 3, `AI 动作数量异常：${aiValues.length}`);

  const grabHasAi = (source, label) => {
    const start = source.indexOf("const hasAi = (chain.actions || []).some(");
    assert.notEqual(start, -1, `${label} 里找不到 hasAi 判定`);
    const end = source.indexOf(");", start);
    assert.notEqual(end, -1, `${label} 的 hasAi 判定没有正常结束`);
    return source.slice(start, end);
  };
  const optBlock = grabHasAi(read("extension/options.js"), "options.js");
  const spBlock = grabHasAi(read("extension/sidepanel.js"), "sidepanel.js");

  for (const value of aiValues) {
    const constant = value.toUpperCase(); // ai_summarize -> AI_SUMMARIZE
    assert.ok(optBlock.includes(`ACTION_TYPES.${constant}`), `options.js 的 hasAi 漏了 ACTION_TYPES.${constant}`);
    assert.ok(spBlock.includes(`"${value}"`), `sidepanel.js 的 hasAi 漏了 "${value}"`);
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

test("Prompt API 的可用性枚举必须新旧两套都认", () => {
  // 这条用例的理由：LanguageModel.availability() 返回
  // available / downloadable / downloading / unavailable，
  // 而旧的 ai.languageModel.capabilities() 返回 readily / after-download / no。
  // 此前只比较旧值，于是 "unavailable" 落进 else 分支被当成「已就绪」——
  // 状态检测会对着一个根本跑不了的浏览器报「✅ 已就绪」，然后 create() 抛错。
  // 所以这里必须真的把归一化函数抠出来，把两套取值都喂进去。
  const start = background.indexOf("function normalizeAiAvailability(");
  assert.notEqual(start, -1, "源码里找不到 normalizeAiAvailability");
  const endMatch = /\r?\n\}\r?\n/.exec(background.slice(start));
  assert.ok(endMatch, "找不到 normalizeAiAvailability 的函数结尾");
  const source = background.slice(start, start + endMatch.index + endMatch[0].length);
  const normalize = new Function(`${source}\nreturn normalizeAiAvailability;`)();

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
  assert.ok(bg.includes("action.targetLang.replace"), "background.js TRANSLATE_PAGE 缺少 action.targetLang 处理");
  assert.ok(bg.includes("queryText = (action.preferOutput"), "background.js SEARCH_SELECTION 缺少 action.preferOutput 处理");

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

test("t() 的替换契约在三个页面里一致", () => {
  // background 一直是对的，页面侧曾经各写一份没有 args 的 t()
  for (const file of ["extension/options.js", "extension/content.js", "extension/sidepanel.js"]) {
    const src = read(file);
    assert.ok(/function t\([^)]*args/.test(src), `${file} 的 t() 没有替换参数`);
    assert.ok(src.includes("chrome.i18n.getMessage("), `${file} 的 t() 没有走 i18n`);
  }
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
  const src = read("extension/options.js");
  // 删除链：确认文案是一个完整句子，回执带撤销，而不是复用按钮标签
  assert.ok(src.includes('t("confirm_deleteChain"'), "删除链没有用整句确认文案");
  assert.ok(src.includes('t("toast_deletedChain"'), "删除回执没有写出被删的是哪条链");
  assert.ok(src.includes('t("toast_undo"'), "删除回执没有撤销");
  assert.ok(!/showMessage\(t\("card_delete", "删除"\)\)/.test(src), "删除回执又变回按钮标签两个字");
  // 删一个动作同样要能反悔
  assert.ok(src.includes('t("toast_removedAction"'), "移除单个动作没有回执");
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
    const calls = (read(page).match(/applyTextDirection\(/g) || []).length;
    // once on load and once when the language changes — a page that only does
    // the first keeps the old direction until reload
    assert.ok(calls >= 2, `${page} 只在其中一条路径上应用了文字方向（${calls} 处）`);
  }
  for (const htmlFile of ["extension/options.html", "extension/sidepanel.html"]) {
    assert.ok(read(htmlFile).includes("direction.js"), `${htmlFile} 没有加载共享脚本`);
  }
});

test("承重的文字颜色对得上对比度", () => {
  // 这些配对是实测翻车过的：灰字压在被调深的胶囊底色上只有 2.36:1。
  // 用算的，不开浏览器，所以 CI 的干净克隆里也能跑。
  const css = read("extension/options.css");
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
  const css = read("extension/options.css");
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

test("跑起来的链要能在页面上叫停", () => {
  const content = read("extension/content.js");
  // HUD 容器屏蔽点击的话，「停止」就是一块看得见的死字
  assert.match(content, /pointer-events: auto/, "HUD 仍然屏蔽指针事件");
  assert.match(content, /action: "cancelChainRun"/, "HUD 没有把停止发给后台");
  assert.match(background, /request\.action === "cancelChainRun"\) \{\s*stopChain\(\)/, "停止消息没有接入执行器");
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
  assert.match(options, /deletedChainKeys:\s*\[\.\.\.pendingDeletedChainKeys\]/, "设置页整份保存没有携带删除意图");
  assert.match(background, /knownChainKeys/, "后台整份保存没有接收已知链快照");
  assert.match(background, /known\.has\(key\).*incoming\.chains\[key\]/, "后台没有区分本地删除与外部新增");
  assert.match(background, /let configWriteQueue = Promise\.resolve\(\)/, "后台配置写入没有串行队列");
  assert.match(background, /await withConfigWrite\(/, "后台读写没有走串行队列");
});

test("子链失败必须累计到父链", () => {
  assert.match(background, /case ACTION_TYPES\.RUN_CHAIN:/, "缺少运行另一条链的分支");
  const runChain = background.slice(background.indexOf("case ACTION_TYPES.RUN_CHAIN:"), background.indexOf("case ACTION_TYPES.MOVE_TAB_LEFT:"));
  assert.match(runChain, /runNestedChain\(action\.chainKey/, "run_chain 没有交给执行器运行子链");
  const executeChain = background.slice(background.indexOf("async function executeChain("), background.indexOf("async function sendToContent("));
  assert.match(executeChain, /if \(result\?\.nestedErrors\) errorCount \+= result\.nestedErrors/, "父链没有累加 run_chain 错误");
  assert.match(executeChain, /const nested = await executeChain\(chain\.nextChainKey/, "nextChain 结果被丢弃");
  assert.match(executeChain, /if \(nested\?\.errorCount\) errorCount \+= nested\.errorCount/, "nextChain 错误没有累计");
});

test("定时/倒计时必须落到最后真实网页", () => {
  const alarm = background.slice(background.indexOf("chrome.alarms.onAlarm.addListener"), background.indexOf("// --- Auto-run trigger"));
  assert.ok((alarm.match(/resolveUserRunContext\(/g) || []).length >= 2, "alarm 没有解析真实网页目标");
  assert.match(alarm, /tabId: ctx\.tabId/, "alarm 没有把目标 tab 传给链");
  assert.match(alarm, /toast_noWebTarget/, "倒计时没有网页目标时没有提示");
  assert.match(alarm, /withConfigWrite/, "倒计时清理没有走配置写队列");
});

test("侧边栏保留行间键盘导航", () => {
  const side = read("extension/sidepanel.js");
  assert.match(side, /bindListKeyboardNavigation\("chainsList"\)/, "我的动作链没有键盘行间导航");
  assert.match(side, /bindListKeyboardNavigation\("templatesList"\)/, "模板列表没有键盘行间导航");
  const block = side.slice(side.indexOf("const bindListKeyboardNavigation"), side.indexOf("searchInput?.addEventListener(\"input\""));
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
  const pickerFn = content.slice(content.indexOf("function startElementPickerOverlay("));
  assert.ok(!content.includes('"prompt_input"'), "运行时输入必须留在扩展页面");
  assert.ok(!content.includes('case "inject_css"'), "CSS 应通过扩展 API 切换");
  assert.ok(!prompt.includes("innerHTML") && prompt.includes("textContent"), "运行时输入标签必须以纯文本赋值");
  assert.ok(!pickerFn.includes("innerHTML"), "startElementPickerOverlay 不得使用 innerHTML");
  assert.ok(pickerFn.includes("textContent"), "startElementPickerOverlay 应使用 textContent");
  assert.ok(shortcuts.includes("bossKey") && shortcuts.includes("zenReaderCss"), "shortcuts.js 缺少新模板元数据");
});

test("编辑器高效增强与运行记录链路完整", () => {
  assert.ok(background.includes("async function appendRunHistory("), "background.js 缺少 appendRunHistory");
  assert.ok(background.includes('request.action === "getRunHistory"'), "background.js 缺少 getRunHistory 路由");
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

test("options.js 与 shortcuts.js 模板列表、动作序列及关键顺序完全同步", () => {
  const shortcuts = read("extension/shortcuts.js");
  const atSrc = objectBlock(background, "ACTION_TYPES").replace("const ACTION_TYPES = ", "") + "};";
  const tplStart = options.indexOf("const CHAIN_TEMPLATES = [");
  assert.notEqual(tplStart, -1, "options.js 找不到 CHAIN_TEMPLATES");
  const tplSrc = options.slice(tplStart, options.indexOf("\n];", tplStart) + 3);
  const ctx = vm.createContext({ console, t: (k, f) => f || k });
  vm.runInContext(shortcuts, ctx);
  new vm.Script(
    `globalThis.ACTION_TYPES = ${atSrc}\n${tplSrc.replace("const CHAIN_TEMPLATES = ", "globalThis.__TPL = ")}`,
  ).runInContext(ctx);

  const TPL = ctx.__TPL;
  const METAS = vm.runInContext("CHAIN_TEMPLATES_METAS", ctx);
  const validActions = new Set(Object.values(ctx.ACTION_TYPES));

  assert.deepEqual(
    TPL.map((tpl) => tpl.key),
    METAS.map((m) => m.key),
    "options.js 与 shortcuts.js 的模板 key 列表或顺序不一致",
  );

  for (let i = 0; i < TPL.length; i++) {
    const tpl = TPL[i];
    const meta = METAS[i];
    const seqTpl = [...tpl.build(), ...(tpl.companion ? tpl.companion.build() : [])].map((a) => a.type);
    const seqMeta = [...meta.build(), ...(meta.companion ? meta.companion.build() : [])].map((a) => a.type);
    assert.deepEqual(seqMeta, seqTpl, `模板 ${tpl.key} 在 shortcuts.js 与 options.js 的动作序列不一致`);
    assert.equal(meta.actionCount, meta.build().length, `模板 ${meta.key} 的 actionCount 与 build() 长度不一致`);
    assert.equal(!!tpl.requiresAi, !!meta.requiresAi, `模板 ${tpl.key} 的 requiresAi 标记不一致`);
    for (const act of seqTpl) {
      assert.ok(validActions.has(act), `模板 ${tpl.key} 引用了不存在的动作类型: ${act}`);
    }
  }

  const cleanWs = TPL.find((x) => x.key === "workflowCleanWorkspace")?.build() || [];
  const discardIdx = cleanWs.findIndex((a) => a.type === "discard_other_tabs");
  const moveIdx = cleanWs.findIndex((a) => a.type === "move_tab_to_new_window");
  assert.ok(discardIdx !== -1 && moveIdx !== -1 && discardIdx < moveIdx, "workflowCleanWorkspace 必须先休眠原窗口其他标签再移入新窗口");

  const aiResearch = TPL.find((x) => x.key === "workflowAiResearch")?.build() || [];
  const aiIdx = aiResearch.findIndex((a) => a.type === "ai_summarize");
  const linksIdx = aiResearch.findIndex((a) => a.type === "extract_all_links");
  assert.ok(aiIdx !== -1 && linksIdx !== -1 && aiIdx < linksIdx, "workflowAiResearch 应先由 AI 总结正文再提取链接");
  assert.equal(aiResearch[aiIdx]?.noCopy, true, "workflowAiResearch 的 ai_summarize 应设 noCopy: true");
  assert.equal(aiResearch[linksIdx]?.noCopy, true, "workflowAiResearch 的 extract_all_links 应设 noCopy: true");

  for (const definitions of [TPL, METAS]) {
    const [prompt, ...searches] = definitions.find((tpl) => tpl.key === "promptMultiSearch").build();
    assert.ok(prompt.outputVar && prompt.outputVar !== "output", "搜索词必须单独保存");
    for (const action of searches) {
      assert.equal(new URL(action.url).searchParams.get("q"), `{${prompt.outputVar}}`);
    }
  }

  const bilingual = Array.from(TPL.find((x) => x.key === "bilingualSplit")?.build().map((a) => a.type) || []);
  assert.deepEqual(bilingual, ["translate_page", "move_tab_to_new_window"], "bilingualSplit 应使用 translate_page + move_tab_to_new_window");
});

test("开箱默认链与 wait_for_navigation 不存在卡死、顺序错误或重复通知", () => {
  const defaultCfg = background.slice(background.indexOf("function createDefaultConfig("), background.indexOf("let configWriteQueue"));
  const c3 = defaultCfg.slice(defaultCfg.indexOf("chain_3:"), defaultCfg.indexOf("chain_4:"));
  const c4 = defaultCfg.slice(defaultCfg.indexOf("chain_4:"), defaultCfg.indexOf("chain_5:"));
  const c8 = defaultCfg.slice(defaultCfg.indexOf("chain_8:"));

  assert.ok(!c3.includes("WAIT_FOR_NAVIGATION"), "默认链 chain_3 打开后台标签页时不该干等 wait_for_navigation");
  assert.ok(/AI_SUMMARIZE[^}]*noCopy:\s*true/.test(c4), "默认链 chain_4 的 AI_SUMMARIZE 应设 noCopy: true");
  assert.ok(!c4.includes("SHOW_NOTIFICATION"), "默认链 chain_4 末尾已有 copy_text 提示，不应再重复弹窗");
  assert.ok(c8.indexOf("DISCARD_OTHER_TABS") !== -1 && c8.indexOf("MOVE_TAB_TO_NEW_WINDOW") !== -1 && c8.indexOf("DISCARD_OTHER_TABS") < c8.indexOf("MOVE_TAB_TO_NEW_WINDOW"), "默认链 chain_8 必须先休眠原窗口其他标签再移出当前页");

  const waitCase = background.slice(background.indexOf("case ACTION_TYPES.WAIT_FOR_NAVIGATION:"), background.indexOf("case ACTION_TYPES.COPY_ALL_TABS:"));
  assert.match(waitCase, /chrome\.tabs\.get\(targetTabId\)/, "wait_for_navigation 挂监听后必须检查当前状态是否已完成，防止快页面死等超时");
  assert.match(waitCase, /status === "complete"/, "wait_for_navigation 必须检查 complete 状态");
});

test("页面盯盘去重播报与普通用户大白话文案一致", () => {
  const content = read("extension/content.js");
  const extractBlk = content.slice(content.indexOf('case "extract_selector":'), content.indexOf('case "chain_progress":'));
  assert.match(extractBlk, /other\.contains\(el\)/, "extract_selector 应过滤祖先已命中的子节点，避免重叠选择器重复拼接正文");

  const watchBlk = options.slice(options.indexOf('key: "pageWatchMonitor"'), options.indexOf('key: "zenReaderCss"'));
  assert.ok(watchBlk.includes("tmpl_pageWatchMonitor_alert"), "pageWatchMonitor 应使用简短语音播报文案");
  assert.ok(!watchBlk.includes('text: "{title}: {output}"'), "pageWatchMonitor 不应把整页提取结果全部塞给 TTS");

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
    console,
    AbortController,
    setTimeout,
    clearTimeout,
    setInterval,
    clearInterval,
    chrome: { tabs: { get: async () => chainTestTab } },
    getConfig: async () => ({ chains: {} }),
    badgeChainStarted: async () => { ctx.activeChainRuns++; },
    badgeChainFinished: async () => { ctx.activeChainRuns--; },
    badgeChainStep: async () => {},
    sendProgress: async () => {},
    actionDisplayName: (type) => type,
    appendRunHistory: async () => {},
    sleep: async () => {},
    chainDisplayNameWith: (chain) => chain.name,
    showSystemNotification: async () => {},
    t: (_key, fallback) => fallback,
    askUserForInput: async () => ({ confirmed: false }),
    sendToContent: async () => ({ success: false, error: "Element not found" }),
    activeChainRuns: 0,
    MAX_CHAIN_DEPTH: 20,
    ...overrides,
  });
  vm.runInContext(read("extension/shortcuts.js"), ctx);
  vm.runInContext([
    objectBlock(background, "ACTION_TYPES") + "};",
    backgroundBetween("const STOP = Symbol", "// Send a message to the page"),
    backgroundBetween("function outputMatchesPattern(", "// --- URL pattern matching"),
    backgroundBetween("async function expandTemplate(", "// Read clipboard"),
    backgroundBetween("async function removeTabs(", "// Execute command for other extensions"),
  ].join("\n"), ctx);
  return ctx;
}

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
      if (msg.action === "copy_as_markdown") return { success: true, output: "[t](u)" };
      return { success: false, error: "Element not found" };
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
  // 1) Foreground default: no RPC hard timeout, shows slow-step HUD hint, finishes when page replies
  let injectCalls = 0;
  let resolveMsg;
  const hints = [];
  const ctxFg = vm.createContext({
    console,
    AbortController,
    setTimeout: (fn, ms) => setTimeout(fn, ms === 2500 ? 15 : ms === 10000 ? 5000 : ms / 100),
    clearTimeout,
    setInterval,
    clearInterval,
    getConfig: async () => ({ chains: {} }),
    badgeChainStarted: async () => {},
    badgeChainFinished: async () => {},
    badgeChainStep: async () => {},
    sendProgress: async (_, payload) => { if (payload.actionName) hints.push(payload.actionName); },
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
    backgroundBetween("const STOP = Symbol", "// Send a message to the page"),
    backgroundBetween("async function sendToContent(", "const pendingInputDialogs ="),
    backgroundBetween("function outputMatchesPattern(", "// --- URL pattern matching"),
    backgroundBetween("async function expandTemplate(", "// Read clipboard"),
    backgroundBetween("async function removeTabs(", "// Execute command for other extensions"),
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

test("关闭标签与窗口在收到 onRemoved 时提前完成，等待超 1.5s 更新 HUD，超时按真实状态校验", async () => {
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
    sendProgress: async (_, payload) => { hints.push(payload.actionName); },
  });
  const closeRun = ctx1.executeChain("close", { tabId: 1, chain: { name: "Close", actions: [{ type: "close_tab" }] } });
  await new Promise((resolve) => setTimeout(resolve, 25));
  assert.ok(hints.some((h) => h && h.includes("Waiting for browser confirmation")));
  onTabRemoved(1);
  const res1 = await closeRun;
  assert.equal(res1.errorCount, 0);
  assert.equal(onTabRemoved, null);

  // 2) close_window unconfirmed timeout throws UnconfirmedClose and stops parent + fallback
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

test("后台自动触发链不劫持前台 HUD、徽章与停止按钮", async () => {
  const badgeSteps = [];
  const hudSteps = [];
  let releaseBg;
  let releaseFg;
  const ctx = createChainTestContext({
    badgeChainStep: async (cur, total, label) => {
      badgeSteps.push([cur, total, label]);
    },
    sendProgress: async (_, payload) => {
      if (payload.phase === "step") hudSteps.push(payload.chainName);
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
  assert.deepEqual(hudSteps, ["FG"]);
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

test("content.js 异步触发 window.print 并等待剪贴板写入后再响应", () => {
  const content = read("extension/content.js");
  const printBlock = content.slice(content.indexOf('case "print_page":'), content.indexOf('case "toggle_design_mode":'));
  assert.match(printBlock, /setTimeout\(\(\) => window\.print\(\), 0\)/);
  const copyMdBlock = content.slice(content.indexOf('case "copy_as_markdown":'), content.indexOf('case "copy_selected_text":'));
  assert.match(copyMdBlock, /return sendCopyResponse\(/);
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
  assert.equal(ctx.getActionSpec({ type: "execute_command", extensionId: "other" }).scope, "tab");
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
    sendProgress: async (_, payload) => { if (payload.actionName) hints.push(payload.actionName); },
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
  const ctx = createChainTestContext({
    chrome: { tabs: { get: async () => chainTestTab, reload: async () => events.push("backup") } },
    getConfig: async () => ({ chains: { backup: { name: "Backup", actions: [{ type: "reload_page" }] } } }),
    sendToContent: () => new Promise(resolve => { finish = resolve; }),
    getSelectionText: async () => "",
    resolveAiOutputLanguage: () => "English",
    localeOverride: "auto",
    wrapAiContent: text => text,
    buildAiSystemPrompt: () => "",
    queryPromptAI: async prompt => { events.push(prompt.includes("source text")); return null; },
  });
  const chain = { name: "AI", fallbackChainKey: "backup", actions: [
    { type: "extract_selector", selector: "p" }, { type: "ai_summarize" }, { type: "reload_page" },
  ] };
  const running = ctx.executeChain("test", { tabId: 1, chain });
  await new Promise(resolve => setImmediate(resolve));
  assert.deepEqual(events, []);
  finish({ success: true, output: "source text" });
  const result = await running;
  assert.equal(result.errorCount, 1);
  assert.equal(result.stoppedEarly, true);
  assert.deepEqual(events, [true, "backup"]);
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
      sendProgress: async (_, payload) => { phases.push(payload.phase); },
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
    assert.deepEqual(phases, ["step", "end"]);
    assert.equal(history.length, 1);
    assert.equal(history[0].status, "cancelled");
    assert.equal(ctx.activeChainRuns, 0);
  }
});

test("延迟中停止不会触发备用链，也不影响下一次运行", { timeout: 1000 }, async () => {
  let reloads = 0;
  const backup = { name: "Backup", actions: [{ type: "reload_page" }] };
  const ctx = createChainTestContext({
    sleep: () => new Promise(() => {}),
    getConfig: async () => ({ chains: { backup } }),
    chrome: { tabs: { get: async () => chainTestTab, reload: async () => { reloads++; } } },
  });
  const chain = { name: "Wait", actions: [{ type: "reload_page", delay: 500 }], fallbackChainKey: "backup" };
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
    sendProgress: (_, payload) => { events.push(payload.phase); return pending(); },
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

test("动作链切换标签页时清除上一个页面的进度", async () => {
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
    sendProgress: async (tabId, payload) => events.push([tabId, payload.phase]),
  });
  const chain = { name: "Switch", actions: [{ type: "next_tab" }, { type: "scroll_to_bottom" }] };
  await ctx.executeChain("test", { noFocus: true, chain });
  assert.deepEqual(events, [[1, "step"], [1, "clear"], [2, "step"], [2, "end"]]);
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
      sendProgress: async (_, payload) => { phases.push(payload.phase); },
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
    assert.equal(ctx.activeChainRuns, 0);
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
  const chain = { name: "Archive", actions: [
    { type: "close_duplicate_tabs", delay: 0 },
    { type: "bookmark_all_tabs", delay: 200 },
    { type: "confirm", delay: 200, text: "Close other tabs?" },
    { type: "close_other_tabs", delay: 100 },
  ] };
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
  const chain = { name: "Old export", actions: [
    { type: "close_duplicate_tabs", delay: 0 },
    { type: "copy_all_tabs", delay: 200, format: "markdown" },
  ] };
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

test("旧盯盘默认规则和上一版调研确认自动升级，自定义匹配规则保留", () => {
  const ctx = createChainTestContext();
  const oldArchive = ctx.buildTemplateActions("researchArchiveClean");
  delete oldArchive[1].privateConfirm;
  const upgradedArchive = ctx.upgradeSavedTemplateActions(oldArchive, ctx.t);
  assert.equal(upgradedArchive[1].privateConfirm, true);
  assert.equal(upgradedArchive[1].text, oldArchive[1].text);

  const watch = ctx.buildTemplateActions("pageWatchMonitor");
  const upgraded = watch[3].pattern;
  for (const pattern of vm.runInContext("LEGACY_PAGE_WATCH_PATTERNS", ctx)) {
    watch[3].pattern = pattern;
    assert.equal(ctx.upgradeSavedTemplateActions(watch, ctx.t)[3].pattern, upgraded);
  }
  watch[3].pattern = "my custom stock message";
  assert.equal(ctx.upgradeSavedTemplateActions(watch, ctx.t), watch);
});

test("定时链经默认命令和编号命令调用时保留窗口焦点策略", async () => {
  const prompts = [];
  const config = {
    defaultChain: "chain_1",
    chains: { chain_1: { name: "Prompt", actions: [{ type: "prompt_input" }] } },
  };
  const ctx = createChainTestContext({
    chrome: { runtime: { id: "test" }, tabs: { get: async () => chainTestTab } },
    getConfig: async () => config,
    askUserForInput: async (_tab, _text, _default, context) => {
      prompts.push({ noFocus: context.noFocus, explicit: context.focusPrompt });
      return { confirmed: true, value: "" };
    },
  });
  vm.runInContext(backgroundBetween("async function executeChainByNumber(", "// Handle extension icon click"), ctx);
  const chain = { name: "Scheduled", actions: [
    { type: "execute_command", command: "execute_default_chain" },
    { type: "execute_command", command: "_execute_action" },
    { type: "execute_command", command: "execute_chain_1" },
  ] };
  await ctx.executeChain("scheduled", { tabId: chainTestTab.id, noFocus: true, focusPrompt: false, chain });
  assert.deepEqual(prompts, Array.from({length: 3}, () => ({ noFocus: true, explicit: false })));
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
  vm.runInContext(backgroundBetween("// Handle command events (hotkeys)", "// Resolve \"chain N\""), ctx);
  await listener("execute_default_chain", { id: 12 });
  await listener("execute_chain_2");
  await listener("_execute_action");
  assert.deepEqual(runs, [["default", 12], ["number", 2]]);
});

test("rankChainsForContext 按页面上下文与最近使用优先级排序", () => {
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

  const ranked = ctx.rankChainsForContext(
    order,
    chains,
    { url: "https://github.com/rockbenben/hotkey-chain", hasSelection: true, hasMedia: true },
    history
  );
  assert.deepEqual(Array.from(ranked.orderedKeys), [
    "urlAuto",
    "urlCond",
    "selAction",
    "selVar",
    "media",
    "recentNew",
    "recentOld",
    "plain1",
    "plain2",
  ]);
  assert.equal(ranked.reasons.get("urlAuto"), "url");
  assert.equal(ranked.reasons.get("urlCond"), "url");
  assert.equal(ranked.reasons.get("selAction"), "selection");
  assert.equal(ranked.reasons.get("selVar"), "selection");
  assert.equal(ranked.reasons.get("media"), "media");
  assert.equal(ranked.reasons.get("recentNew"), "recent");
  assert.equal(ranked.reasons.get("recentOld"), "recent");
  assert.equal(ranked.reasons.has("plain1"), false);
  assert.equal(ranked.reasons.has("plain2"), false);

  const plainRanked = ctx.rankChainsForContext(order, chains, {}, []);
  assert.deepEqual(Array.from(plainRanked.orderedKeys), order);
  assert.equal(plainRanked.reasons.size, 0);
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
    background.indexOf("chrome.omnibox.onInputChanged.addListener"),
    background.indexOf("chrome.omnibox.onInputEntered.addListener")
  );
  assert.ok(omniboxBlock.includes("const ordered = getOrderedChainKeys(config);"), "omnibox 应遵循手动 chainOrder");
  assert.ok(!omniboxBlock.includes("rankChainsForContext("), "omnibox 不得覆盖手动 chainOrder");

  const sp = read("extension/sidepanel.js");
  assert.ok(sp.includes("createChainIndex(currentConfig.chains, rawOrder, t, actionLabel)"), "sidepanel 应按手动 rawOrder 渲染动作链");
  assert.ok(!sp.includes("ranked.orderedKeys"), "sidepanel 不得用 ranked.orderedKeys 覆盖手动顺序");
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
  const ranked = ctx.rankChainsForContext(["plain", "sum"], chains, { hasSelection: true }, []);
  assert.equal(ranked.orderedKeys[0], "sum");
  assert.equal(ranked.reasons.get("sum"), "selection");

  const metas = vm.runInContext("CHAIN_TEMPLATES_METAS", ctx);
  const searchRes = ctx.findSuggestedTemplates(metas, {}, "pdf", (_k, f) => f, ranked.reasons);
  assert.equal(searchRes.mode, "search");
  assert.ok(searchRes.templates.some((tpl) => tpl.key === "cleanPdfPrint"));

  // Selection already covered by user chain -> do not duplicate selection templates; media not covered -> suggest media templates.
  const ctxRes = ctx.findSuggestedTemplates(metas, { hasSelection: true, hasMedia: true }, "", (_k, f) => f, ranked.reasons);
  assert.equal(ctxRes.mode, "context");
  assert.ok(ctxRes.templates.length > 0 && ctxRes.templates.length <= 2);
  assert.ok(ctxRes.templates.every((tpl) => tpl.category === "reading"));

  // When nothing is covered and both signals exist, cap at 2 non-AI templates.
  const bothRes = ctx.findSuggestedTemplates(metas, { hasSelection: true, hasMedia: true }, "", (_k, f) => f, new Map());
  assert.equal(bothRes.templates.length, 2);
  assert.ok(bothRes.templates.every((tpl) => !tpl.requiresAi));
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
    const kbd = { textContent: "", classList: makeClassList() };
    const reason = { textContent: "", classList: makeClassList() };
    return {
      dataset: { chainKey: key, chainName: "" },
      querySelector: (sel) => (sel === ".chain-index-kbd" ? kbd : sel === ".reason-chip" ? reason : null),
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
    storedOrderPositions: new Map(),
    rankedReasons: new Map(),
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
    renderCurrentView: () => ctx.renderChains(),
  });
  vm.runInContext(read("extension/shortcuts.js"), ctx);
  const fnBetween = (start, end) => spSrc.slice(spSrc.indexOf(start), spSrc.indexOf(end));
  vm.runInContext(fnBetween("async function refreshCommandShortcuts(", "async function loadLocaleMessages("), ctx);
  vm.runInContext(fnBetween("async function loadChains(", "function renderCurrentView("), ctx);
  vm.runInContext(fnBetween("function renderChains(", "function createChainRow("), ctx);

  await ctx.loadChains();

  const expectedOrder = ["first", "second", "third", "fourth", "fifth", "sixth"];
  assert.deepEqual(Array.from(ctx.getOrderedKeys()), expectedOrder);
  assert.equal(ctx.storedOrderPositions.get("second"), 1);
  assert.equal(ctx.storedOrderPositions.get("sixth"), 5);
  assert.equal(ctx.shortcutForChain("sixth"), "Ctrl+Shift+6");

  // Even with url/selection/media/recent matches on later chains, rendered rows stay in manual chainOrder.
  assert.deepEqual(Array.from(chainsList.children, (r) => r.dataset.chainKey), expectedOrder);
  assert.deepEqual(Array.from(chainsList.children, (r) => r.querySelector(".chain-index-kbd").textContent), ["1", "2", "3", "4", "5", "6"]);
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
