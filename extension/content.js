// Content Script for Hotkey Chain Extension

// Localized-message override, mirrored from the options-page language choice.
// Without this, content scripts fall back to chrome.i18n (the browser UI
// language), which diverges from the override the user picked in Options.
//
// Fetched eagerly at document_idle. Measured before deciding to leave it:
// the map is a few hundred short strings, it moves once per top frame, and "auto"
// never fetches it at all — so only users who picked a language pay, once per tab.
// Deferring it to the first UI message would make every action's handler
// async to save a sub-millisecond round trip, which is the worse trade.
let contentI18nOverride = null;

async function loadContentLocaleOverride() {
  try {
    const { localeOverride } = await chrome.storage.local.get(["localeOverride"]);
    if (!localeOverride || localeOverride === "auto") {
      contentI18nOverride = null;
      return;
    }
    // The background already has the override map loaded; reuse it instead of
    // fetching _locales (which would require web_accessible_resources).
    const resp = await chrome.runtime.sendMessage({ action: "getLocaleMessages" });
    contentI18nOverride = resp && resp.override ? resp.override : null;
  } catch (e) {
    contentI18nOverride = null;
  }
}

// i18n helper
// 与 options.js / background.js 同一契约：带 $1 的句子必须把替换值传进来，
// 因为 getMessage 不传参数时会先删掉占位符再返回。
function t(key, fallback = "", args = null) {
  const list = args == null ? null : Array.isArray(args) ? args : [args];
  const fill = (text) =>
    list == null ? text : String(text).replace(/\$(\d)/g, (m, n) => list[Number(n) - 1] ?? m);
  try {
    if (contentI18nOverride && contentI18nOverride[key]) return fill(contentI18nOverride[key]);
    const msg = list == null ? chrome.i18n.getMessage(key) : chrome.i18n.getMessage(key, list);
    return fill(msg || fallback || key);
  } catch (e) {
    return fill(fallback || key);
  }
}

// Listen for messages from background script.
// Guarded against double-registration: the background script injects
// content.js on demand into pages opened before install/update.
if (!window.__hotkeyChainContentLoaded) {
  window.__hotkeyChainContentLoaded = true;
  chrome.runtime.onMessage.addListener(handleBackgroundMessage);
  loadContentLocaleOverride();
  chrome.storage.onChanged.addListener((changes, area) => {
    if (area === "local" && changes.localeOverride) loadContentLocaleOverride();
  });
}

