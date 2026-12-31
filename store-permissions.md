# Hotkey Chain — Store Permission Justifications

Paste each line into the Chrome Web Store dashboard ("Privacy practices" → permission justifications) and the Edge Add-ons "Permissions justification" field. Every justification maps to a concrete feature/API in the extension.

## Single purpose

Hotkey Chain lets users combine multiple browser actions into a reusable "chain" and run it by hotkey, the address bar, a right-click, a schedule, or automatic URL matching. All permissions exist solely to perform the user-configured actions inside a chain.

## Permission justifications

| Permission | Justification |
| --- | --- |
| `storage` | Stores the user’s chains, settings, language, keep-awake state and recent run history locally via `chrome.storage.local`. No extension-operated remote storage. |
| `activeTab` | Supports page actions on the active tab following a user gesture; configured actions and URL auto-run also use the declared host permissions. |
| `scripting` | Injects the bundled page-action script on demand, executes helpers for the configured actions and element picker, and registers the optional floating dock script when enabled and at least one chain is pinned to it. |
| `tabs` | Reads tab URLs and titles to close duplicates, sort tabs by URL, group by domain, discard tabs to free RAM, switch/move tabs, substitute {url} and {title} template variables, and evaluate URL auto-run rules. |
| `tabGroups` | Powers "Group tabs by domain", "Ungroup all tabs", "Collapse all tab groups", and "Expand all tab groups" via `chrome.tabGroups`. |
| `sessions` | Powers the "Reopen closed tab" action (`chrome.sessions.restore`). |
| `contextMenus` | Adds the toolbar-icon and in-page right-click menus that let users run a chain on a page, selection, link, image, or media element. |
| `bookmarks` | Powers "Bookmark page" and "Bookmark all tabs" (`chrome.bookmarks.create`). |
| `management` | Lists installed extensions and performs Chrome-supported management operations: enable/disable, uninstall (with Chrome confirmation), reload an enabled dev extension, launch a Chrome app, and open extension information/options/homepage/store pages. It does not invoke another extension’s private commands. |
| `clipboardWrite` | Powers "Copy URL/Title/Selection", "Copy as Markdown link", "Copy page HTML", "Extract all links/images", and "Copy all tabs". |
| `offscreen` | Writes configured action outputs to the clipboard in a private extension document instead of passing the text to webpage scripts. |
| `clipboardRead` | Reads the clipboard only when a user-configured chain uses the {clipboard} template variable. |
| `downloads` | Saves screenshots and MHTML archives, submits links to Chrome downloads when a configured batch-download action runs, and opens the Downloads folder. |
| `notifications` | Shows the "Show notification" action, AI summary results, and surfaces chain run execution feedback and error messages. |
| `tts` | Powers "Read selection aloud", "Speak custom text", and "Stop reading" via `chrome.tts`. |
| `alarms` | Runs chains on a user-set repeating schedule in minutes or one-time countdown in seconds via `chrome.alarms`. |
| `browsingData` | Powers "Clear browser cache", "Clear this site’s data", "Clear all cookies", and "Clear downloads history" when configured chains execute these actions. |
| `history` | Powers "Remove this page from history" (`chrome.history.deleteUrl`). |
| `power` | Powers the "Keep awake" toggle (`chrome.power.requestKeepAwake`); released when toggled off. |
| `readingList` | Powers "Add to reading list": queries Chrome’s reading list by the current URL to avoid duplicates, then adds the tab title and URL when missing. It does not edit or remove existing entries. |
| `search` | Powers "Search the selection" using the user's default search engine (`chrome.search.query`). |
| `pageCapture` | Powers "Save page as MHTML" (`chrome.pageCapture.saveAsMHTML`). |
| `sidePanel` | Powers the dedicated Hotkey Chain side panel companion and the "Open side panel" action (`chrome.sidePanel.open`) to manage and run chains alongside any webpage. |
| `webNavigation` | Detects completed HTTP(S) main-frame navigations and SPA route changes to run configured URL auto-run chains (`chrome.webNavigation`). |
| `contentSettings` | Powers per-site content rule toggles: "Toggle JavaScript for site", "Toggle images for site", and "Toggle popups for site" (`chrome.contentSettings`). |
| `topSites` | Powers the "Open top sites" action to launch the user's most frequently visited work sites in background tabs (`chrome.topSites.get`). |

## Host permission justification

| Host permission | Justification |
| --- | --- |
| `<all_urls>` | Supports configured page actions and URL auto-run rules across supported sites, plus the optional floating dock on HTTP(S) pages when enabled and at least one chain is pinned. Browser-restricted pages still cannot be injected. The extension does not collect page data for analytics or telemetry. |

### On-demand page actions

Chrome loads the bundled `content.js` on demand when a chain or the element picker needs it.
The script handles subsequent requests in that document. The optional floating dock uses a separate `dock.js` script, registered on HTTP(S) pages only when enabled and a chain is pinned to it; it can be hidden per site or tab.
The toolbar badge and extension views show progress without injecting a progress overlay.

## Remote code

No. The extension runs only the JavaScript bundled in the package; it does not load or execute any remote/eval'd code.

## Data collection & privacy

- The extension does **not** collect user data for the developer, track usage, or sell data. User-configured external actions can send information directly to their selected website or extension.
- All configuration (chains, settings, language) is stored locally in the browser via `chrome.storage.local`; export/import is a manual, user-initiated file the user controls.
- No analytics, no tracking, no remote servers.
