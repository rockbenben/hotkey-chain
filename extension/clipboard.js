async function writeClipboard(text) {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    // Offscreen documents cannot receive focus. Chrome's clipboard permission
    // allows copying from a selection within this extension-owned document.
    const field = document.createElement("textarea");
    field.value = text;
    document.body.append(field);
    try {
      field.select();
      return document.execCommand("copy");
    } finally {
      field.remove();
    }
  }
}

chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
  if (message?.target !== "extension-clipboard" || sender.id !== chrome.runtime.id ||
      sender.tab || typeof message.text !== "string") return;
  (async () => {
    try {
      sendResponse({ success: await writeClipboard(message.text) });
    } catch {
      sendResponse({ success: false });
    }
  })();
  return true;
});