function handleBackgroundMessage(request, sender, sendResponse) {
  const action = request.action;

  // Asks the user and answers later, so the message channel must stay open
  if (action === "confirm") {
    (async () => {
      try {
        const confirmed = await showConfirmDialog(request.text);
        sendResponse({ success: true, confirmed });
      } catch (e) {
        sendResponse({ success: false, confirmed: false });
      }
    })();
    return true;
  }

  if (action === "prompt_input") {
    (async () => {
      try {
        const result = await showPromptDialog(request.text, request.defaultValue);
        sendResponse({ success: true, confirmed: result.confirmed, value: result.value });
      } catch (e) {
        sendResponse({ success: false, confirmed: false, value: "" });
      }
    })();
    return true;
  }

  if (action === "pick_element") {
    (async () => {
      try {
        const result = await startElementPickerOverlay();
        sendResponse({ success: true, cancelled: result.cancelled, selector: result.selector });
      } catch (e) {
        sendResponse({ success: false, cancelled: true, selector: "" });
      }
    })();
    return true;
  }

  let actionOutput = "";
  try {
    switch (action) {
      case "scroll_to_top":
        window.scrollTo({ top: 0, behavior: "smooth" });
        break;

      case "scroll_to_bottom":
        // documentElement covers pages where body doesn't carry the scroll height
        window.scrollTo({ top: Math.max(document.body.scrollHeight, document.documentElement.scrollHeight), behavior: "smooth" });
        break;

      case "scroll_page_up":
        window.scrollBy({ top: -window.innerHeight * 0.9, behavior: "smooth" });
        break;

      case "scroll_page_down":
        window.scrollBy({ top: window.innerHeight * 0.9, behavior: "smooth" });
        break;

      case "copy_url":
        actionOutput = window.location.href;
        copyToClipboard(actionOutput);
        showNotification(t("content_urlCopied", "URL copied to clipboard"));
        break;

      case "copy_title":
        actionOutput = document.title;
        copyToClipboard(actionOutput);
        showNotification(t("content_titleCopied", "Title copied to clipboard"));
        break;

      case "copy_as_markdown":
        actionOutput = `[${document.title}](${window.location.href})`;
        copyToClipboard(actionOutput);
        showNotification(t("content_markdownCopied", "Markdown link copied to clipboard"));
        break;

      case "copy_text":
        actionOutput = request.text || "";
        copyToClipboard(actionOutput);
        showNotification(t("content_textCopied", "Copied to clipboard"));
        break;

      case "copy_selected_text": {
        const selection = String(window.getSelection()).trim();
        actionOutput = selection;
        if (selection) {
          copyToClipboard(selection);
          showNotification(t("content_selectionCopied", "Selection copied to clipboard"));
        } else {
          showNotification(t("content_noSelection", "No text selected"), true);
        }
        break;
      }

      case "toggle_dark_mode":
        toggleDarkMode();
        break;

      case "media_play_pause": {
        const media = findMediaElements();
        if (!media.length) {
          showNotification(t("content_noMedia", "No media found on this page"), true);
          break;
        }
        const playing = media.filter((m) => !m.paused);
        if (playing.length) {
          playing.forEach((m) => m.pause());
        } else {
          media.forEach((m) => m.play().catch(() => {}));
        }
        break;
      }

      case "media_play": {
        // 只播放、不切换。media_play_pause 是 toggle，把它放进「播放 + 全屏」这类
        // 组合动作里，正在播的视频反而会被暂停 —— 组合场景需要一个幂等的播放。
        const media = findMediaElements();
        if (!media.length) {
          showNotification(t("content_noMedia", "No media found on this page"), true);
          break;
        }
        media.forEach((m) => m.play().catch(() => {}));
        break;
      }

      case "media_speed_up":
      case "media_speed_down":
      case "media_speed_reset": {
        const media = findMediaElements();
        if (!media.length) {
          showNotification(t("content_noMedia", "No media found on this page"), true);
          break;
        }
        let rate = media[0].playbackRate;
        if (action === "media_speed_up") rate = Math.min(rate + 0.25, 4);
        else if (action === "media_speed_down") rate = Math.max(rate - 0.25, 0.25);
        else rate = 1;
        media.forEach((m) => (m.playbackRate = rate));
        showNotification(t("content_playbackRate", "Playback speed: $1x", String(rate)));
        break;
      }

      case "toggle_fullscreen":
        toggleFullscreen();
        break;

      case "print_page":
        window.print();
        break;

      case "toggle_design_mode": {
        const isEditing = document.designMode === "on";
        document.designMode = isEditing ? "off" : "on";
        showNotification(isEditing ? t("content_designModeOff", "Design mode disabled") : t("content_designModeOn", "Design mode enabled"));
        break;
      }

      case "copy_page_html": {
        const html = document.documentElement ? document.documentElement.outerHTML : "";
        actionOutput = html;
        copyToClipboard(html);
        showNotification(t("content_pageHtmlCopied", "Page HTML copied to clipboard"));
        break;
      }

      case "extract_all_links": {
        const links = Array.from(document.querySelectorAll("a[href]"))
          .map((a) => {
            const text = (a.textContent || "").trim().replace(/[\r\n\t]+/g, " ");
            const href = a.href;
            return text ? `[${text}](${href})` : href;
          })
          .filter((v, i, arr) => v && arr.indexOf(v) === i);
        actionOutput = links.join("\n");
        if (links.length) {
          // noCopy：只要输出、不要剪贴板。模板里常把多个提取结果合并后再复制，
          // 这里先复制一次既多余，又会让「已复制」的提示变成误导。
          if (!request.noCopy) {
            copyToClipboard(actionOutput);
            showNotification(t("content_linksExtracted", "Links copied to clipboard"));
          }
        } else {
          showNotification(t("content_noLinksFound", "No links found on page"), true);
        }
        break;
      }

      case "extract_all_images": {
        const imgs = Array.from(document.querySelectorAll("img[src]"))
          .map((img) => img.src)
          .filter((src, i, arr) => src && /^https?:/i.test(src) && arr.indexOf(src) === i);
        actionOutput = imgs.join("\n");
        if (imgs.length) {
          if (!request.noCopy) {
            copyToClipboard(actionOutput);
            showNotification(t("content_imagesExtracted", "Image URLs copied to clipboard"));
          }
        } else {
          showNotification(t("content_noImagesFound", "No images found on page"), true);
        }
        break;
      }

      case "click_element": {
        const sel = String(request.selector || "").trim();
        const textMatch = String(request.textMatch || "").trim().toLowerCase();
        let target = null;
        if (sel) {
          try {
            target = document.querySelector(sel);
          } catch (e) {
            showNotification(t("content_invalidSelector", "Invalid CSS selector"), true);
            sendResponse({ success: false, error: "Invalid CSS selector" });
            return;
          }
        }
        if (!target && textMatch) {
          const candidates = document.querySelectorAll('button, a, [role="button"], input[type="submit"], input[type="button"], summary, label');
          target = [...candidates].find((el) => {
            const rect = el.getBoundingClientRect();
            if (rect.width === 0 && rect.height === 0) return false;
            const txt = (el.innerText || el.value || el.getAttribute("aria-label") || "").trim().toLowerCase();
            return txt.includes(textMatch);
          }) || null;
        }
        if (!target) {
          showNotification(t("content_elementNotFound", "Element not found"), true);
          sendResponse({ success: false, error: "Element not found" });
          return;
        }
        target.scrollIntoView({ behavior: "smooth", block: "center" });
        target.click();
        actionOutput = (target.innerText || target.value || target.getAttribute("aria-label") || "").trim();
        break;
      }

      case "fill_input": {
        const sel = String(request.selector || "").trim();
        let target = null;
        if (sel) {
          try {
            target = document.querySelector(sel);
          } catch (e) {
            showNotification(t("content_invalidSelector", "Invalid CSS selector"), true);
            sendResponse({ success: false, error: "Invalid CSS selector" });
            return;
          }
        }
        if (!target) {
          showNotification(t("content_elementNotFound", "Element not found"), true);
          sendResponse({ success: false, error: "Element not found" });
          return;
        }
        const val = String(request.text ?? "");
        target.focus();
        if (target.isContentEditable) {
          target.textContent = val;
        } else {
          const proto = target.tagName === "TEXTAREA" ? window.HTMLTextAreaElement?.prototype : window.HTMLInputElement?.prototype;
          const nativeSet = proto && Object.getOwnPropertyDescriptor(proto, "value")?.set;
          if (nativeSet) nativeSet.call(target, val);
          else target.value = val;
        }
        target.dispatchEvent(new Event("input", { bubbles: true }));
        target.dispatchEvent(new Event("change", { bubbles: true }));
        actionOutput = val;
        break;
      }

      case "extract_selector": {
        const sel = String(request.selector || "").trim();
        let nodes = [];
        if (sel) {
          try {
            nodes = Array.from(document.querySelectorAll(sel));
          } catch (e) {
            showNotification(t("content_invalidSelector", "Invalid CSS selector"), true);
            sendResponse({ success: false, error: "Invalid CSS selector" });
            return;
          }
        }
        const topNodes = nodes.filter((el) => !nodes.some((other) => other !== el && other.contains(el)));
        const items = topNodes
          .map((el) => (el.innerText || el.textContent || el.value || "").trim())
          .filter(Boolean);
        actionOutput = items.join("\n");
        if (!actionOutput) {
          showNotification(t("content_elementNotFound", "Element not found"), true);
          sendResponse({ success: false, error: "Element not found" });
          return;
        }
        if (!request.noCopy) {
          copyToClipboard(actionOutput);
          showNotification(t("content_textCopied", "Copied to clipboard"));
        }
        break;
      }

      case "inject_css": {
        const rawId = String(request.styleId || "default").replace(/[^a-zA-Z0-9_-]/g, "_");
        const styleElId = `hotkey-chain-user-css-${rawId}`;
        const existing = document.getElementById(styleElId);
        if (existing) {
          existing.remove();
          showNotification(t("content_cssRemoved", "Custom CSS removed"));
        } else {
          const style = document.createElement("style");
          style.id = styleElId;
          style.textContent = String(request.css || "");
          (document.head || document.documentElement).appendChild(style);
          showNotification(t("content_cssApplied", "Custom CSS applied"));
        }
        break;
      }

      case "chain_progress":
        showChainProgress(request);
        break;

      case "show_extension_notification":
        // 显示扩展激活通知
        showNotification(request.message || `${t("menu_executeDefault", "已尝试激活扩展")}: ${request.extensionName}`, request.isError || false);
        break;

      case "show_extension_info_modal":
        // 显示扩展详细信息模态框
        showExtensionInfoModal(request.extensionName, request.extensionInfo);
        break;

      default:
        console.warn(`Unknown content script action: ${action}`);
    }

    sendResponse({ success: true, output: actionOutput });
  } catch (error) {
    console.error(`Error executing content script action ${action}:`, error);
    sendResponse({ success: false, error: error.message });
  }
}

