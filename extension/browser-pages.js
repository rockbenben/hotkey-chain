const BROWSER_PAGES = {
  downloads: "chrome://downloads/",
  history: "chrome://history/",
  bookmarks: "chrome://bookmarks/",
  extensions: "chrome://extensions/",
  settings: "chrome://settings/",
  shortcuts: "chrome://extensions/shortcuts",
  clear_browsing_data: "chrome://settings/clearBrowserData",
  site_settings: "chrome://settings/content",
};

const BROWSER_PAGE_OPTIONS = Object.keys(BROWSER_PAGES);

function browserPageKey(page) {
  return BROWSER_PAGE_OPTIONS.includes(page) ? page : "downloads";
}

function browserPageUrl(page, tabUrl) {
  const key = browserPageKey(page);
  if (key === "site_settings" && /^https?:/i.test(tabUrl || "")) {
    return `chrome://settings/content/siteDetails?site=${encodeURIComponent(new URL(tabUrl).origin)}`;
  }
  return BROWSER_PAGES[key];
}

async function openChromePage(page, windowId, onCreate = start => start(), signal, tabUrl) {
  const url = browserPageUrl(page, tabUrl);
  const tabs = await chrome.tabs.query(windowId == null ? { currentWindow: true } : { windowId });
  signal?.throwIfAborted();
  const existing = tabs.find(tab => (tab.pendingUrl || tab.url) === url);
  if (existing) return chrome.tabs.update(existing.id, { active: true });
  return onCreate(() => chrome.tabs.create(windowId == null ? { url } : { url, windowId }));
}

function windowSize({ width, height } = {}) {
  return {
    width: actionNumber("width", width),
    height: actionNumber("height", height),
  };
}

function tilePosition(position) {
  return ["left", "right", "top", "bottom"].includes(position) ? position : "right";
}

function navigationUrl(value) {
  const url = value.trim();
  if (!url || /[\r\n\t]/.test(url)) return "";
  const explicit = /^(?:https?|file):\/\//i.test(url);
  if (!explicit && /^[a-z][a-z\d+.-]*:/i.test(url) && !/^[\w.-]+:\d+(?:[/?#]|$)/.test(url)) return "";
  const target = explicit ? url : "https://" + url;
  return URL.canParse(target) ? target : "";
}

// Chrome exposes getZoom/setZoom, but no relative zoom command. Use Chromium's
// browser presets and include the user's custom default (not a fixed 10% step).
// https://chromium.googlesource.com/chromium/src/+/main/third_party/blink/common/page/page_zoom.cc
function nextBrowserZoom(current, increase, defaultFactor) {
  const factors = [0.25, 1 / 3, 0.5, 2 / 3, 0.75, 0.8, 0.9, 1, 1.1, 1.25, 1.5, 1.75, 2, 2.5, 3, 4, 5];
  if (Number.isFinite(defaultFactor) && defaultFactor >= 0.25 && defaultFactor <= 5) factors.push(defaultFactor);
  factors.sort((a, b) => a - b);
  const tolerance = 0.0001;
  return increase ? factors.find(factor => factor > current + tolerance)
    : factors.findLast(factor => factor < current - tolerance);
}

async function openCurrentSidePanel(windowId) {
  const id = windowId ?? (await chrome.windows.getCurrent()).id;
  await chrome.sidePanel.open({ windowId: id });
}
