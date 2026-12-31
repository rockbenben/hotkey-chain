// Content Script for Hotkey Chain Extension

// Scan the live document locally so the HTML never leaves the page.
function collectFileLinks(doc) {
  const files = new Set();
  function add(raw) {
    if (!raw || raw.startsWith("#") || /^(?:data|blob|javascript|mailto):/i.test(raw)) return;
    try {
      const url = new URL(raw, doc.baseURI);
      if (!/^https?:$/.test(url.protocol) || url.username || url.password) return;
      if (!/\.[a-z0-9][a-z0-9_-]*$/i.test(decodeURIComponent(url.pathname))) return;
      url.hash = "";
      files.add(url.href);
    } catch { /* Ignore malformed references. */ }
  }
  const attrs = ["href", "src", "poster", "data-src", "data-original", "data-href"];
  const selectors = attrs.map(name => "[" + name + "]");
  for (const node of doc.querySelectorAll([...selectors, "[srcset]", "[data-srcset]", "object[data]"].join(","))) {
    if (node.localName === "base") continue;
    for (const attr of attrs) add(node.getAttribute(attr));
    if (node.localName === "object") add(node.getAttribute("data"));
    for (const attr of ["srcset", "data-srcset"]) {
      const candidates = node.getAttribute(attr) || "";
      for (const match of candidates.matchAll(/(?:^|,\s*)([^\s,]+)/g)) add(match[1]);
    }
  }
  // CSS backgrounds, inline JSON and quoted paths in custom attributes.
  const html = doc.documentElement.outerHTML.replaceAll("\\/", "/");
  for (const match of html.matchAll(/url\(\s*["']?([^"')\s]+)|["']((?:https?:\/\/|\/|\.\.?\/|[\w-]+\/)[^"'<>\\\s]+)["']/gi)) {
    add((match[1] || match[2]).replaceAll("&amp;", "&"));
  }
  return [...files].join("\n");
}

async function readContentMessages() {
  const response = await chrome.runtime.sendMessage({ action: "getLocaleMessages" });
  return response?.override;
}

if (!window.__hotkeyChainContentLoaded) {
  window.__hotkeyChainContentLoaded = loadLocaleMessages(undefined, readContentMessages);
  chrome.runtime.onMessage.addListener(handleBackgroundMessage);
  chrome.storage.onChanged.addListener((changes, area) => {
    if (area === "local" && changes.localeOverride) void loadLocaleMessages(changes.localeOverride.newValue || "auto", readContentMessages);
  });
}

function handleBackgroundMessage(request, sender, sendResponse) {
  if (sender?.id && sender.id !== chrome.runtime.id) return;
  const action = request?.action;
  if (!action || action === "dockRefresh") return;

  const fail = (key, fallback) => {
    const error = t(key, fallback);
    showNotification(error, true);
    sendResponse({ success: false, error });
  };

  let actionOutput = "";
  try {
    switch (action) {
      case "scroll_to_top":
      case "scroll_to_bottom":
      case "scroll_page_up":
      case "scroll_page_down": {
        window.__hcAutoScroll?.stop();
        const behavior = window.matchMedia("(prefers-reduced-motion: reduce)").matches ? "instant" : "smooth";
        if (action === "scroll_to_top" || action === "scroll_to_bottom") {
          const root = document.scrollingElement || document.documentElement;
          window.scrollTo({ top: action === "scroll_to_top" ? 0 : root.scrollHeight, behavior });
        } else {
          window.scrollBy({ top: window.innerHeight * (action === "scroll_page_up" ? -0.9 : 0.9), behavior });
        }
        break;
      }

      case "toggle_dark_mode":
        toggleDarkMode();
        break;

      case "media_play_pause":
      case "media_play": {
        const media = findMediaElements();
        if (!media.length) return fail("content_noMedia", "No media found on this page");
        if (action === "media_play_pause" && media.some(item => !item.paused)) {
          for (const item of media) if (!item.paused) item.pause();
          break;
        }
        (async () => {
          try {
            await Promise.any(media.map(async item => {
              if (item.paused) await item.play();
            }));
            sendResponse({ success: true });
          } catch {
            fail("content_playbackFailed", "Playback failed. Try starting playback on the page.");
          }
        })();
        return true;
      }

      case "media_pip": {
        (async () => {
          try {
            if (document.pictureInPictureElement) {
              await document.exitPictureInPicture();
              showNotification(t("content_pipExited", "Exited Picture-in-Picture"));
              sendResponse({ success: true });
              return;
            }
            const target = findPrimaryVideoElement();
            if (!target) {
              fail("content_noVideo", "No video found on this page");
              return;
            }
            if (!document.pictureInPictureEnabled) {
              fail("content_pipFailed", "Picture-in-Picture is not available on this page");
              return;
            }
            if (target.disablePictureInPicture) target.disablePictureInPicture = false;
            await target.requestPictureInPicture();
            showNotification(t("content_pipEntered", "Picture-in-Picture enabled"));
            sendResponse({ success: true });
          } catch {
            fail("content_pipFailed", "Picture-in-Picture failed. Start the video on the page and try again.");
          }
        })();
        return true;
      }

      case "media_speed_up":
      case "media_speed_down":
      case "media_speed_reset": {
        const media = findMediaElements();
        if (!media.length) return fail("content_noMedia", "No media found on this page");
        const delta = action === "media_speed_up" ? 0.25 : -0.25;
        for (const item of media) {
          item.playbackRate = action === "media_speed_reset" ? 1 : Math.max(0.25, Math.min(4, item.playbackRate + delta));
        }
        const current = media.find(item => !item.paused) || media[0];
        showNotification(t("content_playbackRate", "Playback speed: $1x", String(current.playbackRate)));
        break;
      }

      case "print_page":
        setTimeout(() => window.print(), 0);
        break;

      case "toggle_design_mode": {
        const isEditing = document.designMode === "on";
        document.designMode = isEditing ? "off" : "on";
        showNotification(isEditing ? t("content_designModeOff", "Design mode disabled") : t("content_designModeOn", "Design mode enabled"));
        break;
      }

      case "copy_page_html":
        actionOutput = document.documentElement?.outerHTML || "";
        break;

      case "extract_file_links":
        actionOutput = collectFileLinks(document);
        break;

      case "extract_all_links": {
        const links = new Map();
        for (const a of document.links) {
          if (!a.getAttribute("href")?.trim() || !/^(https?|mailto|tel|ftp):$/.test(a.protocol)) continue;
          const url = a.href;
          if (links.get(url)) continue;
          const text = a.textContent.trim() || a.getAttribute("aria-label") || a.alt || a.querySelector("img")?.alt || "";
          links.set(url, text.trim().replace(/\s+/g, " ").replace(/[\\[\]]/g, "\\$&"));
        }
        actionOutput = Array.from(links, ([url, text]) => text ? `[${text}](${url})` : url).join("\n");
        if (!actionOutput) showNotification(t("content_noLinksFound", "No links found on page"), true);
        break;
      }

      case "extract_all_images": {
        const images = new Set();
        for (const img of document.images) {
          const url = imageSource(img);
          if (url) images.add(url);
        }
        actionOutput = [...images].join("\n");
        if (!actionOutput) showNotification(t("content_noImagesFound", "No images found on page"), true);
        break;
      }

      case "click_element":
      case "fill_input": {
        const selector = String(request.selector || "").trim();
        let target;
        try {
          target = selector && document.querySelector(selector);
        } catch {
          return fail("content_invalidSelector", "Invalid CSS selector");
        }
        if (action === "click_element") {
          const match = String(request.textMatch || "").trim().toLowerCase();
          if (!target && match) {
            for (const el of document.querySelectorAll(clickTargets())) {
              if (!canClick(el) || !el.checkVisibility({ checkVisibilityCSS: true })) continue;
              if (clickLabel(el).toLowerCase().includes(match)) {
                target = el;
                break;
              }
            }
          }
          if (!target) return fail("content_elementNotFound", "Element not found");
          if (!canClick(target)) return fail("content_notClickable", "This element cannot be clicked.");
          target.scrollIntoView({ block: "center", behavior: window.matchMedia("(prefers-reduced-motion: reduce)").matches ? "instant" : "smooth" });
          actionOutput = clickLabel(target);
          target.click();
        } else {
          if (!target) return fail("content_elementNotFound", "Element not found");
          const text = String(request.text ?? "").replace(/\r\n?/g, "\n");
          if (!fillField(target, text)) return fail("content_fillFailed", "The field is not editable or did not accept the value.");
          actionOutput = text;
        }
        break;
      }

      case "extract_selector": {
        const sel = String(request.selector || "").trim();
        let nodes = [];
        if (sel) {
          try {
            nodes = Array.from(document.querySelectorAll(sel));
          } catch (e) {
            return fail("content_invalidSelector", "Invalid CSS selector");
          }
        }
        const matches = new Set(nodes);
        const topNodes = nodes.filter(el => {
          for (let parent = el.parentElement; parent; parent = parent.parentElement) {
            if (matches.has(parent)) return false;
          }
          return !el.closest('[hidden], [aria-hidden="true"]') &&
            (el.checkVisibility({ checkVisibilityCSS: true }) || getComputedStyle(el).display === "contents");
        });
        const asMarkdown = request.format === "markdown";
        const items = topNodes
          .map((el) => (asMarkdown ? elementToMarkdown(el) : (el.matches("input, textarea") ? el.value : el.innerText ?? el.textContent ?? "")).trim())
          .filter(Boolean);
        actionOutput = items.join(asMarkdown ? "\n\n" : "\n");
        if (!actionOutput) {
          return fail("content_elementNotFound", "Element not found");
        }
        break;
      }

      case "pick_color": {
        (async () => {
          try {
            if (typeof EyeDropper !== "function") {
              fail("content_eyeDropperUnsupported", "EyeDropper is not available in this browser");
              return;
            }
            const result = await new EyeDropper().open({ signal: AbortSignal.timeout(60000) });
            const hex = result?.sRGBHex || "";
            sendResponse({ success: true, output: hex, cancelled: !hex });
          } catch (error) {
            if (error?.name === "AbortError" || error?.name === "TimeoutError") {
              sendResponse({ success: true, output: "", cancelled: true });
              return;
            }
            fail("content_eyeDropperFailed", "Color picker could not open. Try clicking the page first.");
          }
        })();
        return true;
      }

      case "highlight_text": {
        const count = applyPageHighlights(request.keywords || "");
        actionOutput = String(count);
        break;
      }

      case "show_qrcode": {
        const shown = toggleQrCodeOverlay(request.text || "", request.title || "", request.closeLabel || "Close");
        if (shown && shown.error) {
          fail(shown.errorKey || "content_qrTooLong", shown.error);
          return false;
        }
        actionOutput = String(request.text || "");
        break;
      }

      case "count_words": {
        const stats = computeWordStats(request.articleSelector);
        actionOutput = stats.summary;
        showNotification(stats.summary);
        break;
      }

      case "toggle_bionic_reading": {
        const enabled = toggleBionicReading(request.articleSelector);
        actionOutput = enabled ? "on" : "off";
        showNotification(enabled ? t("content_bionicOn", "Bionic reading enabled") : t("content_bionicOff", "Bionic reading disabled"));
        break;
      }

      case "toggle_auto_scroll": {
        const started = toggleAutoScroll(request.speed);
        actionOutput = started ? "started" : "stopped";
        showNotification(started ? t("content_autoScrollStarted", "Auto-scroll started (scroll or Esc to stop)") : t("content_autoScrollStopped", "Auto-scroll stopped"));
        break;
      }

      case "media_toggle_loop": {
        const media = findMediaElements();
        if (!media.length) return fail("content_noMedia", "No media found on this page");
        const target = media.find((m) => !m.paused) || media[0];
        target.loop = !target.loop;
        actionOutput = target.loop ? "on" : "off";
        showNotification(target.loop ? t("content_mediaLoopOn", "Video loop enabled") : t("content_mediaLoopOff", "Video loop disabled"));
        break;
      }

      case "capture_video_frame": {
        const target = findPrimaryVideoElement({ minReadyState: 2 });
        if (!target || !target.videoWidth || !target.videoHeight) {
          return fail("content_noVideo", "No video found on this page");
        }
        try {
          const canvas = document.createElement("canvas");
          canvas.width = target.videoWidth;
          canvas.height = target.videoHeight;
          const ctx2d = canvas.getContext("2d");
          ctx2d.drawImage(target, 0, 0, canvas.width, canvas.height);
          actionOutput = canvas.toDataURL("image/png");
        } catch {
          return fail("content_videoFrameProtected", "This video cannot be captured directly (DRM or cross-origin restricted)");
        }
        break;
      }

      case "format_json_page": {
        actionOutput = toggleJsonFormat();
        if (!actionOutput) return fail("content_invalidJson", "This page does not contain valid JSON");
        break;
      }

      case "pick_element":
      case "pick_image_url":
      case "zap_element":
      case "inspect_font":
      case "measure_element": {
        (async () => {
          try {
            const result = await startInspector(request);
            sendResponse({ success: true, ...result });
          } catch {
            sendResponse({ success: false, cancelled: true, output: "" });
          }
        })();
        return true;
      }

      case "extract_page_seo": {
        actionOutput = collectPageSeoReport();
        break;
      }

      case "toggle_cinema_dim": {
        const res = toggleCinemaDimOverlay();
        if (res?.error) return fail(res.errorKey || "content_noVideo", res.error);
        actionOutput = res.output;
        showNotification(res.output === "on" ? t("content_cinemaOn", "Cinema lights off (click dark area or Esc to exit)") : t("content_cinemaOff", "Cinema lights restored"));
        break;
      }

      case "media_transform": {
        const res = transformActiveVideo(request.mode || "mirror");
        if (res?.error) return fail(res.errorKey || "content_noVideo", res.error);
        actionOutput = res.output;
        showNotification(t("content_videoTransformed", "Video view updated: $1", [res.output]));
        break;
      }

      case "speed_read_rsvp": {
        const res = toggleRsvpReaderOverlay(request.wpm, request.closeLabel, request.articleSelector);
        if (res?.error) return fail(res.errorKey || "content_elementNotFound", res.error);
        actionOutput = res.output;
        break;
      }

      case "toggle_reading_ruler": {
        const on = toggleReadingRulerOverlay();
        actionOutput = on ? "on" : "off";
        showNotification(on ? t("content_rulerOn", "Reading ruler enabled (Esc to exit)") : t("content_rulerOff", "Reading ruler disabled"));
        break;
      }

      case "toggle_page_draw": {
        const on = togglePageDrawOverlay(request.closeLabel || "Close");
        actionOutput = on ? "on" : "off";
        break;
      }

      case "extract_emails": {
        const emails = collectPageEmails();
        if (!emails) return fail("content_noEmailsFound", "No email addresses found on this page");
        actionOutput = emails;
        break;
      }

      case "extract_page_svgs": {
        const res = toggleSvgExtractorOverlay(request.closeLabel || "Close");
        if (res?.error) return fail(res.errorKey || "content_noSvgsFound", res.error);
        actionOutput = String(res.count ?? "closed");
        break;
      }

      case "toggle_password_visibility": {
        const res = togglePasswordFields();
        if (res?.error) return fail(res.errorKey || "content_noPasswordsFound", res.error);
        actionOutput = res.output;
        showNotification(res.shown ? t("content_passwordsShown", "Password fields revealed") : t("content_passwordsHidden", "Password fields hidden"));
        break;
      }

      case "enable_table_sort": {
        const count = enablePageTableSorting();
        if (!count) return fail("content_noTablesFound", "No tables found on this page");
        actionOutput = String(count);
        showNotification(t("content_tableSortEnabled", "Sorting enabled on $1 tables (click headers)", [String(count)]));
        break;
      }

      case "show_extension_notification":
        // 显示扩展激活通知
        showNotification(request.message || `${t("menu_executeDefault", "已尝试激活扩展")}: ${request.extensionName}`, request.isError || false);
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

function showNotification(message, isError = false, duration = 2500) {
  showNotification.current?.remove();
  const notification = document.createElement("div");
  showNotification.current = notification;
  notification.setAttribute("role", isError ? "alert" : "status");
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
    pointer-events: none;
    box-shadow: 0 12px 32px -10px rgba(20,18,45,.55);
    max-width: 320px;
    word-wrap: break-word;
  `;

  document.body.appendChild(notification);

  setTimeout(() => {
    if (showNotification.current !== notification) return;
    showNotification.current = null;
    notification.remove();
  }, duration);
}

// Compute a concise, unique CSS selector for a picked page element
function computeUniqueSelector(el) {
  if (!el || el.nodeType !== 1 || el.getRootNode() !== document) return "";
  const isUnique = (sel) => {
    try {
      const matches = document.querySelectorAll(sel);
      return matches.length === 1 && matches[0] === el;
    } catch {
      return false;
    }
  };
  if (el.id) {
    const idSel = `#${CSS.escape(el.id)}`;
    if (isUnique(idSel)) return idSel;
  }
  for (const attr of ["data-testid", "name", "aria-label"]) {
    const val = el.getAttribute(attr);
    if (val) {
      const attrSel = `${CSS.escape(el.localName)}[${attr}="${CSS.escape(val)}"]`;
      if (isUnique(attrSel)) return attrSel;
    }
  }
  const parts = [];
  for (let cur = el; cur; cur = cur.parentElement) {
    let part = CSS.escape(cur.localName);
    if (cur.id) {
      const candidate = [`#${CSS.escape(cur.id)}`, ...parts].join(" > ");
      if (isUnique(candidate)) return candidate;
    }
    const classes = [...cur.classList].filter((c) => c && !/^(active|hover|focus|open|show|selected)$/i.test(c)).slice(0, 2);
    if (classes.length) {
      part += "." + classes.map((name) => CSS.escape(name)).join(".");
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
  }
  return "";
}

function clickTargets() {
  return 'button, a, [role="button"], input[type="submit"], input[type="button"], summary, label';
}

function canClick(el) {
  return typeof el.click === "function" && !el.matches(":disabled") && !el.closest('[inert], [aria-disabled="true"]');
}

function clickLabel(el) {
  return (el.innerText?.trim() || el.value || el.getAttribute("aria-label") || "").trim();
}

function fillField(el, text) {
  if (el.matches(":disabled") || el.readOnly || el.closest('[inert], [aria-disabled="true"], [aria-readonly="true"]')) return false;
  if (el instanceof HTMLInputElement) {
    if (["button", "checkbox", "file", "hidden", "image", "radio", "reset", "submit"].includes(el.type)) return false;
    const probe = el.cloneNode(false);
    probe.value = text;
    if (probe.value !== text) return false;
  } else if (el instanceof HTMLSelectElement) {
    const option = Array.from(el.options).find(item => item.value === text);
    if (el.multiple || !option || option.matches(":disabled")) return false;
  } else if (!(el instanceof HTMLTextAreaElement) && !el.isContentEditable) {
    return false;
  }
  el.focus();
  if (el.isContentEditable) el.textContent = text;
  else el.value = text;
  el.dispatchEvent(new Event("input", { bubbles: true, composed: true }));
  el.dispatchEvent(new Event("change", { bubbles: true }));
  return el.isConnected && (el.isContentEditable ? el.textContent : el.value) === text;
}

function pickerTarget(el, type) {
  if (!el) return null;
  if (type === "click_element") return el.closest(clickTargets()) || el;
  if (type === "fill_input") {
    return el.closest("input, textarea, select, [contenteditable]") || el.closest("label")?.control || el;
  }
  return el;
}

// Convert a DOM element subtree into clean Markdown offline (headings, lists, code, links, images, GFM tables)
function elementToMarkdown(root) {
  const SKIP_TAGS = new Set(["SCRIPT", "STYLE", "NOSCRIPT", "TEMPLATE", "SVG", "IFRAME", "CANVAS", "BUTTON", "INPUT", "SELECT", "TEXTAREA"]);
  const destination = url => url.replace(/\(/g, "%28").replace(/\)/g, "%29");
  const ticks = (text, minimum) => {
    let length = minimum;
    for (const match of text.matchAll(/`+/g)) length = Math.max(length, match[0].length + 1);
    return "`".repeat(length);
  };
  const inlineText = (node) => walk(node, { inline: true }).replace(/\s+/g, " ").trim();
  const tableToMarkdown = (table) => {
    const rows = Array.from(table.querySelectorAll("tr")).map((tr) =>
      Array.from(tr.children)
        .filter((cell) => cell.tagName === "TH" || cell.tagName === "TD")
        .map((cell) => inlineText(cell).replace(/\|/g, "\\|"))
    ).filter((r) => r.length > 0);
    if (!rows.length) return "";
    const cols = Math.max(...rows.map((r) => r.length));
    const pad = (r) => Array.from({ length: cols }, (_, i) => r[i] || "");
    const header = pad(rows[0]);
    const sep = Array.from({ length: cols }, () => "---");
    const body = rows.slice(1).map(pad);
    const lines = [
      `| ${header.join(" | ")} |`,
      `| ${sep.join(" | ")} |`,
      ...body.map((r) => `| ${r.join(" | ")} |`),
    ];
    return `\n\n${lines.join("\n")}\n\n`;
  };
  const walk = (node, opts = {}) => {
    if (!node) return "";
    if (node.nodeType === 3) {
      const val = node.nodeValue || "";
      return val.replace(/\s+/g, " ").replace(/[\\[\]`]/g, "\\$&");
    }
    if (node.nodeType !== 1) return "";
    const tag = node.tagName;
    if (SKIP_TAGS.has(tag) || node.hidden || node.getAttribute("aria-hidden") === "true") return "";
    if (node.isConnected && !node.checkVisibility({ checkVisibilityCSS: true }) && getComputedStyle(node).display !== "contents") return "";
    if (tag === "BR") return opts.inline ? " " : "  \n";
    if (tag === "HR") return "\n\n---\n\n";
    if (tag === "IMG") {
      const src = imageSource(node);
      if (!src) return "";
      const alt = (node.alt || "").replace(/[\\[\]]/g, "\\$&").trim();
      return `![${alt}](${destination(src)})`;
    }
    if (tag === "PRE") {
      const codeEl = node.querySelector("code") || node;
      const cls = `${node.className || ""} ${codeEl.className || ""}`;
      const langMatch = cls.match(/(?:language|lang)-([a-z0-9_+-]+)/i);
      const lang = langMatch ? langMatch[1] : "";
      const raw = (codeEl.textContent || "").replace(/\n$/, "");
      const fence = ticks(raw, 3);
      return `\n\n${fence}${lang}\n${raw}\n${fence}\n\n`;
    }
    if (tag === "CODE") {
      const raw = (node.textContent || "").trim();
      if (!raw) return "";
      const tick = ticks(raw, 1);
      const pad = /^`|`$/.test(raw) ? " " : "";
      return `${tick}${pad}${raw}${pad}${tick}`;
    }
    if (tag === "TABLE") return tableToMarkdown(node);

    if (tag === "UL" || tag === "OL") {
      const entries = Array.from(node.children).filter(child => child.tagName === "LI");
      const step = node.reversed ? -1 : 1;
      let number = node.hasAttribute("start") ? node.start : node.reversed ? entries.length : 1;
      const lines = [];
      for (const li of entries) {
        if (li.hasAttribute("value")) number = li.value;
        const marker = tag === "OL" ? `${number}. ` : "- ";
        number += step;
        const item = walk(li, opts).trim();
        if (item) lines.push(marker + item.replace(/\n/g, "\n" + " ".repeat(marker.length)));
      }
      return lines.length ? "\n\n" + lines.join("\n") + "\n\n" : "";
    }
    let children = "";
    for (const child of node.childNodes) {
      const part = walk(child, opts);
      if (tag === "LI" && (child.tagName === "UL" || child.tagName === "OL")) {
        if (part) children = children.trimEnd() + "\n" + part.trim();
        continue;
      }
      if (part.startsWith("\n\n")) children = children.trimEnd();
      if (children.endsWith("\n\n")) children += part.trimStart();
      else children += part;
    }
    if (tag === "A") {
      const label = children.trim();
      const raw = node.getAttribute("href");
      if (!label || !raw || !URL.canParse(raw, document.baseURI)) return label;
      const url = new URL(raw, document.baseURI);
      if (!/^(https?|mailto|tel|ftp):$/.test(url.protocol)) return label;
      return `[${label}](${destination(url.href)})`;
    }
    if (tag === "STRONG" || tag === "B") {
      const s = children.trim();
      return s ? `**${s}**` : "";
    }
    if (tag === "EM" || tag === "I") {
      const s = children.trim();
      return s ? `*${s}*` : "";
    }
    if (tag === "DEL" || tag === "S") {
      const s = children.trim();
      return s ? `~~${s}~~` : "";
    }
    if (/^H[1-6]$/.test(tag)) {
      const level = Number(tag[1]);
      const heading = children.trim();
      return heading ? `\n\n${"#".repeat(level)} ${heading}\n\n` : "";
    }
    if (tag === "BLOCKQUOTE") {
      const quoted = children.trim();
      if (!quoted) return "";
      return `\n\n${quoted.split("\n").map((line) => `> ${line}`).join("\n")}\n\n`;
    }
    if (tag === "P" || tag === "DIV" || tag === "SECTION" || tag === "ARTICLE" || tag === "HEADER" || tag === "FOOTER" || tag === "MAIN") {
      const block = children.trim();
      return block ? `\n\n${block}\n\n` : "";
    }
    return children;
  };
  return walk(root).trim();
}

function applyPageHighlights(rawKeywords) {
  const words = [...new Set(rawKeywords.toLowerCase().split(/[\n,，]+/).map(w => w.trim()).filter(Boolean))];
  const signature = words.join("\n");
  const previous = window.__hcHighlights;
  if (previous) {
    for (const name of previous.names) CSS.highlights.delete(name);
    document.adoptedStyleSheets = document.adoptedStyleSheets.filter(sheet => sheet !== previous.sheet);
    delete window.__hcHighlights;
  }
  if (!words.length || signature === previous?.signature) {
    showNotification(t("content_highlightsCleared", "Highlights cleared"));
    return 0;
  }

  const palette = ["#fef08a", "#bbf7d0", "#bfdbfe", "#fbcfe8", "#fed7aa"];
  const colors = new Map(words.map((w, i) => [w, palette[i % palette.length]]));
  const escaped = words.sort((a, b) => b.length - a.length).map(w => w.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"));
  const pattern = new RegExp(escaped.join("|"), "gi");
  const groups = new Map();
  const walker = document.createTreeWalker(document.body || document.documentElement, NodeFilter.SHOW_TEXT);
  let count = 0;
  let node;
  while (count < 2000 && (node = walker.nextNode())) {
    const parent = node.parentElement;
    if (!parent || parent.isContentEditable || parent === showNotification.current ||
        parent.closest("script, style, noscript, textarea, select, option, title, #hotkey-chain-inspector-root")) continue;
    for (const match of node.data.matchAll(pattern)) {
      const color = colors.get(match[0].toLowerCase()) || palette[0];
      if (!groups.has(color)) groups.set(color, new Highlight());
      groups.get(color).add(new StaticRange({
        startContainer: node, startOffset: match.index,
        endContainer: node, endOffset: match.index + match[0].length,
      }));
      if (++count === 2000) break;
    }
  }
  if (!count) {
    showNotification(t("content_noMatches", "No matching text found"), true);
    return 0;
  }
  const sheet = new CSSStyleSheet();
  const names = [];
  const prefix = `hc-${Date.now()}-`;
  for (const [color, ranges] of groups) {
    const name = prefix + names.length;
    sheet.insertRule(`::highlight(${name}) { background-color: ${color}; color: #111; }`);
    CSS.highlights.set(name, ranges);
    names.push(name);
  }
  document.adoptedStyleSheets.push(sheet);
  window.__hcHighlights = { signature, sheet, names };
  showNotification(t("content_highlightsApplied", "Highlighted $1 matches", [String(count)]));
  return count;
}

// Local ISO/IEC 18004 QR Code encoder (Byte mode, ECC Level M, Versions 1-15, zero external calls)
function encodeQrMatrix(text) {
  const bytes = Array.from(new TextEncoder().encode(String(text || "")));
  const ALIGN = [
    [], [6, 18], [6, 22], [6, 26], [6, 30], [6, 34], [6, 22, 38], [6, 24, 42],
    [6, 26, 46], [6, 28, 50], [6, 30, 54], [6, 32, 58], [6, 34, 62], [6, 26, 46, 66], [6, 26, 48, 70],
  ];
  const ECC_M = [
    [10, 1, 16, 0, 0], [16, 1, 28, 0, 0], [26, 1, 44, 0, 0], [18, 2, 32, 0, 0], [24, 2, 43, 0, 0],
    [16, 4, 27, 0, 0], [18, 4, 31, 0, 0], [22, 2, 38, 2, 39], [22, 3, 36, 2, 37], [26, 4, 43, 1, 44],
    [30, 1, 50, 4, 51], [22, 6, 36, 2, 37], [22, 8, 37, 1, 38], [24, 4, 40, 5, 41], [24, 5, 41, 5, 42],
  ];
  let version = 0;
  for (let v = 1; v <= ECC_M.length; v++) {
    const [, b1, d1, b2, d2] = ECC_M[v - 1];
    const dataCap = b1 * d1 + b2 * d2;
    const headerBytes = v < 10 ? 2 : 3;
    if (bytes.length + headerBytes <= dataCap) {
      version = v;
      break;
    }
  }
  if (!version) return null;

  const [ecPerBlock, b1, d1, b2, d2] = ECC_M[version - 1];
  const totalData = b1 * d1 + b2 * d2;
  const bits = [];
  const pushBits = (val, len) => {
    for (let i = len - 1; i >= 0; i--) bits.push((val >>> i) & 1);
  };
  pushBits(0b0100, 4); // Byte mode
  pushBits(bytes.length, version < 10 ? 8 : 16);
  for (const b of bytes) pushBits(b, 8);
  const maxBits = totalData * 8;
  pushBits(0, Math.min(4, maxBits - bits.length));
  while (bits.length % 8) bits.push(0);
  const data = [];
  for (let i = 0; i < bits.length; i += 8) {
    let val = 0;
    for (let j = 0; j < 8; j++) val = (val << 1) | bits[i + j];
    data.push(val);
  }
  const padBytes = [0xec, 0x11];
  let padIdx = 0;
  while (data.length < totalData) data.push(padBytes[padIdx++ & 1]);

  // GF(256) Reed-Solomon with primitive polynomial 0x11D
  const gfMul = (a, b) => {
    let res = 0;
    for (let i = 0; i < 8; i++) {
      if (b & 1) res ^= a;
      const hi = a & 0x80;
      a = (a << 1) & 0xff;
      if (hi) a ^= 0x1d;
      b >>>= 1;
    }
    return res;
  };
  const rsGen = (deg) => {
    let poly = [1];
    let root = 1;
    for (let i = 0; i < deg; i++) {
      const next = new Array(poly.length + 1).fill(0);
      for (let j = 0; j < poly.length; j++) {
        next[j] ^= poly[j];
        next[j + 1] ^= gfMul(poly[j], root);
      }
      poly = next;
      root = gfMul(root, 2);
    }
    return poly;
  };
  const rsRem = (block, gen) => {
    const rem = new Array(gen.length - 1).fill(0);
    for (const byte of block) {
      const factor = byte ^ rem.shift();
      rem.push(0);
      for (let i = 0; i < rem.length; i++) rem[i] ^= gfMul(gen[i + 1], factor);
    }
    return rem;
  };

  const gen = rsGen(ecPerBlock);
  const dataBlocks = [];
  const ecBlocks = [];
  let offset = 0;
  const specs = [...Array(b1).fill(d1), ...Array(b2).fill(d2)];
  for (const len of specs) {
    const blk = data.slice(offset, offset + len);
    offset += len;
    dataBlocks.push(blk);
    ecBlocks.push(rsRem(blk, gen));
  }
  const codewords = [];
  const maxDataLen = Math.max(d1, d2);
  for (let i = 0; i < maxDataLen; i++) {
    for (const blk of dataBlocks) if (i < blk.length) codewords.push(blk[i]);
  }
  for (let i = 0; i < ecPerBlock; i++) {
    for (const blk of ecBlocks) codewords.push(blk[i]);
  }

  const size = version * 4 + 17;
  const mat = Array.from({ length: size }, () => new Uint8Array(size));
  const reserved = Array.from({ length: size }, () => new Uint8Array(size));
  const setFn = (r, c, dark) => {
    if (r < 0 || c < 0 || r >= size || c >= size) return;
    mat[r][c] = dark ? 1 : 0;
    reserved[r][c] = 1;
  };
  for (const [fr, fc] of [[0, 0], [0, size - 7], [size - 7, 0]]) {
    for (let dr = -1; dr <= 7; dr++) {
      for (let dc = -1; dc <= 7; dc++) {
        const inside = dr >= 0 && dr <= 6 && dc >= 0 && dc <= 6;
        const border = dr === 0 || dr === 6 || dc === 0 || dc === 6;
        const center = dr >= 2 && dr <= 4 && dc >= 2 && dc <= 4;
        setFn(fr + dr, fc + dc, inside && (border || center));
      }
    }
  }
  for (let i = 8; i < size - 8; i++) {
    setFn(6, i, (i & 1) === 0);
    setFn(i, 6, (i & 1) === 0);
  }
  const centers = ALIGN[version - 1];
  for (const ar of centers) {
    for (const ac of centers) {
      if (reserved[ar][ac]) continue;
      for (let dr = -2; dr <= 2; dr++) {
        for (let dc = -2; dc <= 2; dc++) {
          setFn(ar + dr, ac + dc, Math.max(Math.abs(dr), Math.abs(dc)) !== 1);
        }
      }
    }
  }
  // Reserve format & dark module
  for (let i = 0; i <= 8; i++) {
    if (!reserved[8][i]) reserved[8][i] = 1;
    if (!reserved[i][8]) reserved[i][8] = 1;
  }
  for (let i = size - 8; i < size; i++) {
    reserved[8][i] = 1;
    reserved[i][8] = 1;
  }
  setFn(size - 8, 8, true);
  // Version info for v >= 7
  if (version >= 7) {
    let rem = version;
    for (let i = 0; i < 12; i++) rem = (rem << 1) ^ ((rem >>> 11) * 0x1f25);
    const vBits = (version << 12) | rem;
    for (let i = 0; i < 18; i++) {
      const dark = ((vBits >>> i) & 1) === 1;
      const r = Math.floor(i / 3);
      const c = size - 11 + (i % 3);
      setFn(r, c, dark);
      setFn(c, r, dark);
    }
  }

  // Place data bits in upward/downward 2-column zigzag
  let bitIdx = 0;
  let upward = true;
  for (let right = size - 1; right >= 1; right -= 2) {
    if (right === 6) right = 5;
    for (let step = 0; step < size; step++) {
      const r = upward ? size - 1 - step : step;
      for (let dx = 0; dx < 2; dx++) {
        const c = right - dx;
        if (reserved[r][c]) continue;
        const byteIdx = bitIdx >>> 3;
        const dark = byteIdx < codewords.length ? ((codewords[byteIdx] >>> (7 - (bitIdx & 7))) & 1) === 1 : false;
        mat[r][c] = dark ? 1 : 0;
        bitIdx++;
      }
    }
    upward = !upward;
  }

  const maskFns = [
    (r, c) => (r + c) % 2 === 0,
    (r) => r % 2 === 0,
    (_, c) => c % 3 === 0,
    (r, c) => (r + c) % 3 === 0,
    (r, c) => (Math.floor(r / 2) + Math.floor(c / 3)) % 2 === 0,
    (r, c) => ((r * c) % 2) + ((r * c) % 3) === 0,
    (r, c) => (((r * c) % 2) + ((r * c) % 3)) % 2 === 0,
    (r, c) => (((r + c) % 2) + ((r * c) % 3)) % 2 === 0,
  ];
  const writeFormat = (grid, mask) => {
    const data5 = (0b00 << 3) | mask; // ECC Level M = 00
    let rem = data5;
    for (let i = 0; i < 10; i++) rem = (rem << 1) ^ ((rem >>> 9) * 0x537);
    const fmt = ((data5 << 10) | rem) ^ 0x5412;
    for (let i = 0; i <= 5; i++) grid[i][8] = (fmt >>> i) & 1;
    grid[7][8] = (fmt >>> 6) & 1;
    grid[8][8] = (fmt >>> 7) & 1;
    grid[8][7] = (fmt >>> 8) & 1;
    for (let i = 9; i < 15; i++) grid[8][14 - i] = (fmt >>> i) & 1;
    for (let i = 0; i < 8; i++) grid[8][size - 1 - i] = (fmt >>> i) & 1;
    for (let i = 8; i < 15; i++) grid[size - 15 + i][8] = (fmt >>> i) & 1;
  };
  const penalty = (grid) => {
    let score = 0;
    let dark = 0;
    for (let r = 0; r < size; r++) {
      let runR = 1;
      let runC = 1;
      for (let c = 0; c < size; c++) {
        dark += grid[r][c];
        if (c > 0) {
          if (grid[r][c] === grid[r][c - 1]) runR++;
          else { if (runR >= 5) score += runR - 2; runR = 1; }
          if (grid[c][r] === grid[c - 1][r]) runC++;
          else { if (runC >= 5) score += runC - 2; runC = 1; }
        }
        if (r > 0 && c > 0 && grid[r][c] === grid[r - 1][c] && grid[r][c] === grid[r][c - 1] && grid[r][c] === grid[r - 1][c - 1]) {
          score += 3;
        }
      }
      if (runR >= 5) score += runR - 2;
      if (runC >= 5) score += runC - 2;
    }
    const ratio = Math.abs(dark * 20 - size * size * 10);
    score += Math.floor(ratio / (size * size)) * 10;
    return score;
  };

  let bestGrid = null;
  let bestScore = Infinity;
  for (let m = 0; m < 8; m++) {
    const grid = mat.map((row, r) => row.map((cell, c) => (reserved[r][c] ? cell : (maskFns[m](r, c) ? cell ^ 1 : cell))));
    writeFormat(grid, m);
    const sc = penalty(grid);
    if (sc < bestScore) {
      bestScore = sc;
      bestGrid = grid;
    }
  }
  return bestGrid;
}

function toggleQrCodeOverlay(text, pageTitle, closeLabel) {
  const HOST_ID = "hotkey-chain-qr-host";
  const existing = document.getElementById(HOST_ID);
  if (existing) {
    const same = existing.dataset.qrText === text;
    if (typeof existing.__hcCleanup === "function") existing.__hcCleanup();
    else existing.remove();
    if (same) return { closed: true };
  }
  const matrix = encodeQrMatrix(text);
  if (!matrix) {
    return { errorKey: "content_qrTooLong", error: "Text is too long to encode as a QR code" };
  }
  const n = matrix.length;
  const quiet = 4;
  const total = n + quiet * 2;
  const rects = [];
  for (let r = 0; r < n; r++) {
    for (let c = 0; c < n; c++) {
      if (matrix[r][c]) rects.push(`M${c + quiet},${r + quiet}h1v1h-1z`);
    }
  }

  const host = document.createElement("div");
  host.id = HOST_ID;
  host.dataset.qrText = text;
  const shadow = host.attachShadow({ mode: "open" });

  const style = document.createElement("style");
  style.textContent = `
    .backdrop {
      position: fixed; inset: 0; z-index: 2147483647;
      display: flex; align-items: center; justify-content: center;
      background: rgba(15, 23, 42, 0.56); backdrop-filter: blur(2px);
      font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif;
    }
    .card {
      background: #ffffff; color: #0f172a; border-radius: 16px;
      padding: 20px; width: min(320px, 90vw); box-sizing: border-box;
      box-shadow: 0 24px 60px rgba(0, 0, 0, 0.35);
      display: flex; flex-direction: column; align-items: center; gap: 12px;
    }
    .head {
      width: 100%; display: flex; align-items: center; justify-content: space-between; gap: 8px;
    }
    .title {
      font-size: 14px; font-weight: 600; overflow: hidden; text-overflow: ellipsis; white-space: nowrap;
    }
    .close {
      border: 0; background: #f1f5f9; color: #334155; border-radius: 8px;
      padding: 4px 10px; font-size: 12px; font-weight: 600; cursor: pointer;
    }
    .close:hover { background: #e2e8f0; }
    .qr-box {
      width: 240px; height: 240px; background: #ffffff; border-radius: 8px;
      border: 1px solid #e2e8f0; display: flex; align-items: center; justify-content: center;
    }
    .qr-box svg { width: 100%; height: 100%; shape-rendering: crispEdges; }
    .caption {
      width: 100%; font-size: 12px; color: #475569; word-break: break-all;
      max-height: 48px; overflow: hidden; text-align: center; line-height: 1.4;
    }
  `;

  const backdrop = document.createElement("div");
  backdrop.className = "backdrop";
  const card = document.createElement("div");
  card.className = "card";
  const head = document.createElement("div");
  head.className = "head";
  const titleEl = document.createElement("div");
  titleEl.className = "title";
  titleEl.textContent = pageTitle || "QR Code";
  const closeBtn = document.createElement("button");
  closeBtn.type = "button";
  closeBtn.className = "close";
  closeBtn.textContent = closeLabel || "Close";
  head.append(titleEl, closeBtn);

  const qrBox = document.createElement("div");
  qrBox.className = "qr-box";
  const svgNS = "http://www.w3.org/2000/svg";
  const svg = document.createElementNS(svgNS, "svg");
  svg.setAttribute("viewBox", `0 0 ${total} ${total}`);
  svg.setAttribute("role", "img");
  svg.setAttribute("aria-label", text);
  const bgRect = document.createElementNS(svgNS, "rect");
  bgRect.setAttribute("width", String(total));
  bgRect.setAttribute("height", String(total));
  bgRect.setAttribute("fill", "#ffffff");
  const path = document.createElementNS(svgNS, "path");
  path.setAttribute("d", rects.join(""));
  path.setAttribute("fill", "#000000");
  svg.append(bgRect, path);
  qrBox.appendChild(svg);

  const caption = document.createElement("div");
  caption.className = "caption";
  caption.textContent = text;

  card.append(head, qrBox, caption);
  backdrop.appendChild(card);
  shadow.append(style, backdrop);

  const onKeyDown = (e) => {
    if (e.key === "Escape") cleanup();
  };
  const cleanup = () => {
    document.removeEventListener("keydown", onKeyDown, true);
    host.remove();
  };
  host.__hcCleanup = cleanup;
  backdrop.addEventListener("click", (e) => {
    if (e.target === backdrop) cleanup();
  });
  closeBtn.addEventListener("click", cleanup);
  document.addEventListener("keydown", onKeyDown, true);
  document.documentElement.appendChild(host);
  return { opened: true };
}

// Count words, characters, and estimated reading time for selection or main page content
function articleRoot(selector) {
  return document.querySelector(selector) || document.body || document.documentElement;
}

function selectionOrArticle(selector) {
  return String(window.getSelection() || "").trim() || (articleRoot(selector)?.innerText || "").trim();
}

function computeWordStats(selector) {
  const text = selectionOrArticle(selector);
  const wordSegments = new Intl.Segmenter(undefined, { granularity: "word" });
  const graphemes = new Intl.Segmenter(undefined);
  let words = 0;
  let chars = 0;
  for (const { segment, isWordLike } of wordSegments.segment(text)) {
    if (!isWordLike) continue;
    words += /^[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Hangul}]+$/u.test(segment)
      ? Array.from(segment).length : 1;
  }
  for (const { segment } of graphemes.segment(text)) {
    if (segment.trim()) chars++;
  }
  const minutes = words ? Math.max(1, Math.ceil(words / 250)) : 0;
  const summary = t("content_wordStats", "$1 words · $2 chars · ~$3 min read", [String(words), String(chars), String(minutes)]);
  return { words, chars, minutes, summary };
}

// Bionic reading toggle: bold the leading letters of Latin words in main content, restore on second run
function toggleBionicReading(articleSelector) {
  const token = (window.__hcBionicToken = (window.__hcBionicToken || 0) + 1);
  if (window.__hcBionic) {
    const entries = window.__hcBionic;
    delete window.__hcBionic;
    const BATCH = 80;
    (async () => {
      for (let i = 0; i < entries.length; i += BATCH) {
        if (window.__hcBionicToken !== token) return;
        await new Promise(resolve => requestAnimationFrame(() => {
          for (let j = i; j < Math.min(i + BATCH, entries.length); j++) {
            const [span, original] = entries[j];
            if (span.isConnected) {
              span.replaceWith(span.textContent === original.data ? original : span.textContent);
            }
          }
          resolve();
        }));
        if (globalThis.scheduler?.yield) await scheduler.yield();
      }
    })();
    return false;
  }
  const root = articleRoot(articleSelector);
  if (!root) return false;
  const skip = "script, style, noscript, code, pre, textarea, input, select, option, title, svg, button";
  const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
  const wordRe = /[A-Za-zÀ-ÖØ-öø-ÿ]{2,}/g;
  const nodes = [];
  let cur;
  while (nodes.length < 1500 && (cur = walker.nextNode())) {
    if (!wordRe.test(cur.nodeValue)) continue;
    wordRe.lastIndex = 0;
    const parent = cur.parentElement;
    if (!parent || parent.isContentEditable || parent.closest(skip)) continue;
    nodes.push(cur);
  }
  if (!nodes.length) return false;
  const applied = [];
  window.__hcBionic = applied;
  const BATCH = 80;
  (async () => {
    for (let i = 0; i < nodes.length; i += BATCH) {
      if (window.__hcBionicToken !== token || window.__hcBionic !== applied) return;
      await new Promise(resolve => requestAnimationFrame(() => {
        for (let j = i; j < Math.min(i + BATCH, nodes.length); j++) {
          const node = nodes[j];
          if (!node.isConnected) continue;
          const text = node.nodeValue || "";
          wordRe.lastIndex = 0;
          let last = 0;
          let match;
          const span = document.createElement("span");
          while ((match = wordRe.exec(text))) {
            if (match.index > last) span.append(text.slice(last, match.index));
            const word = match[0];
            const split = Math.max(1, Math.ceil(word.length * 0.45));
            const bold = document.createElement("b");
            bold.style.fontWeight = "700";
            bold.textContent = word.slice(0, split);
            span.append(bold, word.slice(split));
            last = match.index + word.length;
          }
          if (last < text.length) span.append(text.slice(last));
          applied.push([span, node]);
          node.replaceWith(span);
        }
        resolve();
      }));
      if (globalThis.scheduler?.yield) await scheduler.yield();
    }
  })();
  return true;
}

// Smooth constant-speed auto-scroller; stops on second run, bottom reach, wheel, touch, or Escape
function toggleAutoScroll(speed) {
  if (window.__hcAutoScroll) {
    window.__hcAutoScroll.stop();
    return false;
  }
  const root = document.scrollingElement || document.documentElement;
  const atEnd = () => root.scrollTop + root.clientHeight >= root.scrollHeight - 1;
  if (atEnd()) return false;
  const pxPerSec = { slow: 40, medium: 90, fast: 180 }[speed] || 90;
  const controller = new AbortController();
  const { signal } = controller;
  let rafId;
  let lastTime = performance.now();
  let carry = 0;
  const stop = () => {
    controller.abort();
    cancelAnimationFrame(rafId);
    delete window.__hcAutoScroll;
  };
  const step = ts => {
    const dt = Math.max(0, Math.min(100, ts - lastTime));
    lastTime = ts;
    carry += pxPerSec * dt / 1000;
    if (carry >= 1) {
      const before = root.scrollTop;
      window.scrollBy({ top: Math.floor(carry), behavior: "instant" });
      const moved = root.scrollTop - before;
      if (atEnd() || moved <= 0) return stop();
      carry -= moved;
    }
    rafId = requestAnimationFrame(step);
  };
  window.addEventListener("wheel", stop, { passive: true, signal });
  window.addEventListener("touchstart", stop, { passive: true, signal });
  window.addEventListener("pagehide", stop, { signal });
  document.addEventListener("keydown", e => {
    if (["Escape", "PageUp", "PageDown", "Home", "End", "ArrowUp", "ArrowDown", " "].includes(e.key)) stop();
  }, { capture: true, signal });
  window.__hcAutoScroll = { stop };
  rafId = requestAnimationFrame(step);
  return true;
}

function toggleJsonFormat() {
  const body = document.body;
  const pre = body?.querySelector(":scope > pre");
  const target = pre || body;
  if (!target || target.childElementCount || target.isContentEditable) return "";
  const raw = target.textContent;
  const previous = window.__hcJsonFormat;
  if (previous?.target === target && raw === previous.pretty) {
    target.textContent = previous.raw;
    if (!pre) target.style.whiteSpace = previous.whiteSpace;
    delete window.__hcJsonFormat;
    return "restored";
  }
  try {
    JSON.parse(raw);
  } catch {
    return "";
  }

  // Only change whitespace. Re-serializing would round long IDs and drop duplicate keys.
  let depth = 0;
  const newline = () => "\n" + "  ".repeat(Math.min(depth, 40));
  const pretty = raw.replace(/"(?:\\.|[^"\\])*"|\{\s*\}|\[\s*\]|\s+|[{}\[\],:]/g, token => {
    if (token.startsWith('"')) return token;
    if (token === ":") return ": ";
    if (token === ",") return "," + newline();
    if (token === "{" || token === "[") {
      depth++;
      return token + newline();
    }
    if (token === "}" || token === "]") {
      depth--;
      return newline() + token;
    }
    return token.startsWith("{") ? "{}" : token.startsWith("[") ? "[]" : "";
  });
  window.__hcJsonFormat = { target, raw, pretty, whiteSpace: target.style.whiteSpace };
  if (!pre) target.style.whiteSpace = "pre-wrap";
  target.textContent = pretty;
  return pretty;
}

function rgbToHex(colorStr) {
  const m = String(colorStr || "").match(/rgba?\((\d+),\s*(\d+),\s*(\d+)/i);
  if (!m) return colorStr || "";
  return "#" + [m[1], m[2], m[3]].map((n) => Number(n).toString(16).padStart(2, "0")).join("");
}

function imageSource(img) {
  if (/^https?:\/\//i.test(img.currentSrc)) return img.currentSrc;
  if (/^https?:\/\//i.test(img.src)) return img.src;
  const lazy = img.getAttribute("data-src")?.trim();
  if (!lazy || !URL.canParse(lazy, document.baseURI)) return "";
  const url = new URL(lazy, document.baseURI);
  return /^https?:$/.test(url.protocol) ? url.href : "";
}

function pickedImageUrl(el) {
  if (el instanceof HTMLImageElement) {
    const url = imageSource(el);
    if (url) return url;
  }
  const bg = getComputedStyle(el).backgroundImage.match(/url\("(https?:\/\/[^"]+)"\)/i);
  if (bg) return bg[1];
  if (el === document.body || el === document.documentElement) return "";
  const images = el.querySelectorAll(el.matches("a, picture, figure") ? "img" : ":scope > img");
  return images.length === 1 ? imageSource(images[0]) : "";
}

function createZapper(bar, closeLabel, finish) {
  const stack = [];
  const label = document.createElement("span");
  const undo = document.createElement("button");
  const done = document.createElement("button");
  undo.textContent = "↶";
  undo.title = t("toast_undo", "Undo");
  done.textContent = closeLabel;
  for (const button of [undo, done]) {
    button.type = "button";
    button.style.cssText = "border:1px solid #475569;background:#1e293b;color:#f8fafc;border-radius:6px;padding:3px 8px;cursor:pointer;";
  }
  bar.style.cssText += "pointer-events:auto!important;display:flex!important;align-items:center!important;gap:10px!important;white-space:normal!important;";
  bar.append(label, undo, done);
  const hint = t("inspector_zapHint", "Click any element to remove it · Esc to finish");
  const sync = () => {
    label.textContent = stack.length ? `${hint} (${stack.length})` : hint;
    undo.disabled = !stack.length;
  };
  sync();
  undo.addEventListener("click", () => {
    if (!stack.length) return;
    const { el, display, priority } = stack.pop();
    el.style.setProperty("display", display, priority);
    sync();
  });
  done.addEventListener("click", () => finish(false));
  return {
    get count() { return stack.length; },
    undo,
    hide(el) {
      stack.push({ el, display: el.style.display, priority: el.style.getPropertyPriority("display") });
      el.style.setProperty("display", "none", "important");
      sync();
    },
  };
}

function startInspector({ action, noCopy, pickerType, closeLabel }) {
  const picking = action === "pick_element";
  const image = action === "pick_image_url";
  const removing = action === "zap_element";
  const font = action === "inspect_font";
  return new Promise((resolve) => {
    const prior = document.getElementById("hotkey-chain-inspector-root");
    if (prior && typeof prior.__hcCancel === "function") prior.__hcCancel();

    const root = document.createElement("div");
    root.id = "hotkey-chain-inspector-root";
    root.style.cssText = "position: fixed !important; inset: 0 !important; pointer-events: none !important; z-index: 2147483647 !important;";
    const box = document.createElement("div");
    box.style.cssText = "position: fixed !important; display: none !important; pointer-events: none !important; border: 2px solid #0ea5e9 !important; background: rgba(14, 165, 233, 0.12) !important; border-radius: 3px !important; box-sizing: border-box !important;";
    const banner = document.createElement("div");
    banner.style.cssText = "position: fixed !important; bottom: 16px !important; left: 50% !important; transform: translateX(-50%) !important; background: #0f172a !important; color: #f8fafc !important; padding: 8px 14px !important; border-radius: 10px !important; font: 600 12px/1.5 ui-monospace, Menlo, Consolas, monospace !important; box-shadow: 0 12px 30px rgba(0,0,0,0.38) !important; border: 1px solid #334155 !important; max-width: 90vw !important; white-space: nowrap !important; overflow: hidden !important; text-overflow: ellipsis !important;";
    if (image || removing) {
      box.style.borderColor = removing ? "#ef4444" : "#10b981";
      box.style.background = removing ? "rgba(239,68,68,.18)" : "rgba(16,185,129,.14)";
    } else if (!font && !picking) {
      box.style.border = "2px dashed #f59e0b";
      box.style.background = "rgba(245, 158, 11, 0.14)";
    }
    const title = font ? t("actionName_inspect_font", "Inspect font") : t("actionName_measure_element", "Measure element");
    const hint = picking ? t("picker_bannerHint", "Click an element to select · Esc to cancel")
      : image ? t("inspector_imageHint", "Click an image to pick its URL · Esc to cancel")
      : noCopy ? `${title} · Esc` : font
      ? t("inspector_fontHint", "Click text to copy font info · Esc to cancel")
      : t("inspector_measureHint", "Click element to copy pixel size · Esc to cancel");
    if (!removing) banner.textContent = hint;
    root.append(box, banner);
    document.documentElement.appendChild(root);

    let settled = false;
    let lastTarget, selector;
    const describe = (el, r) => {
      if (picking) {
        if (lastTarget !== el) selector = computeUniqueSelector(el);
        lastTarget = el;
        return { short: selector };
      }
      if (!font) {
        const size = `${Math.round(r.width)}x${Math.round(r.height)}px (x:${Math.round(r.left)}, y:${Math.round(r.top)})`;
        return { short: size, full: size };
      }
      const cs = getComputedStyle(el);
      const primary = (cs.fontFamily || "").split(",")[0].replace(/^["']|["']$/g, "").trim();
      const hex = rgbToHex(cs.color);
      return {
        short: `${primary} · ${cs.fontSize} / ${cs.lineHeight} · w${cs.fontWeight} · ${hex}`,
        full: `Font: ${cs.fontFamily}\nSize: ${cs.fontSize} | Weight: ${cs.fontWeight} | Line-height: ${cs.lineHeight}\nColor: ${hex}`,
      };
    };
    const controller = new AbortController();
    const options = { capture: true, signal: controller.signal };
    const finish = (cancelled, output = "") => {
      if (settled) return;
      settled = true;
      controller.abort();
      clearTimeout(timeout);
      root.remove();
      if (zapper) resolve({ output: String(zapper.count) });
      else resolve(picking ? { cancelled, selector: output } : { cancelled, output });
    };
    const zapper = removing ? createZapper(banner, closeLabel, finish) : null;
    const timeout = setTimeout(() => finish(true), picking || removing ? 120000 : 60000);
    root.__hcCancel = () => finish(true);
    const valid = el => el && !root.contains(el) && (!removing || (el !== document.documentElement && el !== document.body));
    let point;
    const preview = () => {
      if (!point) return;
      const el = pickerTarget(document.elementFromPoint(point.x, point.y), pickerType);
      const url = image && valid(el) ? pickedImageUrl(el) : "";
      if (!valid(el) || (image && !url)) {
        box.style.display = "none";
        if (image) banner.textContent = hint;
        return;
      }
      const r = el.getBoundingClientRect();
      box.style.display = "block";
      box.style.left = `${r.left}px`;
      box.style.top = `${r.top}px`;
      box.style.width = `${r.width}px`;
      box.style.height = `${r.height}px`;
      if (!removing) banner.textContent = `${url || describe(el, r).short}  (${hint})`;
    };
    document.addEventListener("pointermove", e => {
      point = { x: e.clientX, y: e.clientY };
      preview();
    }, options);
    if (picking || image || removing) {
      document.addEventListener("pointerdown", e => {
        if (root.contains(e.target)) return;
        e.preventDefault();
        e.stopImmediatePropagation();
      }, options);
    }
    document.addEventListener("scroll", preview, options);
    window.addEventListener("resize", preview, options);
    document.addEventListener("click", e => {
      if (root.contains(e.target)) return;
      e.preventDefault();
      e.stopImmediatePropagation();
      const el = pickerTarget(e.target, pickerType);
      if (!valid(el)) return;
      if (zapper) {
        zapper.hide(el);
        box.style.display = "none";
        return;
      }
      if (image) {
        const url = pickedImageUrl(el);
        if (url) finish(false, url);
        return;
      }
      const output = picking ? computeUniqueSelector(el) : describe(el, el.getBoundingClientRect()).full;
      finish(!output, output);
    }, options);
    document.addEventListener("keydown", e => {
      if (zapper && (e.ctrlKey || e.metaKey) && !e.shiftKey && !e.altKey && e.key.toLowerCase() === "z") {
        if (zapper.undo.disabled || e.target.isContentEditable || e.target.matches?.("input, textarea")) return;
        e.preventDefault();
        e.stopImmediatePropagation();
        zapper.undo.click();
        return;
      }
      if (e.key !== "Escape") return;
      e.preventDefault();
      e.stopPropagation();
      finish(true);
    }, options);
  });
}

// Offline SEO META audit report generator (Title, Meta, Canonical, OG, Headings, Images alt, Links)
function collectPageSeoReport() {
  const meta = (sel) => document.querySelector?.(sel)?.getAttribute("content")?.trim() || "";
  const title = (document.title || "").trim();
  const description = meta('meta[name="description" i]');
  const canonical = document.querySelector('link[rel~="canonical" i][href]')?.href || "";
  const robots = meta('meta[name="robots" i]');
  const lang = document.documentElement?.getAttribute("lang")?.trim() || "";
  const ogTitle = meta('meta[property="og:title"]');
  const ogDesc = meta('meta[property="og:description"]');
  const ogImage = meta('meta[property="og:image"]');
  const h1s = document.querySelectorAll("h1");
  const headings = Array.from(h1s).slice(0, 3).map(h => h.textContent.trim()).filter(Boolean);
  const h2Count = document.querySelectorAll("h2").length;
  const h3Count = document.querySelectorAll("h3").length;
  let missingAlt = 0;
  let emptyAlt = 0;
  for (const img of document.images) {
    if (!img.hasAttribute("alt")) missingAlt++;
    else if (!img.alt.trim()) emptyAlt++;
  }
  let internal = 0;
  let external = 0;
  for (const a of document.links) {
    if (a.protocol !== "http:" && a.protocol !== "https:") continue;
    if (a.host === window.location.host) internal++;
    else external++;
  }
  const lines = [
    `# SEO Report: ${title || "(no title)"}`,
    `- **URL**: ${window.location?.href || document.baseURI || ""}`,
    `- **Title** (${title.length} chars): ${title || "(missing)"}`,
    `- **Description** (${description.length} chars): ${description || "(missing)"}`,
    `- **Canonical**: ${canonical || "(none)"}`,
    `- **Robots**: ${robots || "(default)"}`,
    `- **Lang**: ${lang || "(none)"}`,
    `- **Headings**: H1=${h1s.length}, H2=${h2Count}, H3=${h3Count}${headings.length ? ` | H1: ${headings.join(" / ")}` : ""}`,
    `- **Images**: ${document.images.length} total, ${missingAlt} missing alt, ${emptyAlt} empty alt`,
    `- **Links**: ${internal} internal, ${external} external`,
    `- **Open Graph**: title=${ogTitle ? "yes" : "no"}, description=${ogDesc ? "yes" : "no"}, image=${ogImage ? "yes" : "no"}`,
  ];
  return lines.join("\n");
}

// Find primary video or embedded player element
function findPrimaryVideoElement({ includeIframes = false, minReadyState = 1 } = {}) {
  const candidates = Array.from(document.querySelectorAll("video"));
  if (includeIframes && !candidates.length) {
    candidates.push(...document.querySelectorAll('iframe[src*="youtube"], iframe[src*="youtu.be"], iframe[src*="vimeo"], iframe[src*="bilibili"]'));
  }
  if (!candidates.length) return null;
  const area = (el) => {
    const r = el.getBoundingClientRect();
    return r.width * r.height;
  };
  return candidates.sort((a, b) => {
    const playing = Number(!b.paused) - Number(!a.paused);
    if (playing) return playing;
    const ready = Number(b.readyState >= minReadyState) - Number(a.readyState >= minReadyState);
    if (ready) return ready;
    return area(b) - area(a);
  })[0];
}

// Turn Off the Lights: 4-curtain cinema dim overlay keeping the video clickable
function toggleCinemaDimOverlay() {
  const HOST_ID = "hotkey-chain-cinema-dim";
  const existing = document.getElementById(HOST_ID);
  if (existing) {
    if (typeof existing.__hcCleanup === "function") existing.__hcCleanup();
    else existing.remove();
    return { output: "off" };
  }
  const target = findPrimaryVideoElement({ includeIframes: true });
  if (!target) return { errorKey: "content_noVideo", error: "No video found on this page" };

  const host = document.createElement("div");
  host.id = HOST_ID;
  host.style.cssText = "position:fixed!important;inset:0!important;pointer-events:none!important;z-index:2147483646!important;";
  const makeCurtain = () => {
    const d = document.createElement("div");
    d.style.cssText = "position:fixed!important;background:rgba(0,0,0,0.88)!important;pointer-events:auto!important;cursor:pointer!important;";
    d.addEventListener("click", cleanup);
    return d;
  };
  const top = makeCurtain();
  const bottom = makeCurtain();
  const left = makeCurtain();
  const right = makeCurtain();
  host.append(top, bottom, left, right);

  const sync = () => {
    const r = target.getBoundingClientRect();
    const vw = window.innerWidth;
    const vh = window.innerHeight;
    const t = Math.max(0, Math.round(r.top));
    const b = Math.min(vh, Math.round(r.bottom));
    const l = Math.max(0, Math.round(r.left));
    const ri = Math.min(vw, Math.round(r.right));
    top.style.left = "0px"; top.style.top = "0px"; top.style.width = `${vw}px`; top.style.height = `${t}px`;
    bottom.style.left = "0px"; bottom.style.top = `${b}px`; bottom.style.width = `${vw}px`; bottom.style.height = `${Math.max(0, vh - b)}px`;
    left.style.left = "0px"; left.style.top = `${t}px`; left.style.width = `${l}px`; left.style.height = `${Math.max(0, b - t)}px`;
    right.style.left = `${ri}px`; right.style.top = `${t}px`; right.style.width = `${Math.max(0, vw - ri)}px`; right.style.height = `${Math.max(0, b - t)}px`;
  };
  const onKeyDown = (e) => { if (e.key === "Escape") cleanup(); };
  function cleanup() {
    window.removeEventListener("scroll", sync, true);
    window.removeEventListener("resize", sync);
    document.removeEventListener("keydown", onKeyDown, true);
    host.remove();
  }
  host.__hcCleanup = cleanup;
  sync();
  window.addEventListener("scroll", sync, true);
  window.addEventListener("resize", sync);
  document.addEventListener("keydown", onKeyDown, true);
  document.documentElement.appendChild(host);
  return { output: "on" };
}

// Mirror / Rotate active video element
function transformActiveVideo(mode) {
  const video = findPrimaryVideoElement();
  if (!video) return { errorKey: "content_noVideo", error: "No video found on this page" };
  let mirrored = video.dataset.hcMirror === "1";
  let angle = parseInt(video.dataset.hcRotate || "0", 10) || 0;
  if (mode === "mirror") mirrored = !mirrored;
  else if (mode === "rotate90") angle = (angle + 90) % 360;
  else { mirrored = false; angle = 0; }
  video.dataset.hcMirror = mirrored ? "1" : "";
  video.dataset.hcRotate = String(angle);
  const parts = [];
  if (mirrored) parts.push("scaleX(-1)");
  if (angle) parts.push(`rotate(${angle}deg)`);
  video.style.transform = parts.join(" ");
  return { output: parts.length ? parts.join(" ") : "normal" };
}

// Offline RSVP Speed Reader overlay (SwiftRead / Spreed replacement)
function tokenizeRsvpText(text) {
  const tokens = [];
  for (const part of String(text || "").trim().split(/\s+/)) {
    if (!part) continue;
    if (/[\u4e00-\u9fff\u3040-\u30ff\uac00-\ud7af]/.test(part) && part.length > 4) {
      for (let i = 0; i < part.length; i += 3) tokens.push(part.slice(i, i + 3));
    } else {
      tokens.push(part);
    }
  }
  return tokens;
}

function showPageDialog(host, dialog, closeBtn, release) {
  const cleanup = () => {
    dialog.close();
    release();
    host.remove();
  };
  host.__hcCleanup = cleanup;
  closeBtn.addEventListener("click", cleanup);
  dialog.addEventListener("cancel", cleanup);
  dialog.addEventListener("click", e => {
    if (e.target !== dialog) return;
    const r = dialog.getBoundingClientRect();
    if (e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom) cleanup();
  });
  document.documentElement.appendChild(host);
  dialog.showModal();
}

function toggleRsvpReaderOverlay(initialWpm, closeLabel, articleSelector) {
  const HOST_ID = "hotkey-chain-rsvp-host";
  const existing = document.getElementById(HOST_ID);
  if (existing) {
    if (typeof existing.__hcCleanup === "function") existing.__hcCleanup();
    else existing.remove();
    return { output: "closed" };
  }
  const text = selectionOrArticle(articleSelector);
  const tokens = tokenizeRsvpText(text);
  if (!tokens.length) return { errorKey: "content_elementNotFound", error: "Element not found" };

  let wpm = initialWpm;
  let idx = 0;
  let playing = true;
  let timer = null;

  const host = document.createElement("div");
  host.id = HOST_ID;
  const shadow = host.attachShadow({ mode: "open" });
  const style = document.createElement("style");
  style.textContent = `
    .card::backdrop { background:rgba(15,23,42,0.82); }
    .card { box-sizing:border-box; background:#111827; color:#f8fafc; width:min(588px,92vw); border-radius:16px; padding:clamp(12px,4vw,24px); box-shadow:0 24px 60px rgba(0,0,0,0.45); border:1px solid #334155; font-family:system-ui,sans-serif; }
    .card[open] { display:flex; flex-direction:column; gap:16px; }
    .stage { height:120px; display:flex; align-items:center; justify-content:center; font-size:40px; font-weight:700; letter-spacing:0.02em; background:#0f172a; border-radius:12px; border:1px solid #1e293b; overflow:hidden; padding:0 16px; }
    .orp { color:#f43f5e; }
    .progress { height:4px; background:#1e293b; border-radius:999px; overflow:hidden; }
    .bar { height:100%; background:#38bdf8; width:0%; transition:width 80ms linear; }
    .controls { display:flex; align-items:center; justify-content:space-between; gap:8px; flex-wrap:wrap; }
    .group { display:flex; align-items:center; gap:6px; }
    button { border:1px solid #475569; background:#1e293b; color:#f8fafc; border-radius:8px; padding:6px 12px; font-size:13px; cursor:pointer; }
    button:hover { background:#334155; }
    .meta { font-size:12px; color:#94a3b8; }
  `;
  const card = document.createElement("dialog");
  card.setAttribute("aria-label", t("actionName_speed_read_rsvp", "RSVP"));
  card.className = "card";
  const stage = document.createElement("div");
  stage.className = "stage";
  const progress = document.createElement("div");
  progress.className = "progress";
  const bar = document.createElement("div");
  bar.className = "bar";
  progress.appendChild(bar);

  const controls = document.createElement("div");
  controls.className = "controls";
  const leftGroup = document.createElement("div");
  leftGroup.className = "group";
  const playBtn = document.createElement("button");
  playBtn.type = "button";
  const restartBtn = document.createElement("button");
  restartBtn.type = "button";
  restartBtn.textContent = "↺";
  const slowerBtn = document.createElement("button");
  slowerBtn.type = "button";
  slowerBtn.textContent = "−50";
  const fasterBtn = document.createElement("button");
  fasterBtn.type = "button";
  fasterBtn.textContent = "+50";
  leftGroup.append(playBtn, restartBtn, slowerBtn, fasterBtn);

  const meta = document.createElement("span");
  meta.className = "meta";
  const closeBtn = document.createElement("button");
  closeBtn.type = "button";
  closeBtn.textContent = closeLabel || "Close";
  controls.append(leftGroup, meta, closeBtn);
  card.append(stage, progress, controls);
  shadow.append(style, card);

  const renderWord = () => {
    const word = tokens[Math.min(idx, tokens.length - 1)] || "";
    const pivot = Math.floor(word.length * 0.35);
    stage.replaceChildren(
      document.createTextNode(word.slice(0, pivot)),
      (() => { const s = document.createElement("span"); s.className = "orp"; s.textContent = word[pivot] || ""; return s; })(),
      document.createTextNode(word.slice(pivot + 1))
    );
    bar.style.width = `${Math.round(((idx + 1) / tokens.length) * 100)}%`;
    meta.textContent = `${wpm} WPM · ${idx + 1}/${tokens.length}`;
    playBtn.textContent = playing ? "❚❚" : "▶";
  };
  const scheduleNext = () => {
    clearTimeout(timer);
    if (!playing) return;
    const word = tokens[idx] || "";
    const baseMs = Math.round(60000 / wpm);
    const pause = /[.!?。！？]$/.test(word) ? 1.8 : /[,;:，；：]$/.test(word) ? 1.35 : 1;
    timer = setTimeout(() => {
      if (idx + 1 < tokens.length) {
        idx++;
        renderWord();
        scheduleNext();
      } else {
        playing = false;
        renderWord();
      }
    }, Math.round(baseMs * pause));
  };
  const togglePlay = () => {
    if (!playing && idx >= tokens.length - 1) idx = 0;
    playing = !playing;
    renderWord();
    scheduleNext();
  };
  const changeSpeed = delta => {
    wpm = Math.max(150, Math.min(1000, wpm + delta));
    renderWord();
    scheduleNext();
  };
  card.addEventListener("keydown", e => {
    if (e.ctrlKey || e.metaKey || e.altKey) return;
    if (e.key === "ArrowUp" || e.key === "ArrowDown") {
      e.preventDefault();
      changeSpeed(e.key === "ArrowUp" ? 50 : -50);
    } else if (e.key === " " && e.target === card) {
      e.preventDefault();
      togglePlay();
    }
  });
  playBtn.addEventListener("click", togglePlay);
  restartBtn.addEventListener("click", () => { idx = 0; playing = true; renderWord(); scheduleNext(); });
  slowerBtn.addEventListener("click", () => changeSpeed(-50));
  fasterBtn.addEventListener("click", () => changeSpeed(50));
  window.__hcAutoScroll?.stop();
  showPageDialog(host, card, closeBtn, () => clearTimeout(timer));
  renderWord();
  scheduleNext();
  return { output: String(tokens.length) };
}

// Visor / Reading Ruler focus strip following pointer
function toggleReadingRulerOverlay() {
  const HOST_ID = "hotkey-chain-ruler-host";
  const existing = document.getElementById(HOST_ID);
  if (existing) {
    if (typeof existing.__hcCleanup === "function") existing.__hcCleanup();
    else existing.remove();
    return false;
  }
  const host = document.createElement("div");
  host.id = HOST_ID;
  host.style.cssText = "position:fixed!important;inset:0!important;pointer-events:none!important;z-index:2147483646!important;";
  const topBand = document.createElement("div");
  const bottomBand = document.createElement("div");
  const bandCss = "position:fixed!important;left:0!important;right:0!important;background:rgba(15,23,42,0.52)!important;pointer-events:none!important;";
  topBand.style.cssText = bandCss + "top:0!important;border-bottom:2px solid rgba(56,189,248,0.6)!important;";
  bottomBand.style.cssText = bandCss + "bottom:0!important;border-top:2px solid rgba(56,189,248,0.6)!important;";
  host.append(topBand, bottomBand);

  let halfHeight = 40;
  let lastY = Math.round(window.innerHeight * 0.4);
  const update = (y) => {
    lastY = y;
    const t = Math.max(0, Math.round(y - halfHeight));
    const b = Math.max(0, Math.round(window.innerHeight - (y + halfHeight)));
    topBand.style.height = `${t}px`;
    bottomBand.style.height = `${b}px`;
  };
  const onMove = (e) => update(e.clientY);
  const onResize = () => update(Math.min(lastY, window.innerHeight));
  const onKeyDown = (e) => {
    if (e.key === "Escape") cleanup();
    else if (e.ctrlKey || e.metaKey || e.altKey || e.target.isContentEditable || e.target.matches?.("input, textarea, select")) return;
    else if (e.key === "=" || e.key === "+") { halfHeight = Math.min(200, halfHeight + 10); update(lastY); }
    else if (e.key === "-") { halfHeight = Math.max(16, halfHeight - 10); update(lastY); }
  };
  const cleanup = () => {
    window.removeEventListener("resize", onResize);
    document.removeEventListener("mousemove", onMove, true);
    document.removeEventListener("keydown", onKeyDown, true);
    host.remove();
  };
  host.__hcCleanup = cleanup;
  update(lastY);
  window.addEventListener("resize", onResize);
  document.addEventListener("mousemove", onMove, true);
  document.addEventListener("keydown", onKeyDown, true);
  document.documentElement.appendChild(host);
  return true;
}

// Web Paint / Page Marker freehand annotation overlay
function togglePageDrawOverlay(closeLabel) {
  const HOST_ID = "hotkey-chain-draw-host";
  const existing = document.getElementById(HOST_ID);
  if (existing) {
    if (typeof existing.__hcCleanup === "function") existing.__hcCleanup();
    else existing.remove();
    return false;
  }
  const host = document.createElement("div");
  host.id = HOST_ID;
  const shadow = host.attachShadow({ mode: "open" });
  const style = document.createElement("style");
  style.textContent = `
    canvas { position:fixed; inset:0; z-index:2147483646; cursor:crosshair; touch-action:none; }
    .bar { position:fixed; top:14px; left:50%; transform:translateX(-50%); z-index:2147483647; display:flex; flex-wrap:wrap; justify-content:center; width:max-content; max-width:calc(100vw - 36px); align-items:center; gap:6px; background:#0f172a; color:#f8fafc; padding:6px 10px; border-radius:999px; box-shadow:0 12px 30px rgba(0,0,0,0.35); border:1px solid #334155; font-family:-apple-system,BlinkMacSystemFont,"Segoe UI",sans-serif; }
    .swatch { width:20px; height:20px; border-radius:50%; border:2px solid transparent; cursor:pointer; padding:0; }
    .swatch.active { border-color:#ffffff; transform:scale(1.1); }
    .btn { border:1px solid #475569; background:#1e293b; color:#f8fafc; border-radius:999px; padding:4px 10px; font-size:12px; cursor:pointer; }
    .btn:hover { background:#334155; }
  `;
  const canvas = document.createElement("canvas");
  const ctx2d = canvas.getContext("2d");
  const strokes = [];
  let currentStroke;
  const redraw = () => {
    ctx2d.clearRect(0, 0, window.innerWidth, window.innerHeight);
    for (const stroke of strokes) {
      ctx2d.globalAlpha = stroke.alpha;
      ctx2d.strokeStyle = stroke.color;
      ctx2d.lineWidth = stroke.width;
      ctx2d.stroke(stroke.path);
    }
  };
  const resize = () => {
    const dpr = window.devicePixelRatio || 1;
    canvas.width = Math.round(window.innerWidth * dpr);
    canvas.height = Math.round(window.innerHeight * dpr);
    canvas.style.width = window.innerWidth + "px";
    canvas.style.height = window.innerHeight + "px";
    ctx2d.scale(dpr, dpr);
    ctx2d.lineCap = ctx2d.lineJoin = "round";
    redraw();
  };
  resize();
  canvas.addEventListener("pointerdown", e => {
    if (!e.isPrimary || e.button !== 0 || currentStroke) return;
    canvas.setPointerCapture(e.pointerId);
    const path = new Path2D();
    path.moveTo(e.clientX, e.clientY);
    path.lineTo(e.clientX, e.clientY);
    currentStroke = { ...tool, path, pointerId: e.pointerId };
    strokes.push(currentStroke);
    redraw();
  });
  canvas.addEventListener("pointermove", e => {
    if (currentStroke?.pointerId !== e.pointerId) return;
    currentStroke.path.lineTo(e.clientX, e.clientY);
    redraw();
  });
  canvas.addEventListener("lostpointercapture", e => {
    if (currentStroke?.pointerId === e.pointerId) currentStroke = null;
  });

  const bar = document.createElement("div");
  bar.className = "bar";
  const presets = [
    { color: "#ef4444", width: 4, alpha: 1 },
    { color: "#facc15", width: 16, alpha: 0.45 },
    { color: "#3b82f6", width: 4, alpha: 1 },
    { color: "#22c55e", width: 4, alpha: 1 },
  ];
  let tool = presets[0];
  const swatches = presets.map((p, idx) => {
    const b = document.createElement("button");
    b.type = "button";
    b.className = "swatch" + (idx === 0 ? " active" : "");
    b.style.background = p.color;
    b.setAttribute("aria-label", p.color);
    b.setAttribute("aria-pressed", String(idx === 0));
    b.addEventListener("click", () => {
      tool = p;
      swatches.forEach(el => {
        el.classList.toggle("active", el === b);
        el.setAttribute("aria-pressed", String(el === b));
      });
    });
    return b;
  });
  const undoBtn = document.createElement("button");
  undoBtn.type = "button";
  undoBtn.className = "btn";
  undoBtn.textContent = "↶";
  undoBtn.title = t("toast_undo", "Undo");
  const undo = () => {
    currentStroke = null;
    strokes.pop();
    redraw();
  };
  undoBtn.addEventListener("click", undo);
  const clearBtn = document.createElement("button");
  clearBtn.type = "button";
  clearBtn.className = "btn";
  clearBtn.textContent = "✕";
  clearBtn.title = t("icon_reset", "Reset");
  clearBtn.addEventListener("click", () => { currentStroke = null; strokes.length = 0; redraw(); });
  const closeBtn = document.createElement("button");
  closeBtn.type = "button";
  closeBtn.className = "btn";
  closeBtn.textContent = closeLabel || "Close";

  const onKeyDown = e => {
    if (e.key === "Escape") cleanup();
    else if ((e.ctrlKey || e.metaKey) && !e.shiftKey && !e.altKey && e.key.toLowerCase() === "z" && strokes.length) {
      if (e.target.isContentEditable || e.target.matches?.("input, textarea")) return;
      e.preventDefault();
      e.stopPropagation();
      undo();
    }
  };
  const cleanup = () => {
    document.removeEventListener("keydown", onKeyDown, true);
    window.removeEventListener("resize", resize);
    host.remove();
  };
  host.__hcCleanup = cleanup;
  closeBtn.addEventListener("click", cleanup);
  bar.append(...swatches, undoBtn, clearBtn, closeBtn);
  shadow.append(style, canvas, bar);
  window.addEventListener("resize", resize);
  document.addEventListener("keydown", onKeyDown, true);
  document.documentElement.appendChild(host);
  return true;
}

// Offline Email Extractor (mailto: + visible text)
function collectPageEmails() {
  const found = new Set();
  const re = /[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}/g;
  const addFrom = (str) => {
    for (const m of String(str || "").matchAll(re)) found.add(m[0].toLowerCase());
  };
  for (const link of document.links) {
    if (link.protocol !== "mailto:") continue;
    for (const address of link.pathname.split(",")) {
      try { addFrom(decodeURIComponent(address)); }
      catch { addFrom(address); }
    }
  }
  addFrom(document.body?.innerText);
  return Array.from(found).join("\n");
}

function toggleSvgExtractorOverlay(closeLabel) {
  const HOST_ID = "hotkey-chain-svg-host";
  const existing = document.getElementById(HOST_ID);
  if (existing) {
    if (typeof existing.__hcCleanup === "function") existing.__hcCleanup();
    else existing.remove();
    return { count: "closed" };
  }
  const svgs = new Map();
  const serializer = new XMLSerializer();
  for (const el of document.querySelectorAll("svg")) {
    if (el.ownerSVGElement) continue;
    const clone = el.cloneNode(true);
    for (const script of clone.querySelectorAll("script")) script.remove();
    for (const node of [clone, ...clone.querySelectorAll("*")]) {
      for (const attr of [...node.attributes]) {
        if (/^on/i.test(attr.name) || (attr.localName === "href" && /^\s*javascript:/i.test(attr.value))) {
          node.removeAttributeNode(attr);
        }
      }
    }
    const markup = serializer.serializeToString(clone);
    if (!svgs.has(markup)) svgs.set(markup, el.getBoundingClientRect());
    if (svgs.size === 60) break;
  }
  if (!svgs.size) return { errorKey: "content_noSvgsFound", error: "No inline SVGs found on this page" };

  const host = document.createElement("div");
  host.id = HOST_ID;
  const shadow = host.attachShadow({ mode: "open" });
  const style = document.createElement("style");
  style.textContent = `
    dialog::backdrop { background:rgba(15,23,42,0.68); }
    dialog { padding:0; border:0; background:#fff; color:#0f172a; width:min(760px,92vw); max-height:82vh; border-radius:16px; font-family:system-ui,sans-serif; box-shadow:0 24px 60px rgba(0,0,0,0.4); }
    dialog[open] { display:flex; flex-direction:column; }
    .head { display:flex; align-items:center; justify-content:space-between; padding:14px 18px; border-bottom:1px solid #e2e8f0; }
    .title { font-weight:700; font-size:15px; }
    .grid { padding:16px; overflow:auto; display:grid; grid-template-columns:repeat(auto-fill,minmax(130px,1fr)); gap:12px; }
    .item { border:1px solid #e2e8f0; border-radius:10px; padding:10px; display:flex; flex-direction:column; align-items:center; gap:8px; background:#f8fafc; }
    .preview { width:72px; height:72px; display:flex; align-items:center; justify-content:center; background:repeating-conic-gradient(#e2e8f0 0% 25%, #ffffff 0% 50%) 50%/12px 12px; border-radius:6px; overflow:hidden; }
    .preview img { max-width:60px; max-height:60px; }
    .dim { font-size:11px; color:#64748b; }
    .btns { display:flex; gap:6px; }
    a,button { text-decoration:none; border:1px solid #cbd5e1; background:#ffffff; color:#0f172a; border-radius:6px; padding:3px 8px; font-size:11px; cursor:pointer; }
    a:hover,button:hover { background:#f1f5f9; }
    @media (prefers-color-scheme:dark) {
      dialog,.item,a,button { color:#f1f5f9; background:#1e293b; border-color:#475569; }
      .dim { color:#cbd5e1; }
      a:hover,button:hover { background:#334155; }
    }
  `;
  const modal = document.createElement("dialog");
  const head = document.createElement("div");
  head.className = "head";
  const title = document.createElement("div");
  title.className = "title";
  title.textContent = `SVG (${svgs.size})`;
  modal.setAttribute("aria-label", title.textContent);
  const closeBtn = document.createElement("button");
  closeBtn.type = "button";
  closeBtn.textContent = closeLabel || "Close";
  head.append(title, closeBtn);

  const grid = document.createElement("div");
  grid.className = "grid";
  const objectUrls = [];
  for (const [markup, rect] of svgs) {
    const number = objectUrls.length + 1;
    const card = document.createElement("div");
    card.className = "item";
    const preview = document.createElement("div");
    preview.className = "preview";
    const blob = new Blob([markup], { type: "image/svg+xml;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    objectUrls.push(url);
    const img = document.createElement("img");
    img.src = url;
    img.alt = `SVG ${number}`;
    preview.appendChild(img);

    const dim = document.createElement("div");
    dim.className = "dim";
    dim.textContent = `${Math.round(rect.width)}×${Math.round(rect.height)}`;
    const btns = document.createElement("div");
    btns.className = "btns";
    const copyBtn = document.createElement("button");
    copyBtn.type = "button";
    copyBtn.textContent = t("btn_copySvg", "Copy SVG");
    copyBtn.addEventListener("click", async () => {
      const res = await chrome.runtime.sendMessage({ action: "copyOverlayText", text: markup }).catch(() => null);
      copyBtn.textContent = res?.success ? "✓" : t("content_copyFailed", "Copy failed");
    });
    const download = document.createElement("a");
    download.href = url;
    download.download = `icon-${number}.svg`;
    download.textContent = ".svg";
    download.title = download.download;
    btns.append(copyBtn, download);
    card.append(preview, dim, btns);
    grid.appendChild(card);
  }

  modal.append(head, grid);
  shadow.append(style, modal);
  showPageDialog(host, modal, closeBtn, () => {
    for (const url of objectUrls) URL.revokeObjectURL(url);
  });
  return { count: svgs.size };
}

// Show Password / Hide Password toggle
function togglePasswordFields() {
  const revealed = Array.from(document.querySelectorAll('input[data-hc-pw-revealed="1"]'));
  if (revealed.length) {
    for (const input of revealed) {
      input.type = "password";
      delete input.dataset.hcPwRevealed;
    }
    return { shown: false, output: "hidden" };
  }
  const fields = Array.from(document.querySelectorAll('input[type="password"]'));
  if (!fields.length) return { errorKey: "content_noPasswordsFound", error: "No password fields found on this page" };
  for (const input of fields) {
    input.type = "text";
    input.dataset.hcPwRevealed = "1";
  }
  return { shown: true, output: String(fields.length) };
}

// Table Sorter: make static HTML tables sortable by clicking column headers
function enablePageTableSorting() {
  const tables = Array.from(document.querySelectorAll("table"));
  let enabled = 0;
  const parseSortValue = (text) => {
    const clean = String(text || "").trim();
    const num = Number(clean.replace(/[$€£¥,%\s]/g, ""));
    if (clean && !Number.isNaN(num) && /^[$€£¥+\-\s]*\d[\d,.]*%?$/.test(clean)) return { type: "num", val: num };
    return { type: "str", val: clean };
  };
  for (const table of tables) {
    const allRows = Array.from(table.querySelectorAll("tr"));
    if (allRows.length < 2) continue;
    const headerRow = table.querySelector("thead tr") || allRows[0];
    const headers = Array.from(headerRow.children).filter((c) => c.tagName === "TH" || c.tagName === "TD");
    if (!headers.length) continue;
    enabled++;
    if (table.dataset.hcSortable === "1") continue;
    table.dataset.hcSortable = "1";
    headers.forEach((th, colIdx) => {
      th.style.cursor = "pointer";
      th.dataset.hcSortDir = "";
      th.addEventListener("click", () => {
        const asc = th.dataset.hcSortDir !== "asc";
        headers.forEach((h) => { h.dataset.hcSortDir = ""; });
        th.dataset.hcSortDir = asc ? "asc" : "desc";
        const body = table.tBodies?.[0] || table;
        const rows = Array.from(body.rows || body.querySelectorAll(":scope > tr")).filter((r) => r !== headerRow);
        rows.sort((a, b) => {
          const av = parseSortValue(a.cells?.[colIdx]?.innerText || a.cells?.[colIdx]?.textContent || "");
          const bv = parseSortValue(b.cells?.[colIdx]?.innerText || b.cells?.[colIdx]?.textContent || "");
          let cmp;
          if (av.type === "num" && bv.type === "num") cmp = av.val - bv.val;
          else cmp = String(av.val).localeCompare(String(bv.val), undefined, { numeric: true, sensitivity: "base" });
          return asc ? cmp : -cmp;
        });
        for (const r of rows) body.appendChild(r);
      });
    });
  }
  return enabled;
}

window.__hotkeyChainContentLoaded;