// Copy text to clipboard
async function copyToClipboard(text) {
  try {
    // 尝试使用现代 Clipboard API
    if (navigator.clipboard && window.isSecureContext) {
      await navigator.clipboard.writeText(text);
    } else {
      // 使用传统方法作为备用
      await fallbackCopyToClipboard(text);
    }
  } catch (error) {
    console.error("Failed to copy to clipboard:", error);
    // 再次尝试备用方法
    try {
      await fallbackCopyToClipboard(text);
    } catch (fallbackError) {
      console.error("All copy methods failed:", fallbackError);
      showNotification(t("content_copyFailed", "复制失败，请手动复制"), true);
    }
  }
}

// 备用复制方法
async function fallbackCopyToClipboard(text) {
  return new Promise((resolve, reject) => {
    // 创建临时文本区域
    const textArea = document.createElement("textarea");
    textArea.value = text;

    // 设置样式以确保不可见
    textArea.style.position = "fixed";
    textArea.style.left = "-999999px";
    textArea.style.top = "-999999px";
    textArea.style.opacity = "0";
    textArea.style.pointerEvents = "none";
    textArea.style.zIndex = "-1";

    document.body.appendChild(textArea);

    try {
      textArea.focus();
      textArea.select();

      // 尝试使用 execCommand
      const successful = document.execCommand("copy");

      if (successful) {
        resolve();
      } else {
        reject(new Error("execCommand failed"));
      }
    } catch (error) {
      reject(error);
    } finally {
      textArea.remove();
    }
  });
}

// Collect controllable media elements (video/audio, including inside open shadow roots is out of scope)
function findMediaElements() {
  return [...document.querySelectorAll("video, audio")];
}

// Toggle a CSS-filter based dark mode on the page
function toggleDarkMode() {
  const styleId = "hotkey-chain-dark-mode-style";
  const existing = document.getElementById(styleId);
  if (existing) {
    existing.remove();
    showNotification(t("content_darkModeOff", "Dark mode off"));
  } else {
    const style = document.createElement("style");
    style.id = styleId;
    style.textContent = `
      html { filter: invert(1) hue-rotate(180deg) !important; background: #111 !important; }
      img, video, canvas, picture, svg, iframe, embed, object {
        filter: invert(1) hue-rotate(180deg) !important;
      }
    `;
    document.documentElement.appendChild(style);
    showNotification(t("content_darkModeOn", "Dark mode on"));
  }
}

