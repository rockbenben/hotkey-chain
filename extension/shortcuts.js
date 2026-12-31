// 跨上下文共用的一小撮纯函数。
//
// 被谁加载：
//   • options 页 / 侧边栏 —— 通过 <script src="shortcuts.js">（见两份 html）
//   • service worker      —— 通过 background.js 顶部的 importScripts()
//
// 放在这里的理由：这几件事以前散在三个文件里各写一份，改一处忘另一处就会
// 静默漂移（菜单里显示一种名字、侧边栏显示另一种）。service worker 是 classic
// script（manifest 未声明 type: "module"，且源码里没有 import/export），
// 所以 importScripts 可用，能真正做到「只有一份实现」。
//
// 这里不引用 chrome.* —— 三个上下文的 API 可用性不同，保持纯函数最省事。

const DEFAULT_ACTION_CLICK_BEHAVIOR = "popup";
const ACTION_CLICK_BEHAVIORS = new Set(["popup", "sidePanel", "defaultChain", "options"]);

function normalizeActionClickBehavior(value) {
  return ACTION_CLICK_BEHAVIORS.has(value) ? value : DEFAULT_ACTION_CLICK_BEHAVIOR;
}

function escapeRegex(s) {
  return s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

// Shared by the native number inputs, parameter help and action execution.
const ACTION_NUMBERS = {
  delay: { min: 0, max: 30000, fallback: 0, step: 100 },
  timeoutMs: { min: 500, max: 60000, fallback: 10000, step: 500 },
  count: { min: 1, max: 20, fallback: 5 },
  maxTabs: { min: 1, max: 50, fallback: 20 },
  width: { min: 320, max: 3840, fallback: 1280 },
  height: { min: 240, max: 2160, fallback: 800 },
  wpm: { min: 150, max: 1000, fallback: 350, step: 25 },
  rate: { min: 0.5, max: 2, fallback: 1, step: 0.1 },
};

function actionNumber(field, value) {
  const { min, max, fallback, step } = ACTION_NUMBERS[field];
  const number = typeof value === "number" ? value : Number.parseFloat(value);
  if (!Number.isFinite(number)) return fallback;
  return Math.max(min, Math.min(max, step < 1 ? number : Math.trunc(number)));
}

function stepDelayMs(value) {
  return actionNumber("delay", value);
}

function navigationTimeoutMs(value) {
  return actionNumber("timeoutMs", value);
}

function urlMatchesPattern(url, pattern) {
  const p = (pattern || "").trim();
  if (!p) return false;
  if (!p.includes("*")) return url.includes(p);
  // Collapse runs of '*' before building the regex to avoid catastrophic backtracking.
  const re = new RegExp("^" + p.replace(/\*+/g, "*").split("*").map(escapeRegex).join(".*") + "$", "i");
  return re.test(url);
}

// patternsString: comma- or newline-separated patterns
function urlMatchesAny(url, patternsString) {
  return String(patternsString || "")
    .split(/[\n,]/)
    .some((p) => urlMatchesPattern(url || "", p));
}

const SELECTION_CONTEXT_ACTIONS = new Set([
  "copy_selected_text",
  "copy_text_fragment",
  "search_selection",
  "speak_selection",
  "if_has_selection",
  "ai_summarize",
  "ai_explain",
  "ai_translate",
]);

const MEDIA_CONTEXT_ACTIONS = new Set([
  "media_play",
  "media_play_pause",
  "media_pip",
  "media_speed_up",
  "media_speed_down",
  "media_speed_reset",
  "media_toggle_loop",
  "capture_video_frame",
  "toggle_cinema_dim",
  "media_transform",
  "pick_image_url",
  "extract_all_images",
]);

const TRACKING_PARAM_PREFIXES = ["utm_", "hsa_", "mc_", "oly_", "vero_", "pk_", "mtm_", "_hs"];
const TRACKING_PARAMS = new Set([
  "fbclid", "gclid", "dclid", "gbraid", "wbraid", "msclkid", "twclid", "yclid",
  "igshid", "igsh", "si", "ref_src", "ref_url", "spm", "spm_id_from", "from_spmid",
  "vd_source", "share_source", "share_medium", "share_plat", "share_session_id",
  "share_tag", "share_times", "s_cid", "mkt_tok", "hsctatracking", "rb_clickid",
  "wickedid", "epik", "scid",
]);

function cleanTrackingUrl(rawUrl) {
  if (typeof rawUrl !== "string" || !rawUrl) return rawUrl || "";
  try {
    const parsed = new URL(rawUrl);
    if (parsed.protocol !== "http:" && parsed.protocol !== "https:") return rawUrl;
    let changed = false;
    for (const key of [...parsed.searchParams.keys()]) {
      const lower = key.toLowerCase();
      if (TRACKING_PARAMS.has(lower) || TRACKING_PARAM_PREFIXES.some((prefix) => lower.startsWith(prefix))) {
        parsed.searchParams.delete(key);
        changed = true;
      }
    }
    return changed ? parsed.toString() : rawUrl;
  } catch {
    return rawUrl;
  }
}

function autoScrollSpeed(value) {
  return ["slow", "medium", "fast"].includes(value) ? value : "medium";
}

function chainUsesSelection(chain) {
  return (chain?.actions || []).some(
    (action) =>
      SELECTION_CONTEXT_ACTIONS.has(action?.type) ||
      (typeof action?.text === "string" && action.text.includes("{selection}")) ||
      (typeof action?.url === "string" && action.url.includes("{selection}"))
  );
}

function requiresAi(type) {
  return typeof type === "string" && type.startsWith("ai_");
}

function chainUsesMedia(chain) {
  return (chain?.actions || []).some((action) => MEDIA_CONTEXT_ACTIONS.has(action?.type));
}

function chainMatchesUrl(chain, url) {
  if (!url) return false;
  if (chain?.autoRunPatterns && urlMatchesAny(url, chain.autoRunPatterns)) return true;
  return (chain?.actions || []).some(
    (action) => action?.type === "if_url_matches" && action.pattern && urlMatchesAny(url, action.pattern)
  );
}

function chainContextReasons(keys, chains, { url, hasSelection, hasMedia }, runHistory) {
  const recent = new Set(runHistory.map(entry => entry?.chainKey));
  const reasons = new Map();
  for (const key of keys) {
    const chain = chains[key];
    if (url && chainMatchesUrl(chain, url)) reasons.set(key, "url");
    else if (hasSelection && chainUsesSelection(chain)) reasons.set(key, "selection");
    else if (hasMedia && chainUsesMedia(chain)) reasons.set(key, "media");
    else if (recent.has(key)) reasons.set(key, "recent");
  }
  return reasons;
}

function normalizeSearchText(text) {
  return text.normalize("NFKD").toLowerCase()
    .replace(/(\p{Script=Latin})\p{M}+/gu, "$1").normalize("NFC");
}

// Template categories for filtering in the gallery
const TEMPLATE_CATEGORIES = {
  all: { icon: "bi-grid-fill", nameKey: "tmpl_cat_all", fallback: "全部模板" },
  ai: { icon: "bi-cpu-fill", nameKey: "tmpl_cat_ai", fallback: "AI 智能" },
  tabs: { icon: "bi-window-stack", nameKey: "tmpl_cat_tabs", fallback: "标签与内存" },
  reading: { icon: "bi-book-half", nameKey: "tmpl_cat_reading", fallback: "阅读与视听" },
  developer: { icon: "bi-code-slash", nameKey: "tmpl_cat_developer", fallback: "网页与开发" },
  privacy: { icon: "bi-shield-lock-fill", nameKey: "tmpl_cat_privacy", fallback: "隐私与清理" },
  workflow: { icon: "bi-lightning-charge-fill", nameKey: "tmpl_cat_workflow", fallback: "日常工作流" },
};

function searchTemplates(templates, query, translate) {
  const tokens = normalizeSearchText(query).match(/\S+/gu);
  if (!tokens) return templates;
  return templates.filter(tpl => {
    const category = TEMPLATE_CATEGORIES[tpl.category];
    const fields = [tpl.key, translate(category.nameKey, category.fallback)];
    for (const part of [tpl, tpl.companion]) {
      if (!part) continue;
      fields.push(translate(part.nameKey, part.fallback), translate(part.descKey, part.descFallback));
      for (const { type } of part.build()) {
        fields.push(type, translate("actionName_" + type, type));
      }
    }
    const text = normalizeSearchText(fields.join(" "));
    return tokens.every(token => text.includes(token));
  });
}

function findSuggestedTemplates(metas, tabContext = {}, query = "", tFn = null, rankedReasons = null) {
  const list = Array.isArray(metas) ? metas : [];
  const q = String(query || "").trim().toLowerCase();
  const labelOf = (key, fallback) => (tFn ? tFn(key, fallback) : fallback);

  if (q) {
    const matches = searchTemplates(list, q, labelOf).slice(0, 4);
    return { templates: matches, mode: matches.length ? "search" : "none" };
  }

  const coveredReasons = new Set(rankedReasons ? rankedReasons.values() : []);
  const wantedKeys = [];
  if (tabContext?.hasMedia && !coveredReasons.has("media")) {
    wantedKeys.push("mediaPip", "videoSpeedBoost");
  }
  if (tabContext?.hasSelection && !coveredReasons.has("selection")) {
    wantedKeys.push("noteClipper", "askAiSelection");
  }
  if (!wantedKeys.length) return { templates: [], mode: "none" };

  const seen = new Set();
  const templates = [];
  for (const key of wantedKeys) {
    if (seen.has(key)) continue;
    const meta = list.find((tpl) => tpl.key === key && !tpl.requiresAi);
    if (meta) {
      seen.add(key);
      templates.push(meta);
    }
    if (templates.length >= 2) break;
  }
  return { templates, mode: templates.length ? "context" : "none" };
}

function getOrderedChainKeys({ chains = {}, chainOrder }) {
  const order = Array.isArray(chainOrder) ? chainOrder : [];
  return [...new Set([...order, ...Object.keys(chains)])].filter(key => Object.hasOwn(chains, key));
}

function defaultShortcutTarget(config, order) {
  return config.chains[config.defaultChain] ? config.defaultChain : order?.[0];
}

function shortcutTarget(config, orderedKeys, n) {
  if (!Number.isInteger(n) || n < 1 || n > 9) return undefined;
  const command = `execute_chain_${n}`;
  if (Object.hasOwn(config.shortcutTargets || {}, command)) {
    const target = config.shortcutTargets[command];
    return typeof target === "string" && Object.hasOwn(config.chains, target) ? target : undefined;
  }
  const literal = `chain_${n}`;
  return config.chains[literal] ? literal : orderedKeys[n - 1];
}

function hotkeyChainCommandName(chainKey, orderedKeys, config, shortcuts) {
  const defaultCommand = "execute_default_chain";
  const isDefault = chainKey === defaultShortcutTarget(config, orderedKeys);
  if (isDefault && shortcuts.get(defaultCommand)) return defaultCommand;

  let bound = null;
  let unbound = null;
  for (let n = 1; n <= 9; n++) {
    const command = `execute_chain_${n}`;
    if (!shortcuts.has(command) || shortcutTarget(config, orderedKeys, n) !== chainKey) continue;
    const literal = chainKey === `chain_${n}`;
    if (shortcuts.get(command)) {
      if (literal) return command;
      bound ??= command;
    } else if (literal || !unbound) {
      unbound = command;
    }
  }
  return bound || (isDefault ? defaultCommand : unbound);
}

// 链的显示名 —— 右键菜单、侧边栏、设置页三处共用这一份。
//
// 链的 key 是 `chain_<时间戳>` 这种机器编号。名称缺失时（导入的旧配置、
// 手工改过的配置都可能没有 name）直接显示 key，用户看到的是
// 「chain_1760000000000」这种编号，根本认不出是哪条链。改成带序号的可读名。
//
// tFn 是调用方的 i18n 函数，签名 (key, fallback, args)：
//   • background 的 t()      —— args 传数组 [n]
//   • options / sidepanel     —— args 传标量 n
// 两者都能把 $1 替换掉，这里不再自己替换。
//
// 注意 $1 的坑：本仓库的 i18n 条目一律**不声明 placeholders**，所以必须把
// args 直接交给 t()；写成 substituteArgs(t(key)) 是无效的 —— getMessage 会先把
// 没有占位符声明的 $1 吞掉，等 substituteArgs 时串里已经没有 $1 了。
function chainDisplayNameWith(chain, chainKey, index, tFn) {
  const name = chain && typeof chain.name === "string" ? chain.name.trim() : "";
  if (name) return name;
  const n = Number.isInteger(index) && index >= 0 ? index + 1 : 1;
  return tFn ? tFn("label_unnamedChain", "未命名动作链 $1", n) : `未命名动作链 ${n}`;
}

function chainGroupName(chain) {
  return typeof chain?.groupName === "string" ? chain.groupName.trim() : "";
}

function createChainIndex(chains, order, t, actionLabel) {
  const keys = order.filter(key => chains[key]);
  const positions = new Map();
  const names = new Map();
  const searchFields = new Map();
  const incoming = new Set();
  const labels = new Map();
  for (const [key, chain] of Object.entries(chains)) {
    if (chain?.nextChainKey && chain.nextChainKey !== key) incoming.add(chain.nextChainKey);
  }
  order.forEach((key, i) => {
    const chain = chains[key];
    if (!chain || positions.has(key)) return;
    positions.set(key, i);
    const name = chainDisplayNameWith(chain, key, i, t);
    names.set(key, name);
    const terms = [name, chain.description, chainGroupName(chain)];
    for (const { type } of chain.actions || []) {
      if (!labels.has(type)) labels.set(type, actionLabel(type));
      terms.push(type, labels.get(type));
    }
    searchFields.set(key, normalizeSearchText(terms.join(" ")));
  });
  function search(query, config, shortcuts) {
    const tokens = normalizeSearchText(query).match(/\S+/gu);
    if (!tokens) return keys;
    const tests = tokens.map(token => {
      if (tokens.length > 1 && /^\d+$/.test(token)) {
        const numericPrefix = new RegExp(`(?:^|[^0-9])${token}`);
        return text => numericPrefix.test(text);
      }
      return text => text.includes(token);
    });
    const combination = tokens.join("");
    const targets = new Set();
    for (const [id, shortcut] of shortcuts || []) {
      const binding = shortcut.toLowerCase().replace(/\s/g, "");
      if (!binding.startsWith(combination)) continue;
      if (!combination.includes("+") && binding !== combination && !binding.startsWith(combination + "+")) continue;
      if (id === "execute_default_chain") targets.add(defaultShortcutTarget(config, keys));
      else if (id.startsWith("execute_chain_")) targets.add(shortcutTarget(config, keys, Number(id.slice(14))));
    }
    return keys.filter(key => targets.has(key) || tests.every(matches => matches(searchFields.get(key))));
  }
  return { keys, positions, names, incoming, search };
}

// 跨上下文共用的精选模板元数据、CSS 预设与动作构建器
// 被 options 模板库、sidepanel 快捷模板页与 background omnibox / 试跑引擎共同使用
// Allow status prefixes while rejecting negation across layout whitespace.
const EN_STOCK_STATUS = String.raw`\b(?<!\b(?:not|never|no\s+(?:longer|items?|units?))\s+(?:(?:currently|now|yet)\s+)*)(?<!n['’]t\s+(?:(?:currently|now|yet)\s+)*)(?:in\s+stock|available)\b(?!\s+(?:soon|later|next|in\s+\d))`;
const CJK_STOCK_STATUS = String.raw`(?<!(?:[没沒无無不未]|不再)(?:\s*有)?\s*)(?:有\s*[货貨]|[现現]\s*[货貨])(?!\s*(?:提醒|通知|[暂暫]缺))`;
const PAGE_WATCH_DEFAULT_PATTERN = `/(?:${EN_STOCK_STATUS}|${CJK_STOCK_STATUS})/i`;

// Shared CSS snippets used by both built-in templates and the inject_css editor presets.
const ARTICLE_SELECTOR = "article, main:not(:has(article)), [role=main]:not(:has(article))";

const CSS_PRESET_SNIPPETS = {
  reader: "aside, nav, footer, [class*='sidebar'], [id*='sidebar'] { display: none !important; }\nmain, article { max-width: 780px !important; margin-inline: auto !important; font-size: 18px !important; line-height: 1.75 !important; }",
  overlay: "html, body { overflow: auto !important; }\n[class*='backdrop'], [class*='paywall'], [class*='login-modal'], [class*='signup-modal'], [role='dialog'][aria-modal='true'] { display: none !important; }",
  hideSticky: "header, [style*='position: fixed'], [style*='position: sticky'] { position: static !important; }",
  grayscale: "html { filter: grayscale(100%) !important; }",
  largeText: "body { font-size: 18px !important; line-height: 1.8 !important; }",
  warmNight: "html::after { content: \"\" !important; position: fixed !important; inset: 0 !important; background: rgba(255, 178, 82, 0.22) !important; mix-blend-mode: multiply !important; pointer-events: none !important; z-index: 2147483646 !important; }",
  unhookYoutube: "ytd-browse[page-subtype='home'] #contents, #related, #comments, ytd-reel-shelf-renderer, ytd-merch-shelf-renderer { display: none !important; }",
  pesticide: "* { outline: 1px solid rgba(59, 130, 246, 0.35) !important; }\nsection, article, main, header, footer, nav, aside { outline: 1px solid rgba(239, 68, 68, 0.55) !important; }",
};

// Legacy actions receive deterministic IDs until the editor saves them.
function ensureCssStepIds(actions) {
  const cssSteps = actions.filter((action) => action?.type === "inject_css");
  const used = new Set(cssSteps.map((action) => action.cssStepId));
  const seen = new Set();
  for (const [index, action] of cssSteps.entries()) {
    let id = action.cssStepId;
    if (typeof id !== "string" || !id || seen.has(id)) {
      id = `step-${index + 1}`;
      while (used.has(id)) id += "-";
      action.cssStepId = id;
      used.add(id);
    }
    seen.add(id);
  }
}

const CHAIN_TEMPLATES_METAS = [
  // --- 标签与内存 (tabs) ---
  {
    key: "tabHibernateClean",
    category: "tabs",
    nameKey: "tmpl_tabHibernateClean",
    fallback: "内存暴降与标签整理",
    descKey: "tmpl_tabHibernateClean_desc",
    descFallback: "关闭重复标签，休眠冻结非活跃标签释放内存，并按域名分组折叠",
    icon: "bi-battery-charging",
    actionCount: 4,
    build: () => [
      { type: "close_duplicate_tabs", delay: 0 },
      { type: "discard_other_tabs", delay: 300 },
      { type: "group_tabs_by_domain", delay: 300 },
      { type: "collapse_all_groups", delay: 200 },
    ],
  },
  {
    key: "researchArchiveClean",
    category: "tabs",
    nameKey: "tmpl_researchArchiveClean",
    fallback: "调研清场与批量书签归档",
    descKey: "tmpl_researchArchiveClean_desc",
    descFallback: "将当前窗口不重复网页归档为书签夹，确认后仅关闭已归档的其他标签页",
    icon: "bi-archive",
    actionCount: 3,
    build: (tFn) => [
      { type: "bookmark_all_tabs", delay: 0, archiveForClose: true },
      { type: "confirm", delay: 200, privateConfirm: true, text: tFn ? tFn("tmpl_researchArchiveClean_confirm", "Close only the tabs that were bookmarked?") : "Close only the tabs that were bookmarked?" },
      { type: "close_other_tabs", delay: 100, onlyArchived: true },
    ],
  },
  {
    key: "exportAllTabsMarkdown",
    category: "tabs",
    nameKey: "tmpl_exportAllTabsMarkdown",
    fallback: "复制全部标签页为 Markdown",
    descKey: "tmpl_exportAllTabsMarkdown_desc",
    descFallback: "将当前窗口的标签网址去重后导出为 Markdown 列表",
    icon: "bi-list-check",
    actionCount: 1,
    build: () => [{ type: "copy_all_tabs", delay: 0, format: "markdown", deduplicate: true }],
  },
  {
    key: "keepAudibleOnly",
    category: "tabs",
    nameKey: "tmpl_keepAudibleOnly",
    fallback: "只保留正在发声",
    descKey: "tmpl_keepAudibleOnly_desc",
    descFallback: "静音当前窗口里除正在播放声音以外的所有标签页，并切到该标签",
    icon: "bi-volume-down",
    actionCount: 2,
    build: () => [
      { type: "mute_other_tabs", delay: 0 },
      { type: "goto_audible_tab", delay: 200 },
    ],
  },
  {
    key: "safeCloseOthers",
    category: "tabs",
    nameKey: "tmpl_safeCloseOthers",
    fallback: "安全关闭其他标签页",
    descKey: "tmpl_safeCloseOthers_desc",
    descFallback: "弹窗安全二次确认，防止误触关闭其他所有标签页",
    icon: "bi-shield-check",
    actionCount: 2,
    build: (tFn) => [
      { type: "confirm", delay: 0, text: tFn ? tFn("tmpl_safeCloseOthers_ask", "确定要关闭其他所有标签页吗？") : "确定要关闭其他所有标签页吗？" },
      { type: "close_other_tabs", delay: 0 },
    ],
  },
  {
    key: "splitScreenTabs",
    helpAction: "tile_window",
    category: "tabs",
    nameKey: "tmpl_splitScreenTabs",
    fallback: "左右分屏对照浏览",
    descKey: "tmpl_splitScreenTabs_desc",
    descFallback: "将当前窗口贴靠左半屏，再把当前标签拆到独立新窗口并贴靠右半屏（替代 Dualless / Tab Resize）",
    icon: "bi-layout-split",
    actionCount: 3,
    build: () => [
      { type: "tile_window", delay: 0, position: "left" },
      { type: "move_tab_to_new_window", delay: 150 },
      { type: "tile_window", delay: 200, position: "right" },
    ],
  },

  // --- 阅读与视听 (reading) ---
  {
    key: "mediaPip",
    helpAction: "media_pip",
    category: "reading",
    nameKey: "tmpl_mediaPip",
    fallback: "视频画中画",
    descKey: "tmpl_mediaPip_desc",
    descFallback: "确保页面视频开始播放并切入悬浮画中画小窗，再次运行退出",
    icon: "bi-pip",
    actionCount: 2,
    build: () => [
      { type: "media_play", delay: 0 },
      { type: "media_pip", delay: 150 },
    ],
  },
  {
    key: "videoSpeedBoost",
    category: "reading",
    nameKey: "tmpl_videoSpeedBoost",
    fallback: "视频 1.5x 速看",
    descKey: "tmpl_videoSpeedBoost_desc",
    descFallback: "确保视频开始播放并连续加速两次（+0.5x），不改变原页面配色",
    icon: "bi-fast-forward-circle",
    actionCount: 3,
    build: () => [
      { type: "media_play", delay: 0 },
      { type: "media_speed_up", delay: 150 },
      { type: "media_speed_up", delay: 150 },
    ],
  },
  {
    key: "zenReaderCss",
    category: "reading",
    nameKey: "tmpl_zenReaderCss",
    fallback: "极简正文阅读样式（CSS 注入）",
    descKey: "tmpl_zenReaderCss_desc",
    descFallback: "注入自定义阅读样式隐藏侧边栏与页脚并加宽排版，再次运行可一键还原",
    icon: "bi-magic",
    actionCount: 1,
    build: () => [{ type: "inject_css", delay: 0, css: CSS_PRESET_SNIPPETS.reader }],
  },
  {
    key: "removeOverlay",
    category: "reading",
    nameKey: "tmpl_removeOverlay",
    fallback: "移除遮罩与解除滚动锁",
    descKey: "tmpl_removeOverlay_desc",
    descFallback: "恢复页面滚动并隐藏常见全屏弹窗遮罩，再次运行即可还原",
    icon: "bi-layers-half",
    actionCount: 1,
    build: () => [{ type: "inject_css", delay: 0, css: CSS_PRESET_SNIPPETS.overlay }],
  },
  {
    key: "pureReader",
    category: "reading",
    nameKey: "tmpl_pureReader",
    fallback: "省流无图模式",
    descKey: "tmpl_pureReader_desc",
    descFallback: "切换当前网站图片加载权限并立即刷新，再次运行恢复图片",
    icon: "bi-file-earmark-font",
    actionCount: 2,
    build: () => [
      { type: "toggle_site_images", delay: 0 },
      { type: "reload_page", delay: 200 },
    ],
  },
  {
    key: "pageOutline",
    category: "reading",
    nameKey: "tmpl_pageOutline",
    fallback: "复制网页大纲",
    descKey: "tmpl_pageOutline_desc",
    descFallback: "提取一至三级标题，连同页名和链接复制。",
    icon: "bi-list-check",
    actionCount: 2,
    build: () => [
      { type: "extract_selector", delay: 0, selector: "h1, h2, h3", noCopy: true },
      { type: "copy_text", delay: 0, text: "# {title}\n{url}\n\n{output}" },
    ],
  },
  {
    key: "readArticle",
    category: "reading",
    nameKey: "tmpl_readArticle",
    fallback: "朗读文章正文",
    descKey: "tmpl_readArticle_desc",
    descFallback: "提取文章或主内容区文字并朗读，最多一万字。",
    icon: "bi-soundwave",
    actionCount: 2,
    build: () => [
      { type: "extract_selector", delay: 0, selector: ARTICLE_SELECTOR, noCopy: true },
      { type: "speak_text", delay: 0, text: "{output}" },
    ],
  },
  {
    key: "smartTranslate",
    category: "reading",
    nameKey: "tmpl_smartTranslate",
    fallback: "划词或整页谷歌翻译（双模）",
    descKey: "tmpl_smartTranslate_desc",
    descFallback: "有选中文字就用 Google 翻译选区，未选中则自动翻译整页，无需本地 AI（替代 Google Translate）",
    icon: "bi-translate",
    actionCount: 2,
    companion: {
      nameKey: "tmpl_smartTranslate_else",
      fallback: "整页谷歌翻译（分支）",
      descKey: "tmpl_smartTranslate_else_desc",
      descFallback: "由双模翻译在未选中文字时触发：在新标签页打开当前网页的完整翻译版",
      build: () => [{ type: "translate_page", delay: 0, targetLang: "auto" }],
    },
    build: (tFn, companionKey) => [
      { type: "if_has_selection", delay: 0, elseChainKey: companionKey || "@companion" },
      { type: "open_url", delay: 100, url: "https://translate.google.com/?sl=auto&text={output}&op=translate", openIn: "new" },
    ],
  },
  {
    key: "cleanPdfExport",
    category: "reading",
    nameKey: "tmpl_cleanPdfExport",
    fallback: "纯净网页打印与导出 PDF",
    descKey: "tmpl_cleanPdfExport_desc",
    descFallback: "先隐藏侧边栏、导航和页脚，再直接唤起打印 / 另存为 PDF 对话框（替代 Print Friendly & PDF）",
    icon: "bi-printer",
    actionCount: 3,
    build: () => [
      {
        type: "inject_css",
        delay: 0,
        css: "aside, nav, footer, header, [class*='sidebar'], [id*='sidebar'], [class*='cookie'], [class*='banner'] { display: none !important; }\nmain, article { max-width: 100% !important; margin: 0 auto !important; }",
      },
      { type: "wait", delay: 150 },
      { type: "print_page", delay: 0 },
    ],
  },
  {
    key: "grayscaleFocus",
    category: "reading",
    nameKey: "tmpl_grayscaleFocus",
    fallback: "灰度降噪防沉迷",
    descKey: "tmpl_grayscaleFocus_desc",
    descFallback: "一键将网页转为黑白灰度降低视觉刺激，再次运行恢复彩色，适合配网址自动运行（替代 Grayscale the Web）",
    icon: "bi-circle-half",
    actionCount: 1,
    build: () => [{ type: "inject_css", delay: 0, css: CSS_PRESET_SNIPPETS.grayscale }],
  },
  {
    key: "killStickyBar",
    category: "reading",
    nameKey: "tmpl_killStickyBar",
    fallback: "移除吸顶导航与悬浮栏",
    descKey: "tmpl_killStickyBar_desc",
    descFallback: "取消页面顶部固定或吸顶悬浮栏遮挡，再次运行还原（替代 Kill Sticky Headers）",
    icon: "bi-window-dash",
    actionCount: 1,
    build: () => [{ type: "inject_css", delay: 0, css: CSS_PRESET_SNIPPETS.hideSticky }],
  },
  {
    key: "multiHighlight",
    helpAction: "highlight_text",
    category: "reading",
    nameKey: "tmpl_multiHighlight",
    fallback: "网页关键词多色高亮",
    descKey: "tmpl_multiHighlight_desc",
    descFallback: "弹窗输入多个逗号分隔的关键词并在页内分色标亮，留空或重复输入即可清除（替代 Multi-Highlight）",
    icon: "bi-highlighter",
    actionCount: 2,
    build: (tFn) => [
      { type: "prompt_input", delay: 0, text: tFn ? tFn("tmpl_multiHighlight_ask", "Keywords to highlight (comma-separated, empty to clear):") : "Keywords to highlight (comma-separated, empty to clear):", defaultValue: "" },
      { type: "highlight_text", delay: 0, text: "{output}" },
    ],
  },
  {
    key: "warmNightFilter",
    category: "reading",
    nameKey: "tmpl_warmNightFilter",
    fallback: "暖色护眼防蓝光滤镜",
    descKey: "tmpl_warmNightFilter_desc",
    descFallback: "为页面叠加柔和暖琥珀色护眼滤镜，不反色不破坏图片配色，再次运行关闭（替代 Screen Shader / Night Shift）",
    icon: "bi-brightness-alt-low",
    actionCount: 1,
    build: () => [{ type: "inject_css", delay: 0, css: CSS_PRESET_SNIPPETS.warmNight }],
  },
  {
    key: "unhookYoutube",
    category: "reading",
    nameKey: "tmpl_unhookYoutube",
    fallback: "YouTube 极简专注（隐藏推荐）",
    descKey: "tmpl_unhookYoutube_desc",
    descFallback: "隐藏 YouTube 首页信息流、右侧相关推荐、Shorts 与评论区，再次运行还原（替代 Unhook）",
    icon: "bi-play-btn",
    actionCount: 1,
    build: () => [{ type: "inject_css", delay: 0, css: CSS_PRESET_SNIPPETS.unhookYoutube }],
  },
  {
    key: "lookupDictionary",
    category: "reading",
    nameKey: "tmpl_lookupDictionary",
    fallback: "划词查权威词典",
    descKey: "tmpl_lookupDictionary_desc",
    descFallback: "确认已选中单词后，在新标签打开剑桥词典查看释义、音标与例句（替代 Google Dictionary）",
    icon: "bi-book",
    actionCount: 2,
    build: () => [
      { type: "if_has_selection", delay: 0 },
      { type: "open_url", delay: 100, url: "https://dictionary.cambridge.org/search/direct/?datasetsearch=english&q={output}", openIn: "new" },
    ],
  },

  // --- 日常工作流 (workflow) ---
  {
    key: "downloadFiles",
    helpAction: "batch_download",
    category: "workflow",
    nameKey: "tmpl_downloadFiles",
    fallback: "批量下载网页文件",
    descKey: "tmpl_downloadFiles_desc",
    descFallback: "使用 Chrome 批量下载本页的 PDF、图片、压缩包等文件。可切换常用类型或自定义扩展名。",
    icon: "bi-file-earmark-arrow-down",
    actionCount: 2,
    build: () => [
      { type: "extract_file_links", delay: 0 },
      { type: "batch_download", defaultValue: "pdf", delay: 0 },
    ],
  },
  {
    key: "cleanShareLink",
    category: "workflow",
    nameKey: "tmpl_cleanShareLink",
    fallback: "净化追踪参数并复制链接",
    descKey: "tmpl_cleanShareLink_desc",
    descFallback: "自动移除 utm_*、fbclid、spm 等追踪参数后，复制干净的 Markdown 链接",
    icon: "bi-link-45deg",
    actionCount: 1,
    build: () => [{ type: "copy_as_markdown", delay: 0, stripTracking: true }],
  },
  {
    key: "webArchiveSnapshot",
    category: "workflow",
    nameKey: "tmpl_webArchiveSnapshot",
    fallback: "查看网页历史快照",
    descKey: "tmpl_webArchiveSnapshot_desc",
    descFallback: "在新标签页打开当前网址的 Wayback Machine 历史存档，应对死链或改版",
    icon: "bi-clock-history",
    actionCount: 1,
    build: () => [
      { type: "open_url", delay: 0, url: "https://web.archive.org/web/*/{url}", openIn: "new" },
    ],
  },
  {
    key: "askAiSelection",
    category: "workflow",
    nameKey: "tmpl_askAiSelection",
    fallback: "划词一键问 AI（条件分支）",
    descKey: "tmpl_askAiSelection_desc",
    descFallback: "有选中文字就打开 Perplexity 追问（无需本地模型）；未选中则提示先划词",
    icon: "bi-chat-dots",
    actionCount: 2,
    companion: {
      nameKey: "tmpl_askAiSelection_else",
      fallback: "提示先划词（分支）",
      descKey: "tmpl_askAiSelection_else_desc",
      descFallback: "由条件动作在不满足时触发：提示用户先选中要提问的文字",
      build: (tFn) => [
        { type: "show_notification", delay: 0, text: tFn ? tFn("tmpl_askAiSelection_elseMsg", "请先在页面上选中要提问的文字") : "请先在页面上选中要提问的文字" },
      ],
    },
    build: (tFn, companionKey) => [
      { type: "if_has_selection", delay: 0, elseChainKey: companionKey || "@companion" },
      { type: "open_url", delay: 100, url: "https://www.perplexity.ai/search?q={output}", openIn: "new" },
    ],
  },
  {
    key: "noteClipper",
    category: "workflow",
    nameKey: "tmpl_noteClipper",
    fallback: "双链笔记摘录卡片",
    descKey: "tmpl_noteClipper_desc",
    descFallback: "确认已选中文字后，将摘录与来源标题、网址、日期排版写入剪贴板，并加入阅读清单",
    icon: "bi-journal-bookmark",
    actionCount: 3,
    build: () => [
      { type: "if_has_selection", delay: 0 },
      { type: "copy_text", delay: 0, text: "> {output}\n\n— [{title}]({url}) ({date})" },
      { type: "read_later", delay: 100 },
    ],
  },
  {
    key: "bossKey",
    category: "workflow",
    nameKey: "tmpl_bossKey",
    fallback: "开会静音救急（老板键）",
    descKey: "tmpl_bossKey_desc",
    descFallback: "一键静音当前窗口所有标签页并最小化窗口，适合开会或临时离席",
    icon: "bi-eye-slash",
    actionCount: 2,
    build: () => [
      { type: "mute_all_tabs", delay: 0 },
      { type: "minimize_window", delay: 100 },
    ],
  },
  {
    key: "archivePageAndReveal",
    category: "workflow",
    nameKey: "tmpl_archivePageAndReveal",
    fallback: "整页存档并打开下载目录",
    descKey: "tmpl_archivePageAndReveal_desc",
    descFallback: "把当前页面连同图片样式打包成一个 .mhtml 单文件存档，并立刻打开下载目录",
    icon: "bi-file-earmark-zip",
    actionCount: 2,
    build: () => [
      { type: "save_page_mhtml", delay: 0 },
      { type: "show_downloads_folder", delay: 800 },
    ],
  },
  {
    key: "promptMultiSearch",
    category: "workflow",
    nameKey: "tmpl_promptMultiSearch",
    fallback: "弹窗输入多站并行搜索",
    descKey: "tmpl_promptMultiSearch_desc",
    descFallback: "弹出输入框接收关键词，自动在新标签同时打开 Google 与 GitHub 搜索结果",
    icon: "bi-search-heart",
    actionCount: 3,
    build: (tFn) => [
      { type: "prompt_input", delay: 0, text: tFn ? tFn("tmpl_promptMultiSearch_ask", "Search keyword:") : "Search keyword:", defaultValue: "", outputVar: "searchQuery" },
      { type: "open_url", delay: 150, url: "https://www.google.com/search?q={searchQuery}", openIn: "new" },
      { type: "open_url", delay: 150, url: "https://github.com/search?q={searchQuery}", openIn: "new" },
    ],
  },
  {
    key: "workflowCleanWorkspace",
    category: "workflow",
    nameKey: "tmpl_workflowCleanWorkspace",
    fallback: "独占任务专注沙盒",
    descKey: "tmpl_workflowCleanWorkspace_desc",
    descFallback: "先冻结休眠原窗口其余标签释放内存，再将当前标签页移至全新独立窗口并最大化",
    icon: "bi-window-stack",
    actionCount: 3,
    build: () => [
      { type: "discard_other_tabs", delay: 0 },
      { type: "move_tab_to_new_window", delay: 200 },
      { type: "maximize_window", delay: 200 },
    ],
  },
  {
    key: "clipArticleMarkdown",
    category: "workflow",
    nameKey: "tmpl_clipArticleMarkdown",
    fallback: "文章转 Markdown 离线剪藏",
    descKey: "tmpl_clipArticleMarkdown_desc",
    descFallback: "离线把正文标题、链接、代码块和表格转为干净 Markdown 并附来源日期复制（替代 MarkDownload / Web Clipper）",
    icon: "bi-markdown",
    actionCount: 2,
    build: () => [
      { type: "extract_selector", delay: 0, selector: ARTICLE_SELECTOR, format: "markdown", noCopy: true },
      { type: "copy_text", delay: 0, text: "# {title}\n\n> {url} ({date})\n\n{output}" },
    ],
  },
  {
    key: "pageQrCode",
    helpAction: "show_qrcode",
    category: "workflow",
    nameKey: "tmpl_pageQrCode",
    fallback: "网页二维码传手机",
    descKey: "tmpl_pageQrCode_desc",
    descFallback: "净化追踪参数后在本地直接弹出当前网页二维码，扫码传手机且不经过任何第三方服务器（替代 QR Code Extension）",
    icon: "bi-qr-code",
    actionCount: 1,
    build: () => [{ type: "show_qrcode", delay: 0, text: "", stripTracking: true }],
  },
  {
    key: "siteBlockerGuard",
    category: "workflow",
    nameKey: "tmpl_siteBlockerGuard",
    fallback: "摸鱼网站拦路虎",
    descKey: "tmpl_siteBlockerGuard_desc",
    descFallback: "配合网址自动运行绑定分心站点：打开时弹出冷静确认，点取消立即关闭标签（替代 BlockSite / StayFocusd）",
    icon: "bi-sign-stop",
    actionCount: 1,
    companion: {
      nameKey: "tmpl_siteBlockerGuard_else",
      fallback: "立即关闭分心标签（分支）",
      descKey: "tmpl_siteBlockerGuard_else_desc",
      descFallback: "由摸鱼网站拦路虎在取消访问时触发：立即关闭当前标签页",
      build: () => [{ type: "close_tab", delay: 0 }],
    },
    build: (tFn, companionKey) => [
      {
        type: "confirm",
        delay: 0,
        privateConfirm: true,
        text: tFn ? tFn("tmpl_siteBlockerGuard_ask", "Focus time — keep this site open? Cancel to close this tab.") : "Focus time — keep this site open? Cancel to close this tab.",
        elseChainKey: companionKey || "@companion",
      },
    ],
  },
  {
    key: "pomodoroTimer",
    category: "workflow",
    nameKey: "tmpl_pomodoroTimer",
    fallback: "番茄钟倒计时语音提醒",
    descKey: "tmpl_pomodoroTimer_desc",
    descFallback: "添加后可设 1500 秒一次性倒计时或每 20 分钟定时循环，到点弹出系统通知并语音提醒休息（替代 Marinara / Tomato Clock）",
    icon: "bi-stopwatch",
    actionCount: 2,
    build: (tFn) => [
      { type: "show_notification", delay: 0, text: tFn ? tFn("tmpl_pomodoroTimer_msg", "Pomodoro finished! Take a 5-minute break.") : "Pomodoro finished! Take a 5-minute break." },
      { type: "speak_text", delay: 100, text: tFn ? tFn("tmpl_pomodoroTimer_msg", "Pomodoro finished! Take a 5-minute break.") : "Pomodoro finished! Take a 5-minute break.", lang: "auto", rate: 1.0 },
    ],
  },
  {
    key: "communityDiscussions",
    category: "workflow",
    nameKey: "tmpl_communityDiscussions",
    fallback: "一键看 HN 与 Reddit 讨论",
    descKey: "tmpl_communityDiscussions_desc",
    descFallback: "按当前网页标题同时在 Hacker News 与 Reddit 搜索社区讨论帖（替代 Reddit Check / HN Discussions）",
    icon: "bi-chat-square-text",
    actionCount: 3,
    build: () => [
      { type: "copy_title", delay: 0, outputVar: "pageTitle", noCopy: true },
      { type: "open_url", delay: 100, url: "https://hn.algolia.com/?q={pageTitle}", openIn: "new" },
      { type: "open_url", delay: 150, url: "https://www.reddit.com/search/?q={pageTitle}", openIn: "new" },
    ],
  },
  {
    key: "copyTextFragmentLink",
    helpAction: "copy_text_fragment",
    category: "workflow",
    nameKey: "tmpl_copyTextFragmentLink",
    fallback: "复制划选高亮定位链接",
    descKey: "tmpl_copyTextFragmentLink_desc",
    descFallback: "净化追踪参数并生成带 #:~:text= 锚点的分享链接，打开直接滚动高亮到所选句段（替代 Link to Text Fragment）",
    icon: "bi-bookmark-check",
    actionCount: 1,
    build: () => [{ type: "copy_text_fragment", delay: 0, stripTracking: true }],
  },
  {
    key: "scholarSelectionSearch",
    category: "workflow",
    nameKey: "tmpl_scholarSelectionSearch",
    fallback: "划词查 Google 学术论文",
    descKey: "tmpl_scholarSelectionSearch_desc",
    descFallback: "确认已选中标题或术语后，在新标签打开 Google Scholar 检索论文与引用（替代 Google Scholar Button）",
    icon: "bi-mortarboard",
    actionCount: 2,
    build: () => [
      { type: "if_has_selection", delay: 0 },
      { type: "open_url", delay: 100, url: "https://scholar.google.com/scholar?q={output}", openIn: "new" },
    ],
  },
  {
    key: "searchCurrentSite",
    category: "workflow",
    nameKey: "tmpl_searchCurrentSite",
    fallback: "当前网站精准站内搜索",
    descKey: "tmpl_searchCurrentSite_desc",
    descFallback: "弹窗输入关键词后，用 Google site: 语法在当前网站域名内精准检索（替代 Search the Current Site）",
    icon: "bi-search",
    actionCount: 2,
    build: (tFn) => [
      { type: "prompt_input", delay: 0, text: tFn ? tFn("tmpl_searchCurrentSite_ask", "Search inside this site:") : "Search inside this site:", defaultValue: "" },
      { type: "open_url", delay: 100, url: "https://www.google.com/search?q=site:{host}+{output}", openIn: "new" },
    ],
  },
  {
    key: "reverseImageSearch",
    helpAction: "pick_image_url",
    category: "workflow",
    nameKey: "tmpl_reverseImageSearch",
    fallback: "点选网页图片以图搜图",
    descKey: "tmpl_reverseImageSearch_desc",
    descFallback: "点选页面任意图片提取原图链接，直接打开 Google Lens 搜同款或查出处（替代 Search by Image）",
    icon: "bi-image-alt",
    actionCount: 2,
    build: () => [
      { type: "pick_image_url", delay: 0, noCopy: true },
      { type: "open_url", delay: 100, url: "https://lens.google.com/uploadbyurl?url={output}", openIn: "new" },
    ],
  },

  // --- 网页与开发 (developer) ---
  {
    key: "workflowDevClean",
    category: "developer",
    nameKey: "tmpl_workflowDevClean",
    fallback: "前端开发极速重置流水线",
    descKey: "tmpl_workflowDevClean_desc",
    descFallback: "一键清除当前站点缓存、Cookie 与本地存储并强制硬刷新，不影响其他网站缓存",
    icon: "bi-arrow-clockwise",
    actionCount: 2,
    build: () => [
      { type: "clear_site_data", delay: 0 },
      { type: "reload_page", delay: 200, bypassCache: true },
    ],
  },
  {
    key: "bugReport",
    category: "developer",
    nameKey: "tmpl_bugReport",
    fallback: "截图并复制问题信息",
    descKey: "tmpl_bugReport_desc",
    descFallback: "保存可见区域截图，复制页名、网址、时间和选中文字。",
    icon: "bi-camera",
    actionCount: 2,
    build: () => [
      { type: "capture_screenshot", delay: 0 },
      { type: "copy_text", delay: 0, text: "{title}\n{url}\n{date} {time}\n\n{selection}" },
    ],
  },
  {
    key: "extractMedia",
    category: "developer",
    nameKey: "tmpl_extractMedia",
    fallback: "页面链接与图片提取",
    descKey: "tmpl_extractMedia_desc",
    descFallback: "从当前页面一键解析并提取全部媒体图片与链接清单",
    icon: "bi-file-earmark-arrow-down",
    actionCount: 3,
    build: () => [
      { type: "extract_all_images", delay: 0, outputVar: "images", noCopy: true },
      { type: "extract_all_links", delay: 300, outputVar: "links", noCopy: true },
      { type: "copy_text", delay: 200, text: "## Images\n{images}\n\n## Links\n{links}" },
    ],
  },
  {
    key: "pageWatchMonitor",
    category: "developer",
    nameKey: "tmpl_pageWatchMonitor",
    fallback: "页面状态刷新盯盘播报",
    descKey: "tmpl_pageWatchMonitor_desc",
    descFallback: "刷新等待页面加载并提取指定区域文本，命中关键词后自动语音播报提醒",
    icon: "bi-broadcast",
    actionCount: 5,
    build: (tFn) => [
      { type: "reload_page", delay: 0 },
      { type: "wait_for_navigation", delay: 200, timeoutMs: 12000 },
      { type: "extract_selector", delay: 200, selector: "main, article, body", noCopy: true },
      { type: "if_output_matches", delay: 100, pattern: PAGE_WATCH_DEFAULT_PATTERN },
      { type: "speak_text", delay: 100, text: tFn ? tFn("tmpl_pageWatchMonitor_alert", "{title}：已检测到关注内容更新") : "{title}：已检测到关注内容更新", lang: "auto", rate: 1.0 },
    ],
  },
  {
    key: "fullPageScreenshot",
    helpAction: "capture_screenshot",
    category: "developer",
    nameKey: "tmpl_fullPageScreenshot",
    fallback: "整页长截图",
    descKey: "tmpl_fullPageScreenshot_desc",
    descFallback: "自动滚动隐藏吸顶栏并拼接整页 PNG 长图保存到下载目录（替代 GoFullPage）",
    icon: "bi-aspect-ratio",
    actionCount: 1,
    build: () => [{ type: "capture_screenshot", delay: 0, fullPage: true }],
  },
  {
    key: "autoRefreshWatch",
    category: "developer",
    nameKey: "tmpl_autoRefreshWatch",
    fallback: "网页定时自动刷新",
    descKey: "tmpl_autoRefreshWatch_desc",
    descFallback: "先校验目标网址再刷新，添加后设置每 N 分钟定时触发即可防误刷其他标签（替代 Easy Auto Refresh）",
    icon: "bi-arrow-repeat",
    actionCount: 2,
    build: () => [
      { type: "if_url_matches", delay: 0, pattern: "http" },
      { type: "reload_page", delay: 0 },
    ],
  },
  {
    key: "extractPageTables",
    category: "developer",
    nameKey: "tmpl_extractPageTables",
    fallback: "提取网页表格为 Markdown",
    descKey: "tmpl_extractPageTables_desc",
    descFallback: "提取当前页面中的 HTML 表格并转换为标准 Markdown 表格复制（替代 Table Capture）",
    icon: "bi-table",
    actionCount: 2,
    build: () => [
      { type: "extract_selector", delay: 0, selector: "table", format: "markdown", noCopy: true },
      { type: "copy_text", delay: 0, text: "# {title}\n{url}\n\n{output}" },
    ],
  },
  {
    key: "quickFormFiller",
    category: "developer",
    nameKey: "tmpl_quickFormFiller",
    fallback: "开发测试表单一键填充",
    descKey: "tmpl_quickFormFiller_desc",
    descFallback: "仅在本地测试环境填入带日期与时间的测试邮箱和姓名，可按需增改选择器（替代 Fake Filler）",
    icon: "bi-input-cursor-text",
    actionCount: 3,
    build: () => [
      { type: "if_url_matches", delay: 0, pattern: "localhost, 127.0.0.1" },
      { type: "fill_input", delay: 0, selector: "input[type=email], input[name*=email]", text: "test+{date}@example.com" },
      { type: "fill_input", delay: 100, selector: "input[type=text], input[name*=name]", text: "Test User {time}" },
    ],
  },
  {
    key: "pageSpeedAudit",
    category: "developer",
    nameKey: "tmpl_pageSpeedAudit",
    fallback: "一键测速网页性能（PageSpeed）",
    descKey: "tmpl_pageSpeedAudit_desc",
    descFallback: "在新标签页用 Google PageSpeed Insights 检测当前网址的 Lighthouse 性能与核心指标（替代 PageSpeed / Lighthouse 扩展）",
    icon: "bi-speedometer2",
    actionCount: 1,
    build: () => [
      { type: "open_url", delay: 0, url: "https://pagespeed.web.dev/analysis?url={url}", openIn: "new" },
    ],
  },
  {
    key: "pesticideLayout",
    category: "developer",
    nameKey: "tmpl_pesticideLayout",
    fallback: "CSS 盒模型轮廓调试",
    descKey: "tmpl_pesticideLayout_desc",
    descFallback: "为页面元素绘制浅蓝/红色布局轮廓线，快速排查盒模型对齐与横向溢出，再次运行关闭（替代 Pesticide）",
    icon: "bi-bounding-box",
    actionCount: 1,
    build: () => [{ type: "inject_css", delay: 0, css: CSS_PRESET_SNIPPETS.pesticide }],
  },
  {
    key: "mobileViewportResize",
    helpAction: "resize_window",
    category: "developer",
    nameKey: "tmpl_mobileViewportResize",
    fallback: "切换手机响应式视口（375×812）",
    descKey: "tmpl_mobileViewportResize_desc",
    descFallback: "一键将当前窗口调整为 375×812 移动端尺寸，编辑器内可切换平板/笔记本/桌面预设（替代 Window Resizer）",
    icon: "bi-phone",
    actionCount: 1,
    build: () => [{ type: "resize_window", delay: 0, width: 375, height: 812 }],
  },
  {
    key: "whoisDomainLookup",
    category: "developer",
    nameKey: "tmpl_whoisDomainLookup",
    fallback: "一键查域名 WHOIS 信息",
    descKey: "tmpl_whoisDomainLookup_desc",
    descFallback: "在新标签页查询当前网站域名的 WHOIS 注册信息、到期日与 DNS 记录（替代 WHOIS Lookup）",
    icon: "bi-globe2",
    actionCount: 1,
    build: () => [{ type: "open_url", delay: 0, url: "https://who.is/whois/{host}", openIn: "new" }],
  },

  // --- 隐私与清理 (privacy) ---
  {
    key: "siteScriptShield",
    category: "privacy",
    nameKey: "tmpl_siteScriptShield",
    fallback: "当前站点脚本防护",
    descKey: "tmpl_siteScriptShield_desc",
    descFallback: "一键关闭当前站点的 JavaScript 并刷新页面，再次运行恢复",
    icon: "bi-shield-slash",
    actionCount: 2,
    build: () => [
      { type: "toggle_site_javascript", delay: 0 },
      { type: "reload_page", delay: 200 },
    ],
  },
  {
    key: "incognitoHandoff",
    category: "privacy",
    nameKey: "tmpl_incognitoHandoff",
    fallback: "无痕隐身交接与痕迹抹除",
    descKey: "tmpl_incognitoHandoff_desc",
    descFallback: "在无痕窗口中无缝继续浏览当前网页，关闭原标签并从历史记录中彻底抹除访问足迹",
    icon: "bi-incognito",
    actionCount: 3,
    build: () => [
      { type: "open_incognito_window", delay: 0, openCurrentUrl: true },
      { type: "delete_url_from_history", delay: 200 },
      { type: "close_tab", delay: 100 },
    ],
  },
  {
    key: "quickPrivacySweep",
    category: "privacy",
    nameKey: "tmpl_quickPrivacySweep",
    fallback: "离席隐私清理（先确认）",
    descKey: "tmpl_quickPrivacySweep_desc",
    descFallback: "二次确认后清除下载记录与浏览器缓存并关闭其他标签页（替代 Click&Clean / History Eraser）",
    icon: "bi-eraser",
    actionCount: 4,
    build: (tFn) => [
      { type: "confirm", delay: 0, privateConfirm: true, text: tFn ? tFn("tmpl_quickPrivacySweep_ask", "Clear download history and cache, and close other tabs?") : "Clear download history and cache, and close other tabs?" },
      { type: "clear_downloads_history", delay: 100 },
      { type: "clear_browsing_cache", delay: 100 },
      { type: "close_other_tabs", delay: 100 },
    ],
  },
  {
    key: "virusTotalCheck",
    category: "privacy",
    nameKey: "tmpl_virusTotalCheck",
    fallback: "VirusTotal 网址安全查毒",
    descKey: "tmpl_virusTotalCheck_desc",
    descFallback: "净化追踪参数后，在新标签打开 VirusTotal 检测当前网址的钓鱼与恶意安全报告（替代 VirusTotal 扩展）",
    icon: "bi-shield-exclamation",
    actionCount: 2,
    build: () => [
      { type: "copy_url", delay: 0, stripTracking: true, noCopy: true },
      { type: "open_url", delay: 100, url: "https://www.virustotal.com/gui/search/{output}", openIn: "new" },
    ],
  },

  // --- AI 智能 (ai，依赖 Chrome 端侧 Gemini Nano) ---
  {
    key: "aiKnowledgeCard",
    category: "ai",
    requiresAi: true,
    nameKey: "tmpl_aiKnowledgeCard",
    fallback: "AI 知识卡片速记",
    descKey: "tmpl_aiKnowledgeCard_desc",
    descFallback: "使用端侧 AI 提炼网页或划选内容的核心要点，格式化为 Markdown 引用卡片存入剪贴板",
    icon: "bi-journal-richtext",
    actionCount: 2,
    build: () => [
      { type: "ai_summarize", delay: 0, summaryLang: "auto", format: "concise", noCopy: true },
      { type: "copy_text", delay: 200, text: "> [!NOTE] {title}\n> 💡 **Core Takeaway**:\n{output}\n\n- 🔗 Source: [{title}]({url})\n- 📅 Archived: {date}" },
    ],
  },
  {
    key: "aiTranslate",
    category: "ai",
    requiresAi: true,
    nameKey: "tmpl_aiTranslate",
    fallback: "AI 选区翻译与朗读",
    descKey: "tmpl_aiTranslate_desc",
    descFallback: "通过端侧 AI 将划选文本翻译为目标语言，并调用系统语音引擎朗读",
    icon: "bi-translate",
    actionCount: 2,
    build: () => [
      { type: "ai_translate", delay: 0, targetLang: "auto", style: "natural" },
      { type: "speak_text", delay: 300, text: "{output}", lang: "auto", rate: 1.0 },
    ],
  },
  {
    key: "pipelineSummarySpeak",
    category: "ai",
    requiresAi: true,
    nameKey: "tmpl_pipelineSummarySpeak",
    fallback: "长文提炼与朗读流水线",
    descKey: "tmpl_pipelineSummarySpeak_desc",
    descFallback: "端侧 AI 提炼正文摘要，完成后自动流转到第二条链，用系统语音朗读出来",
    icon: "bi-soundwave",
    actionCount: 2,
    passOutput: true,
    nextChainKey: "@companion",
    companion: {
      nameKey: "tmpl_pipelineSummarySpeak_next",
      fallback: "朗读摘要（流水线第二段）",
      descKey: "tmpl_pipelineSummarySpeak_next_desc",
      descFallback: "由主链自动触发：把上一步的摘要用系统语音朗读出来",
      build: () => [{ type: "speak_text", delay: 0, text: "{summary}", lang: "auto", rate: 1.0 }],
    },
    build: () => [
      { type: "ai_summarize", delay: 0, summaryLang: "auto", format: "bullets", outputVar: "summary", noCopy: true },
      { type: "copy_text", delay: 200, text: "## {title}\n{url}\n\n{summary}" },
    ],
  },
];

function findTemplateMeta(key) {
  return CHAIN_TEMPLATES_METAS.find((t) => t.key === key) || null;
}

function buildTemplateActions(key, tFn, companionKey = null) {
  const meta = findTemplateMeta(key);
  if (!meta || typeof meta.build !== "function") return null;
  return meta.build(tFn, companionKey);
}

// Build chain entries for adding a template (including any @companion chain),
// shared by options.js and background.js so side panel and options stay identical.
function buildTemplateChainEntries(templateKey, tFn, baseId = Date.now()) {
  const template = findTemplateMeta(templateKey);
  if (!template) return null;
  const labelOf = (key, fallback) => (tFn ? tFn(key, fallback) : fallback);
  // Preview keys live only in the run's private config.
  const chainKey = baseId == null ? "template:" + templateKey : "chain_" + baseId;
  const companionKey = !template.companion ? null
    : baseId == null ? chainKey + ":companion" : "chain_" + (baseId + 1);
  const resolveRef = (ref) => (ref === "@companion" ? companionKey : ref);
  const resolveActionRefs = (actions) =>
    actions.map((action) => {
      const next = { ...action };
      if (next.elseChainKey) next.elseChainKey = resolveRef(next.elseChainKey);
      if (next.chainKey) next.chainKey = resolveRef(next.chainKey);
      return next;
    });

  const mainChain = {
    name: labelOf(template.nameKey, template.fallback),
    description: labelOf(template.descKey, template.descFallback),
    actions: resolveActionRefs(template.build(tFn, companionKey)),
  };
  if (template.passOutput !== undefined) mainChain.passOutput = template.passOutput;
  if (template.nextChainKey) mainChain.nextChainKey = resolveRef(template.nextChainKey);
  if (template.fallbackChainKey) mainChain.fallbackChainKey = resolveRef(template.fallbackChainKey);

  const entries = [[chainKey, mainChain]];
  if (template.companion) {
    entries.push([
      companionKey,
      {
        name: labelOf(template.companion.nameKey, template.companion.fallback),
        description: labelOf(template.companion.descKey, template.companion.descFallback),
        actions: resolveActionRefs(template.companion.build(tFn)),
      },
    ]);
  }
  return { chainKey, companionKey, entries };
}

function chainNameAllocator(chains) {
  const names = new Set(Object.values(chains).map(chain => chain.name?.trim()));
  return base => {
    let name = base.trim();
    for (let n = 2; names.has(name); n++) name = base.trim() + " " + n;
    names.add(name);
    return name;
  };
}

function prependChainEntries(config, entries) {
  const order = getOrderedChainKeys(config);
  if (!order.length) config.defaultChain = entries[0][0];
  for (const [key, chain] of entries) config.chains[key] = chain;
  config.chainOrder = [...entries.map(([key]) => key), ...order];
}

// --- Chain icons & Floating Dock helpers (shared by options, sidepanel, background, dock) ---

const CHAIN_ICON_PRESETS = [
  "⚡", "📖", "🧹", "📋", "🎬", "🤖", "🔍", "🌙",
  "📸", "✂️", "🔖", "🌐", "🎯", "🛡️", "🚀", "📌",
  "🗂️", "🎧", "💡", "🛠️", "⏱️", "🎨", "📥", "🔗",
];

const DEFAULT_DOCK_SETTINGS = {
  enabled: false,
  edge: "right",
  mode: "collapsed",
  size: "md",
  showLabels: false,
  offset: 50,
  hiddenHosts: [],
};

const DOCK_EDGES = new Set(["right", "left", "bottom"]);
const DOCK_MODES = new Set(["collapsed", "expanded"]);
const DOCK_SIZES = new Set(["sm", "md", "lg"]);

const CATEGORY_DEFAULT_EMOJI = {
  page_ops: "📄",
  tab_mgmt: "🗂️",
  window_mgmt: "🪟",
  content: "📋",
  ai: "✨",
  media: "🎬",
  zoom: "🔍",
  flow: "🔀",
  execute_command: "⌨️",
  extension: "🧩",
  advanced: "⚡",
};

function chainCategoryOf(actionType) {
  if (!actionType) return "advanced";
  if (actionType.startsWith("ai_")) return "ai";
  if (actionType === "execute_command") return "execute_command";
  if (actionType === "call_extension") return "extension";
  if (["if_url_matches", "if_has_selection", "if_output_matches", "prompt_input", "confirm", "run_chain", "wait", "wait_for_navigation"].includes(actionType)) return "flow";
  if (actionType.includes("zoom")) return "zoom";
  if (actionType.startsWith("media_") || ["speak_selection", "stop_speaking", "speak_text", "capture_video_frame", "toggle_cinema_dim"].includes(actionType)) return "media";
  if (["copy_url", "copy_title", "copy_as_markdown", "copy_selected_text", "copy_text", "copy_text_fragment", "copy_page_html", "copy_all_tabs", "extract_file_links", "batch_download", "extract_all_links", "extract_all_images", "pick_image_url", "extract_emails", "extract_selector", "search_selection", "bookmark_page", "read_later", "count_words", "extract_page_seo", "extract_page_svgs", "detect_tech_stack"].includes(actionType)) return "content";
  if (["scroll_to_top", "scroll_to_bottom", "scroll_page_up", "scroll_page_down", "reload_page", "toggle_dark_mode", "toggle_design_mode", "toggle_site_javascript", "toggle_site_images", "toggle_site_popups", "translate_page", "go_back", "go_forward", "print_page", "open_url", "click_element", "fill_input", "inject_css", "unlock_copy", "pick_color", "highlight_text", "show_qrcode", "toggle_bionic_reading", "toggle_auto_scroll", "speed_read_rsvp", "toggle_reading_ruler", "toggle_page_draw", "zap_element", "format_json_page", "inspect_font", "measure_element", "toggle_password_visibility", "enable_table_sort"].includes(actionType)) return "page_ops";
  if (actionType.includes("window") || ["toggle_fullscreen", "open_side_panel", "move_tab_to_new_window", "duplicate_tab_to_new_window"].includes(actionType)) return "window_mgmt";
  if (actionType.includes("tab") || actionType.includes("group") || ["open_top_sites", "open_multiple_urls"].includes(actionType)) return "tab_mgmt";
  return "advanced";
}

function defaultEmojiForCategory(category) {
  return CATEGORY_DEFAULT_EMOJI[category] || "⚡";
}

function sanitizeChainIcon(value) {
  const cleaned = String(value || "").replace(/[\u0000-\u001f\u007f]/g, "").trim();
  if (!cleaned) return "";
  if (typeof Intl !== "undefined" && typeof Intl.Segmenter === "function") {
    const segmenter = new Intl.Segmenter(undefined, { granularity: "grapheme" });
    const parts = [];
    for (const seg of segmenter.segment(cleaned)) {
      parts.push(seg.segment);
      if (parts.length >= 2) break;
    }
    return parts.join("");
  }
  return Array.from(cleaned).slice(0, 2).join("");
}

function normalizeDockHost(value) {
  const raw = String(value || "").trim().toLowerCase();
  if (!raw) return "";
  try {
    const parsed = raw.includes("://") ? new URL(raw) : new URL("https://" + raw);
    return (parsed.hostname || "").toLowerCase();
  } catch {
    return "";
  }
}

function normalizeDockSettings(dock) {
  const src = dock && typeof dock === "object" ? dock : {};
  const edge = DOCK_EDGES.has(src.edge) ? src.edge : DEFAULT_DOCK_SETTINGS.edge;
  const mode = DOCK_MODES.has(src.mode) ? src.mode : DEFAULT_DOCK_SETTINGS.mode;
  const size = DOCK_SIZES.has(src.size) ? src.size : DEFAULT_DOCK_SETTINGS.size;
  const rawOffset = Number(src.offset);
  const offset = Number.isFinite(rawOffset) ? Math.max(10, Math.min(90, Math.round(rawOffset))) : DEFAULT_DOCK_SETTINGS.offset;
  const hosts = [];
  const seen = new Set();
  if (Array.isArray(src.hiddenHosts)) {
    for (const item of src.hiddenHosts) {
      const host = normalizeDockHost(item);
      if (host && !seen.has(host)) {
        seen.add(host);
        hosts.push(host);
        if (hosts.length >= 200) break;
      }
    }
  }
  return {
    enabled: src.enabled === true,
    edge,
    mode,
    size,
    showLabels: src.showLabels === true,
    offset,
    hiddenHosts: hosts,
  };
}

function hasAnyDockChain(config) {
  const chains = config?.chains;
  if (!chains || typeof chains !== "object") return false;
  return Object.values(chains).some((chain) => chain && chain.pinToDock === true);
}

function dockChainsForUrl(config, url, tFn) {
  const dock = normalizeDockSettings(config?.dock);
  const host = normalizeDockHost(url);
  const hidden = !!host && dock.hiddenHosts.includes(host);
  if (!dock.enabled || hidden || !config?.chains) {
    return { enabled: dock.enabled, hidden, host, dock, chains: [] };
  }
  const ordered = getOrderedChainKeys(config);
  const items = [];
  ordered.forEach((key, index) => {
    const chain = config.chains[key];
    if (!chain || !chain.pinToDock) return;
    if (chain.dockMatchOnly && !chainMatchesUrl(chain, url)) return;
    const category = chainCategoryOf((chain.actions || [])[0]?.type);
    const name = typeof chainDisplayNameWith === "function"
      ? chainDisplayNameWith(chain, key, index, tFn)
      : (chain.name || `Chain ${index + 1}`);
    items.push({
      key,
      name,
      icon: sanitizeChainIcon(chain.icon),
      category,
    });
  });
  return { enabled: dock.enabled, hidden, host, dock, chains: items };
}

// Use the same capabilities for the editor and for previously saved commands.
function managementCommandIds(ext) {
  const ids = [];
  if (ext.enabled ? ext.mayDisable : ext.mayEnable !== false) ids.push("toggle_enabled");
  if (ext.mayDisable) ids.push("uninstall_extension");
  if (ext.enabled && ext.optionsUrl) ids.push("open_options");
  ids.push("open_details");
  if (ext.homepageUrl) ids.push("open_homepage");
  if (ext.enabled && ext.mayDisable && ext.installType === "development") ids.push("reload_dev_extension");
  if (ext.enabled && ext.isApp) ids.push("launch_app");
  if (ext.installType === "normal") ids.push("open_store_page");
  return ids;
}
