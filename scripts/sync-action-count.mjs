// 把「N+ 个动作」这个数字从代码里的单一事实源同步到所有会写它的地方。
//
// 只同步对外展示的动作数量；本地化 key 的一致性由测试检查，不统计或写入文档。
//
// 用法：
//   node scripts/sync-action-count.mjs           # 写入
//   node scripts/sync-action-count.mjs --check    # 只检查，不一致就退出码 1（给 CI 用）
import { readFileSync, writeFileSync, readdirSync } from "node:fs";

const REPO = new URL("..", import.meta.url);

// —— 单一事实源：ACTION_TYPES 的值个数 ——
const bg = readFileSync(new URL("extension/background.js", REPO), "utf8");
const atStart = bg.indexOf("const ACTION_TYPES = {");
const atBlock = bg.slice(atStart, bg.indexOf("\n};", atStart));
const COUNT = [...atBlock.matchAll(/^\s+[A-Z][A-Z0-9_]*:\s*"([a-z][a-z0-9_]*)"/gm)].length;
if (!COUNT) throw new Error("没能从 ACTION_TYPES 数出动作数量");

// 每个语言里「动作」怎么写 —— 只在后面跟着这些词时才替换，避免误伤别的数字。
// ⚠️ 这份词表必须覆盖**每种语言实际用的那个词**，否则那个语言会被静默跳过：
// 实测 tr 写 `işlem`、vi 写 `thao tác`、hi 写 `एक्शन`（都不是下面已有的 eylem / hành động /
// क्रिया），于是这 4 种语言的数字一直停在 102+ 而代码已是 103，`--check` 却报「一致」。
// 泰语还要额外注意语序：`การกระทำ 103+ อย่าง` 里跟在数字后面的是 `อย่าง`，
// 而下面的正则只认「数字在前」，所以 `อย่าง` 也得进表（`การกระทำ` 进表没用）。
const ACTION_WORDS = [
  "actions", "action", "个动作", "个浏览器动作", "項動作", "種動作", "アクション", "동작",
  "acciones", "ações", "azioni", "Aktionen", "действий", "tindakan", "eylem", "hành động",
  "การกระทำ", "รายการ", "akcji", "إجراء", "क्रिया",
  "işlem", "thao tác", "एक्शन", "อย่าง",
];
const esc = (w) => w.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
const ACTION_RE = ACTION_WORDS.map(esc).join("|");
// Match action-count descriptions only, including the modifiers in the localized
// marketing copy. Other numbers (Chrome versions, project counts, keys) are not ours.
const NUM_RE = new RegExp(`(\\d+)\\+(?=\\s*(?:(?:browser|built-in)\\s+|Browser-|種類の|の\\s*|개의\\s*)?(?:${ACTION_RE}))`, "g");

const TARGETS = [
  "README.md",
  "README.zh.md",
  "CHROMEWEBSTORE.md",
  "docs/store-listing.md",
  "descriptions.json",
  "package.json",
  ...readdirSync(new URL("extension/_locales", REPO)).map((l) => `extension/_locales/${l}/messages.json`),
];

let changedFiles = 0;
let changedSpots = 0;
const stale = [];

for (const rel of TARGETS) {
  const url = new URL(rel, REPO);
  let text;
  try {
    text = readFileSync(url, "utf8");
  } catch {
    continue;
  }
  let hits = 0;
  const next = text.replace(NUM_RE, (full, n) => {
    if (Number(n) === COUNT) return full;
    hits++;
    stale.push(`${rel}: ${n}+ → ${COUNT}+`);
    return `${COUNT}+`;
  });
  if (hits) {
    changedFiles++;
    changedSpots += hits;
    if (!process.argv.includes("--check")) writeFileSync(url, next, "utf8");
  }
}

if (process.argv.includes("--check")) {
  if (changedSpots) {
    console.error(`❌ 文档里的数字与代码不一致（代码里：${COUNT} 个动作）：`);
    for (const s of stale) console.error("   " + s);
    console.error("\n跑一次 `node scripts/sync-action-count.mjs` 并把它一起提交。");
    process.exit(1);
  }
  console.log(`✓ ${TARGETS.length} 个文件里的数字都与代码一致（${COUNT} 个动作）`);
} else {
  console.log(`代码里：${COUNT} 个动作；更新了 ${changedSpots} 处（${changedFiles} 个文件）`);
  for (const s of stale) console.log("   " + s);
}