// Toggle fullscreen mode
function toggleFullscreen() {
  if (!document.fullscreenElement) {
    // Enter fullscreen
    const element = document.documentElement;
    if (element.requestFullscreen) {
      element.requestFullscreen();
    } else if (element.webkitRequestFullscreen) {
      element.webkitRequestFullscreen();
    } else if (element.msRequestFullscreen) {
      element.msRequestFullscreen();
    }
  } else {
    // Exit fullscreen
    if (document.exitFullscreen) {
      document.exitFullscreen();
    } else if (document.webkitExitFullscreen) {
      document.webkitExitFullscreen();
    } else if (document.msExitFullscreen) {
      document.msExitFullscreen();
    }
  }
}

// Show notification
// --- 执行进度 HUD ---
//
// 链在后台跑，用户盯着页面却看不到任何反馈：工具栏徽章只有一个小图标，
// 页面里什么都没有。长链尤其难判断是卡住了还是快跑完了。
// 这个 HUD 显示「哪条链、第几步 / 共几步、正在做什么」，并给一个「停止」入口。
//
// 位置选左下角：页内提示（showNotification）占了右上角且会堆叠，
// 右下角又是客服球 / cookie 条的地盘。
const CHAIN_PROGRESS_ID = "hotkey-chain-progress";
let chainProgressTimer = null;

function removeChainProgress() {
  clearTimeout(chainProgressTimer);
  chainProgressTimer = null;
  const el = document.getElementById(CHAIN_PROGRESS_ID);
  if (el && el.parentNode) el.parentNode.removeChild(el);
}

// 用 DOM API 构建而不是 innerHTML：链名是用户自己填的，动作名来自 locale 文件，
// 都直接拼进 innerHTML 就等于给自己开一个注入口。
//
// 版式把**动作名放主行**：用户最想知道的是「现在在做什么」，
// 链名和计数退到次要位置。
function buildChainProgressEl() {
  const el = document.createElement("div");
  el.id = CHAIN_PROGRESS_ID;
  el.style.cssText = `
    position: fixed;
    left: 20px;
    bottom: 20px;
    min-width: 250px;
    max-width: 340px;
    background: rgba(28, 29, 40, 0.95);
    backdrop-filter: blur(12px);
    -webkit-backdrop-filter: blur(12px);
    border: 1px solid rgba(255, 255, 255, 0.14);
    color: #fff;
    padding: 12px 14px;
    border-radius: 12px;
    font-family: system-ui, -apple-system, "Segoe UI", Arial, sans-serif;
    font-size: 13px;
    line-height: 1.45;
    z-index: 2147483645;
    box-shadow: 0 12px 32px -10px rgba(20,18,45,.55);
    transition: opacity 0.3s ease;
    pointer-events: auto;
  `;

  const head = document.createElement("div");
  head.style.cssText = "display:flex;align-items:center;gap:10px;margin-bottom:8px;";

  const name = document.createElement("div");
  name.dataset.role = "name";
  name.style.cssText =
    "flex:1;min-width:0;font-weight:600;font-size:14px;color:#fff;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;";

  // 长链跑到一半想停下来，原来只能等它跑完（或去设置页找）。HUD 就在眼前，
  // 把「停止」放在同一行：看得见、点得到，也不用猜这条链还要跑多久。
  const stop = document.createElement("button");
  stop.dataset.role = "stop";
  stop.type = "button";
  stop.textContent = t("hud_stop", "Stop");
  stop.style.cssText =
    "flex-shrink:0;appearance:none;border:1px solid rgba(255,255,255,.28);background:rgba(255,255,255,.10);color:#fff;font:inherit;font-size:12px;font-weight:600;line-height:1;padding:5px 10px;border-radius:8px;cursor:pointer;";
  stop.addEventListener("mouseenter", () => { stop.style.background = "rgba(255,255,255,.20)"; });
  stop.addEventListener("mouseleave", () => { if (!stop.disabled) stop.style.background = "rgba(255,255,255,.10)"; });
  stop.addEventListener("click", () => {
    if (stop.disabled) return;
    stop.disabled = true;
    stop.style.cursor = "default";
    stop.style.opacity = ".6";
    stop.textContent = t("hud_stopping", "Stopping…");
    try {
      Promise.resolve(chrome.runtime.sendMessage({ action: "cancelChainRun" })).catch(() => {});
    } catch (e) {
      // 上下文失效（扩展刚更新）：无事可做，链会自己跑完
    }
  });
  head.append(name, stop);

  const track = document.createElement("div");
  track.style.cssText = "height:4px;border-radius:999px;background:rgba(255,255,255,.18);overflow:hidden;margin-bottom:8px;";
  const bar = document.createElement("div");
  bar.dataset.role = "bar";
  bar.style.cssText = "height:100%;width:0%;border-radius:999px;transition:width .2s ease;";
  track.appendChild(bar);

  const meta = document.createElement("div");
  meta.dataset.role = "meta";
  meta.style.cssText = "color:#c7c9d9;font-size:12px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;";

  el.append(head, track, meta);
  return el;
}

