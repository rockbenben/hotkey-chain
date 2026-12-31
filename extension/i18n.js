var localeOverride, localeOverrideMap, localeLoad;

function t(key, fallback = "", args = null) {
  const replacements = args == null ? [] : (Array.isArray(args) ? args : [args]).map(String);
  const override = localeOverrideMap?.[key];
  if (!override) {
    try {
      const message = chrome.i18n.getMessage(key, replacements);
      if (message) return message;
    } catch {}
  }
  return (override || fallback || key).replace(/\$([1-9])/g, (token, n) => replacements[n - 1] ?? token);
}

async function readLocalePack(locale) {
  if (!/^[a-z]{2}(?:_[A-Z]{2})?$/.test(locale)) return null;
  const response = await fetch(chrome.runtime.getURL(`_locales/${locale}/messages.json`));
  if (!response.ok) return null;
  const messages = {};
  for (const [key, entry] of Object.entries(await response.json())) {
    if (typeof entry.message === "string") messages[key] = entry.message;
  }
  return messages;
}

async function loadLocaleMessages(locale, read = readLocalePack) {
  if (locale === undefined) {
    const stored = await chrome.storage.local.get("localeOverride");
    locale = stored.localeOverride || "auto";
  }
  if (locale === localeOverride && localeLoad) return localeLoad;
  localeOverride = locale;
  localeOverrideMap = null;
  if (locale === "auto") {
    localeLoad = null;
    return;
  }
  const pending = localeLoad = read(locale).catch(() => null);
  const messages = await pending;
  if (localeLoad !== pending) return;
  localeOverrideMap = messages;
  if (!messages) localeLoad = null;
}
