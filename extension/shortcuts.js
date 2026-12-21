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

// Which Chrome command triggers which chain — one implementation, used by the
// options page and the side panel.
//
// The mapping is not just "the Nth chain owns Ctrl+Shift+N": a chain whose key
// literally reads chain_5 owns slot 5, and only when that key is absent does the
// display order fall back to a slot. Getting this wrong shows a shortcut that
// does nothing when pressed, so it has to agree with background.js
// executeChainByNumber and live in one place.
const DEFAULT_ACTION_CLICK_BEHAVIOR = "popup";
const ACTION_CLICK_BEHAVIORS = new Set(["popup", "sidePanel", "defaultChain", "options"]);

function normalizeActionClickBehavior(value) {
  return ACTION_CLICK_BEHAVIORS.has(value) ? value : DEFAULT_ACTION_CLICK_BEHAVIOR;
}

function escapeRegex(s) {
  return s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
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
  "media_speed_up",
  "media_speed_down",
  "media_speed_reset",
]);

function chainUsesSelection(chain) {
  return (chain?.actions || []).some(
    (action) =>
      SELECTION_CONTEXT_ACTIONS.has(action?.type) ||
      (typeof action?.text === "string" && action.text.includes("{selection}")) ||
      (typeof action?.url === "string" && action.url.includes("{selection}"))
  );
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

// Rank chains by active page context and recent execution history.
// Buckets: 0 url, 1 selection, 2 media, 3 recent, 4 remaining.
function rankChainsForContext(orderedKeys, chains, tabContext = {}, runHistory = []) {
  const keys = (orderedKeys || []).filter((key) => chains && chains[key]);
  const url = String(tabContext?.url || "");
  const hasSelection = Boolean(tabContext?.hasSelection);
  const hasMedia = Boolean(tabContext?.hasMedia);

  const recentTs = new Map();
  if (Array.isArray(runHistory)) {
    const len = runHistory.length;
    for (let i = 0; i < len; i++) {
      const entry = runHistory[i];
      const key = entry?.chainKey;
      if (!key || typeof key !== "string" || key.startsWith("template:") || !chains[key]) continue;
      const ts = Number(entry.ts) || (len - i);
      const prev = recentTs.get(key);
      if (prev === undefined || ts > prev) recentTs.set(key, ts);
    }
  }

  const reasons = new Map();
  const entries = keys.map((key, index) => {
    const chain = chains[key];
    let bucket = 4;
    let reason = null;
    if (url && chainMatchesUrl(chain, url)) {
      bucket = 0;
      reason = "url";
    } else if (hasSelection && chainUsesSelection(chain)) {
      bucket = 1;
      reason = "selection";
    } else if (hasMedia && chainUsesMedia(chain)) {
      bucket = 2;
      reason = "media";
    } else if (recentTs.has(key)) {
      bucket = 3;
      reason = "recent";
    }
    if (reason) reasons.set(key, reason);
    return { key, bucket, ts: recentTs.get(key) || 0, index };
  });

  entries.sort((a, b) => a.bucket - b.bucket || b.ts - a.ts || a.index - b.index);
  return { orderedKeys: entries.map((e) => e.key), reasons };
}

function findSuggestedTemplates(metas, tabContext = {}, query = "", tFn = null, rankedReasons = null) {
  const list = Array.isArray(metas) ? metas : [];
  const q = String(query || "").trim().toLowerCase();
  const labelOf = (key, fallback) => (tFn ? tFn(key, fallback) : fallback);

  if (q) {
    const matches = list
      .filter((tpl) => {
        const name = labelOf(tpl.nameKey, tpl.fallback).toLowerCase();
        const desc = labelOf(tpl.descKey, tpl.descFallback).toLowerCase();
        return name.includes(q) || desc.includes(q) || String(tpl.key || "").toLowerCase().includes(q);
      })
      .slice(0, 4);
    return { templates: matches, mode: matches.length ? "search" : "none" };
  }

  const coveredReasons = new Set(rankedReasons ? rankedReasons.values() : []);
  const wantedKeys = [];
  if (tabContext?.hasMedia && !coveredReasons.has("media")) {
    wantedKeys.push("courseSpeedRead", "cinema");
  }
  if (tabContext?.hasSelection && !coveredReasons.has("selection")) {
    wantedKeys.push("noteClipper", "selectionSearch");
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

function hotkeyChainCommandName(chainKey, orderedKeys, config, shortcuts, positions) {
  const defaultCommand = "execute_default_chain";
  const defaultKey = config.chains[config.defaultChain] ? config.defaultChain : orderedKeys?.[0];
  const isDefault = chainKey === defaultKey;
  if (isDefault && shortcuts.get(defaultCommand)) return defaultCommand;

  // A default chain may also have a numbered command. Prefer an actual
  // binding over the empty default command after upgrading or rebinding.
  const literal = /^chain_(\d+)$/.exec(chainKey);
  const idx = positions?.get(chainKey) ?? (orderedKeys || []).indexOf(chainKey);
  const slot = idx + 1;
  const literalCommand = literal && `execute_chain_${literal[1]}`;
  // The display-order slot is only a fallback when it has no literal owner.
  const orderCommand = idx >= 0 && !config.chains[`chain_${slot}`] && `execute_chain_${slot}`;
  const candidates = [literalCommand, orderCommand].filter(name => name && shortcuts.has(name));
  return candidates.find(name => shortcuts.get(name)) || (isDefault ? defaultCommand : candidates[0] || null);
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
    const terms = [name.toLowerCase(), String(chain.description || "").toLowerCase()];
    for (const { type } of chain.actions || []) {
      if (!labels.has(type)) labels.set(type, (actionLabel(type) || "").toLowerCase());
      terms.push((type || "").toLowerCase(), labels.get(type));
    }
    searchFields.set(key, terms);
  });
  function search(query) {
    const q = query.trim().toLowerCase();
    return q ? keys.filter(key => searchFields.get(key).some(term => term.includes(q))) : keys;
  }
  return { keys, positions, names, incoming, search };
}

// 跨上下文共用的 36 个精选模板元数据与动作构建器
// 被 options 模板库、sidepanel 快捷模板页与 background omnibox / 试跑引擎共同使用
// Allow status prefixes while rejecting negation across layout whitespace.
const EN_STOCK_STATUS = String.raw`\b(?<!\b(?:not|never|no\s+(?:longer|items?|units?))\s+(?:(?:currently|now|yet)\s+)*)(?<!n['’]t\s+(?:(?:currently|now|yet)\s+)*)(?:in\s+stock|available)\b(?!\s+(?:soon|later|next|in\s+\d))`;
const CJK_STOCK_STATUS = String.raw`(?<!(?:[没沒无無不未]|不再)(?:\s*有)?\s*)(?:有\s*[货貨]|[现現]\s*[货貨])(?!\s*(?:提醒|通知|[暂暫]缺))`;
const PAGE_WATCH_DEFAULT_PATTERN = `/(?:${EN_STOCK_STATUS}|${CJK_STOCK_STATUS})/i`;
const LEGACY_PAGE_WATCH_PATTERNS = new Set(["available, in stock, 有货", '/^[ \\t]*(?:available|in stock|有货|有貨|現貨|现货)[.!。！]?[ \\t]*$/im']);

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
  {
    key: "aiExplain",
    category: "ai",
    requiresAi: true,
    nameKey: "tmpl_aiExplain",
    fallback: "AI 划词深度解析",
    descKey: "tmpl_aiExplain_desc",
    descFallback: "选中网页段落，呼叫端侧 AI 进行深度答疑解析并自动复制到剪贴板",
    icon: "bi-lightbulb",
    actionCount: 1,
    build: () => [
      { type: "ai_explain", delay: 0, explainLang: "auto", style: "concise" },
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
      { type: "speak_selection", delay: 300, preferOutput: true, lang: "auto", rate: 1.0 },
    ],
  },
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
    key: "tabCleanup",
    category: "tabs",
    nameKey: "tmpl_tabCleanup",
    fallback: "标签大扫除",
    descKey: "tmpl_tabCleanup_desc",
    descFallback: "清理重复标签页，按网址排序并按域名自动归类分组",
    icon: "bi-magic",
    actionCount: 3,
    build: () => [
      { type: "close_duplicate_tabs", delay: 0 },
      { type: "sort_tabs_by_url", delay: 300 },
      { type: "group_tabs_by_domain", delay: 300 },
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
    key: "focus",
    category: "workflow",
    nameKey: "tmpl_focusMode",
    fallback: "深度沉浸专注模式",
    descKey: "tmpl_focusMode_desc",
    descFallback: "一键静音所有标签页、切换深色保护眼睛并进入全屏专注",
    icon: "bi-moon-stars",
    actionCount: 3,
    build: () => [
      { type: "mute_all_tabs", delay: 0 },
      { type: "toggle_dark_mode", delay: 200 },
      { type: "toggle_fullscreen", delay: 200 },
    ],
  },
  {
    key: "webEditor",
    category: "developer",
    nameKey: "tmpl_webEditor",
    fallback: "网页原地自由编辑",
    descKey: "tmpl_webEditor_desc",
    descFallback: "开启网页自由编辑，像改文档一样直接修改页面文字与排版，方便截图演示",
    icon: "bi-pencil-square",
    actionCount: 1,
    build: () => [{ type: "toggle_design_mode", delay: 0 }],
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
    key: "cinema",
    category: "reading",
    nameKey: "tmpl_cinemaMode",
    fallback: "视频播放与全屏",
    descKey: "tmpl_cinemaMode_desc",
    descFallback: "确保页面视频处于播放状态，再切入全屏获得无干扰的观影体验",
    icon: "bi-pip",
    actionCount: 2,
    build: () => [
      { type: "media_play", delay: 0 },
      { type: "toggle_fullscreen", delay: 200 },
    ],
  },
  {
    key: "privacyWipe",
    category: "privacy",
    nameKey: "tmpl_privacyWipe",
    fallback: "隐私数据极速抹除",
    descKey: "tmpl_privacyWipe_desc",
    descFallback: "经弹窗确认后，快速清理近期的 Cookie 缓存与下载记录保护隐私",
    icon: "bi-trash3",
    actionCount: 3,
    build: (tFn) => [
      { type: "confirm", delay: 0, text: tFn ? tFn("tmpl_privacyWipe_ask", "确定要清理浏览数据（Cookie与下载历史）吗？") : "确定要清理浏览数据（Cookie与下载历史）吗？" },
      { type: "clear_cookies", delay: 100 },
      { type: "clear_downloads_history", delay: 100 },
    ],
  },
  {
    key: "snapshot",
    category: "workflow",
    nameKey: "tmpl_snapshot",
    fallback: "截图存盘并加入书签",
    descKey: "tmpl_snapshot_desc",
    descFallback: "截取可见区域图像，同时将页面添加至书签栏备忘",
    icon: "bi-camera",
    actionCount: 2,
    build: () => [
      { type: "capture_screenshot", delay: 0 },
      { type: "bookmark_page", delay: 300 },
    ],
  },
  {
    key: "wrapUp",
    category: "workflow",
    nameKey: "tmpl_wrapUp",
    fallback: "一键收工模式",
    descKey: "tmpl_wrapUp_desc",
    descFallback: "将当前窗口全部标签页保存为书签防丢失，静音所有声音并最小化窗口准备下班",
    icon: "bi-cup-hot",
    actionCount: 3,
    build: () => [
      { type: "bookmark_all_tabs", delay: 0 },
      { type: "mute_all_tabs", delay: 200 },
      { type: "minimize_window", delay: 200 },
    ],
  },
  {
    key: "workflowAiResearch",
    category: "workflow",
    requiresAi: true,
    nameKey: "tmpl_workflowAiResearch",
    fallback: "AI 提取与总结工作流",
    descKey: "tmpl_workflowAiResearch_desc",
    descFallback: "自动提取网页链接并由端侧 AI 智能总结要点，格式化写入剪贴板",
    icon: "bi-diagram-3",
    actionCount: 3,
    build: () => [
      { type: "ai_summarize", delay: 0, summaryLang: "auto", format: "bullets", outputVar: "summary", noCopy: true },
      { type: "extract_all_links", delay: 200, outputVar: "links", noCopy: true },
      { type: "copy_text", delay: 200, text: "## {title}\n{url}\n\n### AI Summary\n{summary}\n\n### Links\n{links}" },
    ],
  },
  {
    key: "workflowReadLater",
    category: "workflow",
    nameKey: "tmpl_workflowReadLater",
    fallback: "稍后读与正文归档流水线",
    descKey: "tmpl_workflowReadLater_desc",
    descFallback: "将当前网页提取为干净的 Markdown 存入剪贴板，并加入 Chrome 阅读清单与书签",
    icon: "bi-journal-bookmark-fill",
    actionCount: 3,
    build: () => [
      { type: "copy_as_markdown", delay: 0 },
      { type: "read_later", delay: 300 },
      { type: "bookmark_page", delay: 200 },
    ],
  },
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
    key: "workflowDevClean",
    category: "developer",
    nameKey: "tmpl_workflowDevClean",
    fallback: "前端开发极速重置流水线",
    descKey: "tmpl_workflowDevClean_desc",
    descFallback: "一键清除当前站点存储数据、清空浏览器缓存并强制硬刷新，前端调试零缓存干扰",
    icon: "bi-arrow-clockwise",
    actionCount: 3,
    build: () => [
      { type: "clear_site_data", delay: 0 },
      { type: "clear_browsing_cache", delay: 150 },
      { type: "reload_page", delay: 200 },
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
    key: "pureReader",
    category: "reading",
    nameKey: "tmpl_pureReader",
    fallback: "纯净无扰阅读",
    descKey: "tmpl_pureReader_desc",
    descFallback: "拦截弹窗并屏蔽图片加载，开启深色模式享受极致沉浸式纯文本阅读",
    icon: "bi-file-earmark-font",
    actionCount: 3,
    build: () => [
      { type: "toggle_site_popups", delay: 0 },
      { type: "toggle_site_images", delay: 100 },
      { type: "toggle_dark_mode", delay: 200 },
    ],
  },
  {
    key: "siteScriptShield",
    category: "privacy",
    nameKey: "tmpl_siteScriptShield",
    fallback: "极客脚本与弹窗防护",
    descKey: "tmpl_siteScriptShield_desc",
    descFallback: "一键关闭当前站点的 JavaScript 执行权限并拦截弹窗，重新加载抵御恶意脚本",
    icon: "bi-shield-slash",
    actionCount: 3,
    build: () => [
      { type: "toggle_site_javascript", delay: 0 },
      { type: "toggle_site_popups", delay: 100 },
      { type: "reload_page", delay: 200 },
    ],
  },
  {
    key: "workstationLaunch",
    category: "workflow",
    nameKey: "tmpl_workstationLaunch",
    fallback: "常访工作台启航流水线",
    descKey: "tmpl_workstationLaunch_desc",
    descFallback: "批量在后台打开常用工作台站点，自动整理去重并按域名归类分组",
    icon: "bi-speedometer2",
    actionCount: 3,
    build: () => [
      { type: "open_top_sites", delay: 0, count: 5 },
      { type: "close_duplicate_tabs", delay: 300 },
      { type: "group_tabs_by_domain", delay: 300 },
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
      build: () => [{ type: "speak_selection", delay: 0, preferOutput: true, lang: "auto", rate: 1.0 }],
    },
    build: () => [
      { type: "ai_summarize", delay: 0, summaryLang: "auto", format: "bullets", noCopy: true },
      { type: "copy_text", delay: 200, text: "## {title}\n{url}\n\n{output}" },
    ],
  },
  {
    key: "selectionSearch",
    category: "workflow",
    nameKey: "tmpl_selectionSearch",
    fallback: "划词即搜（条件分支）",
    descKey: "tmpl_selectionSearch_desc",
    descFallback: "先判断页面上有没有选中文字：有就用默认搜索引擎搜索，没有则提示你先划词",
    icon: "bi-search",
    actionCount: 2,
    companion: {
      nameKey: "tmpl_selectionSearch_else",
      fallback: "提示先划词（分支）",
      descKey: "tmpl_selectionSearch_else_desc",
      descFallback: "由条件动作在不满足时触发：提示用户先选中要搜索的文字",
      build: (tFn) => [
        { type: "show_notification", delay: 0, text: tFn ? tFn("tmpl_selectionSearch_elseMsg", "请先在页面上选中要搜索的文字") : "请先在页面上选中要搜索的文字" },
      ],
    },
    build: (tFn, companionKey) => [
      { type: "if_has_selection", delay: 0, elseChainKey: companionKey || "@companion" },
      { type: "search_selection", delay: 100, preferOutput: true },
    ],
  },
  {
    key: "reloadThenExtract",
    category: "developer",
    nameKey: "tmpl_reloadThenExtract",
    fallback: "加载完成后提取链接",
    descKey: "tmpl_reloadThenExtract_desc",
    descFallback: "刷新页面并等待加载真正完成（适合单页应用），再提取全部外链并复制",
    icon: "bi-arrow-repeat",
    actionCount: 3,
    build: () => [
      { type: "reload_page", delay: 0 },
      { type: "wait_for_navigation", delay: 200, timeoutMs: 15000 },
      { type: "extract_all_links", delay: 200 },
    ],
  },
  {
    key: "keepAudibleOnly",
    category: "tabs",
    nameKey: "tmpl_keepAudibleOnly",
    fallback: "只保留正在发声",
    descKey: "tmpl_keepAudibleOnly_desc",
    descFallback: "静音当前窗口里除正在播放声音以外的所有标签页，让背景音乐独占输出",
    icon: "bi-volume-down",
    actionCount: 2,
    build: () => [
      { type: "mute_other_tabs", delay: 0 },
      { type: "goto_audible_tab", delay: 200 },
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
    key: "bilingualSplit",
    category: "reading",
    nameKey: "tmpl_bilingualSplit",
    fallback: "外文页面对照阅读",
    descKey: "tmpl_bilingualSplit_desc",
    descFallback: "打开当前网页的翻译版本并将页面拆出至独立新窗口，方便中英文对照阅读",
    icon: "bi-layout-split",
    actionCount: 2,
    build: () => [
      { type: "translate_page", delay: 0, targetLang: "auto" },
      { type: "move_tab_to_new_window", delay: 200 },
    ],
  },
  {
    key: "noteClipper",
    category: "workflow",
    nameKey: "tmpl_noteClipper",
    fallback: "双链笔记摘录卡片",
    descKey: "tmpl_noteClipper_desc",
    descFallback: "将划选段落与来源标题、网址、日期排版为 Markdown 引用卡片写入剪贴板，并加入阅读清单",
    icon: "bi-journal-bookmark",
    actionCount: 2,
    build: () => [
      { type: "copy_text", delay: 0, text: "> {selection}\n\n— [{title}]({url}) ({date})" },
      { type: "read_later", delay: 100 },
    ],
  },
  {
    key: "courseSpeedRead",
    category: "reading",
    nameKey: "tmpl_courseSpeedRead",
    fallback: "网课 / 视频 1.5x 速看",
    descKey: "tmpl_courseSpeedRead_desc",
    descFallback: "确保视频开始播放、连续加速两次至 1.5x，并切换深色护眼模式",
    icon: "bi-fast-forward-circle",
    actionCount: 4,
    build: () => [
      { type: "media_play", delay: 0 },
      { type: "media_speed_up", delay: 150 },
      { type: "media_speed_up", delay: 150 },
      { type: "toggle_dark_mode", delay: 100 },
    ],
  },
  {
    key: "researchArchiveClean",
    category: "tabs",
    nameKey: "tmpl_researchArchiveClean",
    fallback: "调研清场与批量书签归档",
    descKey: "tmpl_researchArchiveClean_desc",
    descFallback: "Bookmark unique web pages and close only archived tabs after confirmation",
    icon: "bi-archive",
    actionCount: 3,
    build: (tFn) => [
      { type: "bookmark_all_tabs", delay: 0, archiveForClose: true },
      { type: "confirm", delay: 200, privateConfirm: true, text: tFn ? tFn("tmpl_researchArchiveClean_confirm", "Close only the tabs that were bookmarked?") : "Close only the tabs that were bookmarked?" },
      { type: "close_other_tabs", delay: 100, onlyArchived: true },
    ],
  },
  {
    key: "cleanPdfPrint",
    category: "reading",
    nameKey: "tmpl_cleanPdfPrint",
    fallback: "网页纯净导出 PDF",
    descKey: "tmpl_cleanPdfPrint_desc",
    descFallback: "重置页面缩放并滚动回顶部，立刻调起浏览器打印 / 另存为 PDF 对话框",
    icon: "bi-printer",
    actionCount: 3,
    build: () => [
      { type: "zoom_reset", delay: 0 },
      { type: "scroll_to_top", delay: 150 },
      { type: "print_page", delay: 200 },
    ],
  },
  {
    key: "exportAllTabsMarkdown",
    category: "tabs",
    nameKey: "tmpl_exportAllTabsMarkdown",
    fallback: "复制全部标签页为 Markdown",
    descKey: "tmpl_exportAllTabsMarkdown_desc",
    descFallback: "Copy a Markdown list of unique URLs in the current window",
    icon: "bi-list-check",
    actionCount: 1,
    build: () => [{ type: "copy_all_tabs", delay: 0, format: "markdown", deduplicate: true }],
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
    key: "zenReaderCss",
    category: "reading",
    nameKey: "tmpl_zenReaderCss",
    fallback: "极简正文阅读样式（CSS 注入）",
    descKey: "tmpl_zenReaderCss_desc",
    descFallback: "注入自定义阅读样式隐藏侧边栏与页脚并加宽排版，再次运行可一键还原",
    icon: "bi-magic",
    actionCount: 1,
    build: () => [
      {
        type: "inject_css",
        delay: 0,
        css: "aside, nav, footer, [class*='sidebar'], [id*='sidebar'] { display: none !important; }\nmain, article { max-width: 780px !important; margin-inline: auto !important; font-size: 18px !important; line-height: 1.75 !important; }",
      },
    ],
  },
];

// Older saved presets have no template key. Match their shipped action signatures.
function upgradeSavedTemplateActions(actions, tFn) {
  if (!Array.isArray(actions)) return actions;
  const sequence = actions.map((action) => action?.type).join(",");
  const signature = actions.map((action) => String(action?.delay)).join(",");
  if (sequence === "close_duplicate_tabs,bookmark_all_tabs,confirm,close_other_tabs" &&
      signature === "0,200,200,100" && actions[0] && Object.keys(actions[0]).length === 2 &&
      Object.keys(actions[1]).length === 2 && Object.keys(actions[3]).length === 2) {
    const [, bookmark, confirmation, close] = actions;
    return [
      { ...bookmark, delay: 0, archiveForClose: true },
      {
        ...confirmation,
        privateConfirm: true,
        text: tFn("tmpl_researchArchiveClean_confirm", "Close only the other tabs that were bookmarked?"),
      },
      { ...close, onlyArchived: true },
    ];
  }
  if (sequence === "bookmark_all_tabs,confirm,close_other_tabs" &&
      actions[0].archiveForClose === true && actions[2].onlyArchived === true && !actions[1].privateConfirm) {
    return [actions[0], { ...actions[1], privateConfirm: true }, actions[2]];
  }
  if (sequence === "close_duplicate_tabs,copy_all_tabs" && signature === "0,200" &&
      Object.keys(actions[0]).length === 2 && actions[1].format === "markdown") {
    return [{ ...actions[1], delay: 0, deduplicate: true }];
  }
  if (sequence === "reload_page,wait_for_navigation,extract_selector,if_output_matches,speak_text" &&
      actions[2].noCopy === true && LEGACY_PAGE_WATCH_PATTERNS.has(actions[3].pattern)) {
    return actions.map((action, index) => index === 3 ? { ...action, pattern: PAGE_WATCH_DEFAULT_PATTERN } : action);
  }
  return actions;
}

function findTemplateMeta(key) {
  return CHAIN_TEMPLATES_METAS.find((t) => t.key === key) || null;
}

function buildTemplateActions(key, tFn, companionKey = null) {
  const meta = findTemplateMeta(key);
  if (!meta || typeof meta.build !== "function") return null;
  return meta.build(tFn, companionKey);
}