function showChainProgress(payload) {
  const {
    phase = "step",
    chainName = "",
    index = 0,
    total = 0,
    actionType = "",
    actionName = "",
    hadErrors = false,
    cancelled = false,
  } = payload || {};

  // 结束：先切到结果态，停一下再淡出，否则最后一步一闪而过
  if (phase === "end") {
    const existing = document.getElementById(CHAIN_PROGRESS_ID);
    if (!existing) return;
    paintChainProgress(existing, { chainName, index, total, phase: "end", hadErrors, cancelled });
    clearTimeout(chainProgressTimer);
    chainProgressTimer = setTimeout(() => {
      const el = document.getElementById(CHAIN_PROGRESS_ID);
      if (!el) return;
      el.style.opacity = "0";
      chainProgressTimer = setTimeout(removeChainProgress, 300);
    }, hadErrors || cancelled ? 2600 : 1200);
    return;
  }

  clearTimeout(chainProgressTimer);
  chainProgressTimer = null;
  let el = document.getElementById(CHAIN_PROGRESS_ID);
  if (!el) {
    el = buildChainProgressEl();
    (document.body || document.documentElement).appendChild(el);
  }
  el.style.opacity = "1";
  paintChainProgress(el, { chainName, index, total, actionType, actionName, phase });
}

function paintChainProgress(el, { chainName, index, total, actionType, actionName, phase, hadErrors, cancelled }) {
  const pct = total > 0 ? Math.min(100, Math.round((index / total) * 100)) : 0;
  const done = phase === "end";
  const accent = done ? (cancelled ? "#fbbf24" : hadErrors ? "#f87171" : "#4ade80") : "#93c5fd";
  const shown = Math.min(index, total);

  // 「停止」只在真的还在跑时给；跑完了它没有意义。
  // 上一条链淡出前可能还在原地，所以第 1 步要把按钮恢复成可点状态。
  const stop = el.querySelector('[data-role="stop"]');
  if (stop) {
    if (done) {
      stop.style.display = "none";
    } else {
      stop.style.display = "";
      if (index === 1) {
        stop.disabled = false;
        stop.style.cursor = "pointer";
        stop.style.opacity = "1";
        stop.textContent = t("hud_stop", "Stop");
      }
    }
  }

  const bar = el.querySelector('[data-role="bar"]');
  bar.style.width = `${pct}%`;
  bar.style.background = accent;

  // 主行：正在做什么（结束时显示结果态）
  let label;
  if (done) {
    if (cancelled) label = t("progress_cancelled", "Stopped");
    else label = hadErrors ? t("progress_failed", "Finished with errors") : t("progress_done", "Done");
  } else if (actionName) {
    // 后台已经按用户选的语言解析好了，直接用
    label = actionName;
  } else if (actionType) {
    // 兜底：自己查 locale（key 就是 actionName_<type>）
    label = t(`actionName_${actionType}`, actionType);
  } else {
    label = t("progress_starting", "Starting…");
  }
  const nameEl = el.querySelector('[data-role="name"]');
  nameEl.textContent = label;
  nameEl.style.color = done ? accent : "#fff";

  // 次要行：哪条链 · 第几步
  const meta = [chainName || t("extName", "Hotkey Chain"), `${shown}/${total}`].join(" · ");
  el.querySelector('[data-role="meta"]').textContent = meta;
}

function showNotification(message, isError = false, duration = 2500) {
  // Create notification element
  const notification = document.createElement("div");
  notification.textContent = message;

  // 与选项页同一套色板和圆角，让页内提示看得出是同一个扩展发的。
  // 字体只能用系统栈：宿主页面加载不到扩展自带的字体文件。
  notification.style.cssText = `
    position: fixed;
    top: 20px;
    right: 20px;
    background: ${isError ? "#e11d48" : "rgba(28, 29, 40, 0.95)"};
    backdrop-filter: blur(12px);
    -webkit-backdrop-filter: blur(12px);
    border: 1px solid ${isError ? "rgba(255, 255, 255, 0.25)" : "rgba(255, 255, 255, 0.14)"};
    color: #fff;
    padding: 12px 18px;
    border-radius: 12px;
    font-family: system-ui, -apple-system, "Segoe UI", Arial, sans-serif;
    font-size: 14px;
    font-weight: 500;
    line-height: 1.45;
    z-index: 2147483646;
    box-shadow: 0 12px 32px -10px rgba(20,18,45,.55);
    transition: opacity 0.3s ease;
    max-width: 320px;
    word-wrap: break-word;
  `;

  document.body.appendChild(notification);

  // Remove notification after specified duration
  setTimeout(() => {
    notification.style.opacity = "0";
    setTimeout(() => {
      if (notification.parentNode) {
        notification.parentNode.removeChild(notification);
      }
    }, 300);
  }, duration);
}


// Ask the user to confirm before the chain continues. Resolves true (continue)
// or false (cancel). A page-drawn dialog, not window.confirm(), because a
// native modal blocks the page and cannot be dismissed by the extension.
function showConfirmDialog(message) {
  return new Promise((resolve) => {
    // Singleton: a second confirm must not stack overlays or leak listeners
    const prior = document.getElementById("hotkey-chain-confirm-modal");
    if (prior && typeof prior.__hotkeyChainClose === "function") prior.__hotkeyChainClose(false);

    const overlay = document.createElement("div");
    overlay.id = "hotkey-chain-confirm-modal";
    overlay.style.cssText = `
      position: fixed !important; top: 0 !important; left: 0 !important;
      width: 100% !important; height: 100% !important;
      background: rgba(0, 0, 0, 0.5) !important; z-index: 2147483647 !important;
      display: flex !important; align-items: center !important; justify-content: center !important;
      font-family: system-ui, Arial, sans-serif !important;
    `;

    const modal = document.createElement("div");
    modal.style.cssText = `
      background: #fff !important; border-radius: 18px !important; padding: 24px !important;
      max-width: 420px !important; box-shadow: 0 30px 70px -20px rgba(20, 18, 45, .5) !important;
      color: #1c1d28 !important; font-size: 15px !important; line-height: 1.55 !important;
    `;

    const text = document.createElement("div");
    text.textContent = message || t("confirm_defaultText", "Continue?");
    text.style.cssText =
      "margin: 0 0 20px 0 !important; white-space: pre-wrap !important; word-wrap: break-word !important; color: #1c1d28 !important; font-weight: 600 !important;";

    const buttons = document.createElement("div");
    buttons.style.cssText = "display: flex !important; gap: 8px !important; justify-content: flex-end !important;";

    const buttonBase = `
      border: none !important; padding: 9px 18px !important; border-radius: 10px !important;
      cursor: pointer !important; font-size: 14px !important; font-weight: 600 !important;
      font-family: inherit !important;
    `;
    const cancelButton = document.createElement("button");
    cancelButton.textContent = t("content_cancel", "Cancel");
    cancelButton.style.cssText = `${buttonBase} background: #eef0f7 !important; color: #6b6e80 !important;`;
    const okButton = document.createElement("button");
    okButton.textContent = t("content_continue", "Continue");
    // 品牌紫，和选项页的主按钮同一个色；原来是 Google 蓝，看着不像同一个产品
    okButton.style.cssText = `${buttonBase} background: #6155f5 !important; color: #fff !important; box-shadow: 0 8px 16px -7px rgba(97,85,245,.6) !important;`;

    // Resolve exactly once, then tear everything down
    let settled = false;
    const close = (confirmed) => {
      if (settled) return;
      settled = true;
      clearTimeout(timeout);
      document.removeEventListener("keydown", onKeyDown, true);
      overlay.remove();
      resolve(confirmed);
    };
    // Auto-cancel so an unseen dialog (a scheduled chain firing on a background
    // tab) cannot pin the chain — and the worker keeping it alive — forever
    const timeout = setTimeout(() => close(false), 5 * 60 * 1000);
    const onKeyDown = (e) => {
      if (e.key === "Escape") {
        e.preventDefault();
        close(false);
      } else if (e.key === "Enter") {
        e.preventDefault();
        close(true);
      }
    };
    // Capture phase: pages with their own key handlers must not swallow Esc/Enter
    document.addEventListener("keydown", onKeyDown, true);
    cancelButton.onclick = () => close(false);
    okButton.onclick = () => close(true);
    overlay.onclick = (e) => {
      if (e.target === overlay) close(false);
    };
    overlay.__hotkeyChainClose = close;

    buttons.append(cancelButton, okButton);
    modal.append(text, buttons);
    overlay.appendChild(modal);
    document.body.appendChild(overlay);
    okButton.focus();
  });
}

// Show extension info modal
function showExtensionInfoModal(extensionName, extensionInfo) {

  try {
    // 创建模态框背景
    const modalOverlay = document.createElement("div");
    modalOverlay.id = "hotkey-chain-info-modal";
    modalOverlay.style.cssText = `
      position: fixed !important;
      top: 0 !important;
      left: 0 !important;
      width: 100% !important;
      height: 100% !important;
      background: rgba(20, 18, 45, 0.55) !important;
      z-index: 2147483647 !important;
      display: flex !important;
      align-items: center !important;
      justify-content: center !important;
      font-family: system-ui, -apple-system, "Segoe UI", Arial, sans-serif !important;
    `;

    // 创建模态框内容
    const modal = document.createElement("div");
    modal.style.cssText = `
      background: #fff !important;
      border-radius: 18px !important;
      padding: 24px !important;
      max-width: 500px !important;
      max-height: 70vh !important;
      overflow-y: auto !important;
      box-shadow: 0 30px 70px -20px rgba(20, 18, 45, .5) !important;
      color: #1c1d28 !important;
      position: relative !important;
    `;

    // 标题
    const title = document.createElement("h3");
    // 标题就是这个扩展本身。原来挂的是「调用扩展」——那是另一个动作的名字，
    // 和这个「显示扩展信息」的弹窗没关系。
    title.textContent = extensionName;
    title.style.cssText = `
      margin: 0 0 16px 0 !important;
      color: #1c1d28 !important;
      font-size: 17px !important;
      font-weight: 700 !important;
      border-bottom: 1px solid #ececf2 !important;
      padding-bottom: 10px !important;
      font-family: inherit !important;
    `;

    // 信息内容
    const infoContent = document.createElement("pre");
    infoContent.textContent = extensionInfo;
    infoContent.style.cssText = `
      white-space: pre-wrap !important;
      word-wrap: break-word !important;
      font-family: 'Consolas', 'Monaco', 'Courier New', monospace !important;
      font-size: 14px !important;
      line-height: 1.5 !important;
      background: #eef0f7 !important;
      padding: 16px !important;
      border-radius: 10px !important;
      border: 1px solid #e2e3ec !important;
      margin: 0 0 20px 0 !important;
      color: #1c1d28 !important;
    `;

    // 关闭按钮
    const closeButton = document.createElement("button");
    closeButton.textContent = t("content_close", "Close");
    closeButton.style.cssText = `
      background: #6155f5 !important;
      color: #fff !important;
      border: none !important;
      padding: 9px 18px !important;
      border-radius: 10px !important;
      cursor: pointer !important;
      font-size: 14px !important;
      font-weight: 600 !important;
      font-family: inherit !important;
      float: right !important;
    `;

    // 点击关闭按钮或背景关闭模态框
    const closeModal = () => {
      try {
        if (modalOverlay && modalOverlay.parentNode) {
          modalOverlay.parentNode.removeChild(modalOverlay);
        }
        document.removeEventListener("keydown", handleKeyPress);
      } catch (error) {
        console.error("Error closing modal:", error);
      }
    };

    closeButton.onclick = closeModal;
    modalOverlay.onclick = (e) => {
      if (e.target === modalOverlay) {
        closeModal();
      }
    };

    // ESC键关闭
    const handleKeyPress = (e) => {
      if (e.key === "Escape") {
        closeModal();
      }
    };
    document.addEventListener("keydown", handleKeyPress);
    // Expose the closer so a re-open can dismiss the previous instance (and its listener)
    modalOverlay.__hotkeyChainClose = closeModal;

    // 组装模态框
    modal.appendChild(title);
    modal.appendChild(infoContent);
    modal.appendChild(closeButton);
    modalOverlay.appendChild(modal);

    // Singleton: if a modal is already open, close it first so we never stack
    // overlays or leak its document keydown listener.
    const prior = document.getElementById("hotkey-chain-info-modal");
    if (prior && prior !== modalOverlay && typeof prior.__hotkeyChainClose === "function") {
      prior.__hotkeyChainClose();
    }

    // 显示模态框
    document.body.appendChild(modalOverlay);

  } catch (error) {
    console.error("Failed to create extension info modal:", error);
    // 备用方案：显示简单通知
    showNotification(`${extensionName}\n${extensionInfo}`, false, 5000);
  }
}

// Runtime input dialog for the prompt_input action (DOM API + textContent only)
function showPromptDialog(message, defaultValue = "") {
  return new Promise((resolve) => {
    const prior = document.getElementById("hotkey-chain-prompt-modal");
    if (prior && typeof prior.__hotkeyChainClose === "function") prior.__hotkeyChainClose(false);

    const overlay = document.createElement("div");
    overlay.id = "hotkey-chain-prompt-modal";
    overlay.style.cssText = `
      position: fixed !important; top: 0 !important; left: 0 !important;
      width: 100% !important; height: 100% !important;
      background: rgba(14, 15, 18, 0.52) !important; z-index: 2147483647 !important;
      display: flex !important; align-items: center !important; justify-content: center !important;
      font-family: system-ui, -apple-system, "Segoe UI", Arial, sans-serif !important;
    `;

    const modal = document.createElement("div");
    modal.style.cssText = `
      background: #ffffff !important; border-radius: 14px !important; padding: 20px !important;
      width: min(420px, 90vw) !important; box-shadow: 0 24px 60px -16px rgba(14, 15, 18, 0.45) !important;
      border: 1px solid #e5e5df !important; color: #18181b !important;
    `;

    const label = document.createElement("div");
    label.textContent = message || t("prompt_defaultText", "Enter value");
    label.style.cssText =
      "margin: 0 0 12px 0 !important; font-size: 14px !important; font-weight: 600 !important; color: #18181b !important;";

    const input = document.createElement("input");
    input.type = "text";
    input.value = defaultValue || "";
    input.style.cssText = `
      width: 100% !important; box-sizing: border-box !important; padding: 9px 11px !important;
      border: 1px solid #d4d4cc !important; border-radius: 8px !important; font-size: 14px !important;
      margin: 0 0 16px 0 !important; color: #18181b !important; background: #ffffff !important;
      outline: none !important; font-family: inherit !important;
    `;

    const buttons = document.createElement("div");
    buttons.style.cssText = "display: flex !important; gap: 8px !important; justify-content: flex-end !important;";

    const buttonBase = `
      border: none !important; padding: 8px 16px !important; border-radius: 8px !important;
      cursor: pointer !important; font-size: 13px !important; font-weight: 600 !important;
      font-family: inherit !important;
    `;
    const cancelBtn = document.createElement("button");
    cancelBtn.type = "button";
    cancelBtn.textContent = t("content_cancel", "Cancel");
    cancelBtn.style.cssText = `${buttonBase} background: #efefea !important; color: #52525b !important;`;

    const okBtn = document.createElement("button");
    okBtn.type = "button";
    okBtn.textContent = t("content_continue", "Continue");
    okBtn.style.cssText = `${buttonBase} background: #4338ca !important; color: #ffffff !important;`;

    let settled = false;
    const close = (confirmed) => {
      if (settled) return;
      settled = true;
      clearTimeout(timeout);
      document.removeEventListener("keydown", onKeyDown, true);
      const val = input.value;
      overlay.remove();
      resolve({ confirmed, value: confirmed ? val : "" });
    };
    const timeout = setTimeout(() => close(false), 5 * 60 * 1000);
    const onKeyDown = (e) => {
      if (e.key === "Escape") {
        e.preventDefault();
        close(false);
      } else if (e.key === "Enter") {
        e.preventDefault();
        close(true);
      }
    };
    document.addEventListener("keydown", onKeyDown, true);
    cancelBtn.onclick = () => close(false);
    okBtn.onclick = () => close(true);
    overlay.onclick = (e) => {
      if (e.target === overlay) close(false);
    };
    overlay.__hotkeyChainClose = close;

    buttons.append(cancelBtn, okBtn);
    modal.append(label, input, buttons);
    overlay.appendChild(modal);
    document.body.appendChild(overlay);
    input.focus();
    input.select();
  });
}

// Compute a concise, unique CSS selector for a picked page element
function computeUniqueSelector(el) {
  if (!el || el.nodeType !== 1) return "";
  const esc = (s) => (window.CSS && CSS.escape ? CSS.escape(s) : String(s).replace(/([^\w-])/g, "\\$1"));
  const isUnique = (sel) => {
    try {
      return document.querySelectorAll(sel).length === 1;
    } catch {
      return false;
    }
  };
  if (el.id) {
    const idSel = `#${esc(el.id)}`;
    if (isUnique(idSel)) return idSel;
  }
  for (const attr of ["data-testid", "name", "aria-label"]) {
    const val = el.getAttribute(attr);
    if (val) {
      const attrSel = `${el.tagName.toLowerCase()}[${attr}="${val.replace(/"/g, '\\"')}"]`;
      if (isUnique(attrSel)) return attrSel;
    }
  }
  const parts = [];
  let cur = el;
  while (cur && cur.nodeType === 1 && cur !== document.documentElement && parts.length < 5) {
    let part = cur.tagName.toLowerCase();
    if (cur.id) {
      part = `#${esc(cur.id)}`;
      parts.unshift(part);
      const joined = parts.join(" > ");
      if (isUnique(joined)) return joined;
      break;
    }
    const classes = [...cur.classList].filter((c) => c && !/^(active|hover|focus|open|show|selected)$/i.test(c)).slice(0, 2);
    if (classes.length) {
      part += "." + classes.map(esc).join(".");
    }
    const parent = cur.parentElement;
    if (parent) {
      const siblings = [...parent.children].filter((c) => c.tagName === cur.tagName);
      if (siblings.length > 1) {
        part += `:nth-of-type(${siblings.indexOf(cur) + 1})`;
      }
    }
    parts.unshift(part);
    const candidate = parts.join(" > ");
    if (isUnique(candidate)) return candidate;
    cur = parent;
  }
  return parts.join(" > ");
}

// Interactive visual element picker overlay (DOM API + textContent only)
function startElementPickerOverlay() {
  return new Promise((resolve) => {
    const prior = document.getElementById("hotkey-chain-picker-root");
    if (prior && typeof prior.__hotkeyChainCancel === "function") prior.__hotkeyChainCancel();

    const root = document.createElement("div");
    root.id = "hotkey-chain-picker-root";
    root.style.cssText = "position: fixed !important; inset: 0 !important; pointer-events: none !important; z-index: 2147483647 !important;";

    const box = document.createElement("div");
    box.style.cssText = `
      position: fixed !important; display: none !important; pointer-events: none !important;
      border: 2px solid #4338ca !important; background: rgba(67, 56, 202, 0.14) !important;
      border-radius: 4px !important; box-sizing: border-box !important;
    `;

    const banner = document.createElement("div");
    banner.style.cssText = `
      position: fixed !important; bottom: 16px !important; left: 50% !important; transform: translateX(-50%) !important;
      background: #18181b !important; color: #f4f4f6 !important; padding: 8px 14px !important;
      border-radius: 10px !important; font: 600 12px/1.4 ui-monospace, Menlo, Consolas, monospace !important;
      box-shadow: 0 12px 30px rgba(0, 0, 0, 0.35) !important; border: 1px solid #323645 !important;
      max-width: 85vw !important; white-space: nowrap !important; overflow: hidden !important; text-overflow: ellipsis !important;
    `;
    const defaultHint = t("picker_bannerHint", "Click an element to select · Esc to cancel");
    banner.textContent = defaultHint;

    root.append(box, banner);
    document.documentElement.appendChild(root);

    let lastTarget = null;
    let settled = false;
    const cleanup = () => {
      document.removeEventListener("mousemove", onMove, true);
      document.removeEventListener("click", onClick, true);
      document.removeEventListener("keydown", onKeyDown, true);
      clearTimeout(timeout);
      root.remove();
    };
    const finish = (cancelled, selector = "") => {
      if (settled) return;
      settled = true;
      cleanup();
      resolve({ cancelled, selector });
    };
    const onMove = (e) => {
      const el = document.elementFromPoint(e.clientX, e.clientY);
      if (!el || root.contains(el)) return;
      lastTarget = el;
      const r = el.getBoundingClientRect();
      box.style.display = "block";
      box.style.left = `${r.left}px`;
      box.style.top = `${r.top}px`;
      box.style.width = `${r.width}px`;
      box.style.height = `${r.height}px`;
      const sel = computeUniqueSelector(el);
      banner.textContent = sel ? `${sel}  (${defaultHint})` : defaultHint;
    };
    const onClick = (e) => {
      e.preventDefault();
      e.stopPropagation();
      e.stopImmediatePropagation();
      const el = lastTarget || e.target;
      const sel = computeUniqueSelector(el);
      finish(!sel, sel);
    };
    const onKeyDown = (e) => {
      if (e.key === "Escape") {
        e.preventDefault();
        e.stopPropagation();
        finish(true, "");
      }
    };
    const timeout = setTimeout(() => finish(true, ""), 2 * 60 * 1000);
    root.__hotkeyChainCancel = () => finish(true, "");

    document.addEventListener("mousemove", onMove, true);
    document.addEventListener("click", onClick, true);
    document.addEventListener("keydown", onKeyDown, true);
  });
}
