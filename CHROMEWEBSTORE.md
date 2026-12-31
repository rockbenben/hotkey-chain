# Chrome Web Store Listing — Hotkey Chain

## Store Listing

**Extension Name** [REQUIRED]
Hotkey Chain

**Short Description** [REQUIRED]
Shortcuts for your browser: chain 142+ actions and run them by hotkey, address bar, right-click, schedule, or URL match.

**Detailed Description** [REQUIRED]
Hotkey Chain turns everyday browsing into one-click automations. Compose a chain of browser actions, then run the whole chain from a single keystroke.

Key Features:
- Chain 142+ built-in actions spanning tabs, windows, pages, media, on-device AI, and extension control.
- Trigger a chain however suits you: a keyboard shortcut (Ctrl+Shift+H runs the default chain, Ctrl+Shift+1/2/3 run chains 1–3), the toolbar icon, the side panel, an address-bar command, the right-click menu, a recurring schedule, or automatically when a matching page or single-page-app route loads.
- Dedicated side panel: browse any webpage while triggering and inspecting chains beside it.
- On-device AI: summarize, explain, or translate page content and text selections with the browser's built-in model. Nothing is sent to a server.
- Workflow automation pipeline: orchestrate multi-chain execution (Chain A ➔ Chain B) with automatic success transitions, failure fallback routes, and context data piping ({output}, {{output}}, {prev.output}).
- Everyday automation: tidy and group your tabs, reclaim memory from inactive ones, wait for a page to finish loading, or adjust per-site permissions — each is one action in a chain.
- In-page tools: edit a page in place, pull out every link or image URL, copy the page's HTML, or capture a clean MHTML snapshot.
- 58 ready-made templates, grouped by category and searchable by name, so you can start from a working chain instead of an empty one.
- Inter-extension automation: run this extension’s chain commands, manage other extensions through Chrome, or send messages to extensions that support external messaging.
- Local configuration storage, zero tracking and zero developer data collection. Network actions contact only the selected destinations.

How to Use:
1. Click the Hotkey Chain toolbar icon to open the quick launcher by default, or press Ctrl+Shift+H to run your default chain if that shortcut is assigned.
2. Start from one of the 58 ready-made templates, or create a blank chain.
3. Add actions to your chain in sequence with optional delays and parameters.
4. Assign a keyboard shortcut or trigger rule, and run it whenever you browse.

Privacy & Permissions:
Hotkey Chain keeps chains and settings locally, has no developer-operated backend, and collects no personal information for the developer. Search, translation, URL, download and extension-message actions can send the necessary information to their configured destination. Every permission supports a configured action or an extension feature.

Support & Feedback:
Open-source on GitHub: https://github.com/rockbenben/hotkey-chain
Report issues: https://github.com/rockbenben/hotkey-chain/issues

**Category** [REQUIRED]
Productivity

**Single Purpose** [REQUIRED]
Combines multiple browser actions into automated chains triggered by keyboard shortcuts, menus, schedules, or URL rules.

**Primary Language** [REQUIRED]
English

## Graphics & Assets

| Asset | Dimensions | Status | Filename |
|-------|-----------|--------|----------|
| Store Icon [REQUIRED] | 128×128 PNG | ✅ Ready | `extension/icons/icon128.png` |
| Screenshot 1 [REQUIRED] | 1280×800 or 640×400 | ✅ Ready | `assets/screenshot/1-chain-list.png` |
| Screenshot 2 [RECOMMENDED] | 1280×800 or 640×400 | ✅ Ready | `assets/screenshot/2-chain-editor.png` |
| Screenshot 3 [RECOMMENDED] | 1280×800 or 640×400 | ✅ Ready | `assets/screenshot/3-templates.png` |
| Screenshot 4 | 1280×800 or 640×400 | ✅ Ready | `assets/screenshot/4-schedule.png` |
| Screenshot 5 | 1280×800 or 640×400 | ✅ Ready | `assets/screenshot/5-action-library.png` |
| Small Promo Tile [RECOMMENDED] | 440×280 | ✅ Ready | `assets/screenshot/small.png` |
| Marquee Promo Tile | 1400×560 | ✅ Ready | `assets/screenshot/marquee.png` |
| Social preview card | 1280×640 | ✅ Ready | `assets/social-card.png` |

> Simplified-Chinese variants of screenshots 1–5 live in `assets/screenshot/zh/`.
> These are **rendered** from `assets/promo/*.html` (small, marquee, social card). The five
> screenshots are shot from the running extension instead — see CONTRIBUTING.md for both.

### Screenshot Notes
- Screenshot 1: Options dashboard — chain cards with trigger badges, live step timeline, and quick-run controls.
- Screenshot 2: Visual chain editor — drag-and-drop actions, per-step delays, and template variables.
- Screenshot 3: Template gallery — 58 presets with category filters and instant search.
- Screenshot 4: Per-chain schedule and URL auto-run triggers.
- Screenshot 5: Grouped action picker covering tab management, on-device AI actions, and in-page utilities.

## Permissions Justification

| Permission | Type | Justification |
|------------|------|---------------|
| `storage` | permissions | Stores the user’s chains, settings, language, keep-awake state and recent run history locally via `chrome.storage.local`. No extension-operated remote storage. |
| `activeTab` | permissions | Supports page actions on the active tab following a user gesture; configured actions and URL auto-run also use the declared host permissions. |
| `scripting` | permissions | Injects the bundled page-action script on demand, executes helpers for the configured actions and element picker, and registers the optional floating dock script when enabled and at least one chain is pinned to it. |
| `tabs` | permissions | Reads tab URLs and titles to close duplicates, sort tabs by URL, group by domain, discard tabs to free RAM, switch/move tabs, substitute {url} and {title} template variables, and evaluate URL auto-run rules. |
| `tabGroups` | permissions | Powers "Group tabs by domain", "Ungroup all tabs", "Collapse all tab groups", and "Expand all tab groups" via `chrome.tabGroups`. |
| `sessions` | permissions | Powers the "Reopen closed tab" action (`chrome.sessions.restore`). |
| `contextMenus` | permissions | Adds the toolbar-icon and in-page right-click menus that let users run a chain on a page, selection, link, image, or media element. |
| `bookmarks` | permissions | Powers "Bookmark page" and "Bookmark all tabs" (`chrome.bookmarks.create`). |
| `management` | permissions | Lists installed extensions and performs Chrome-supported management operations: enable/disable, uninstall (with Chrome confirmation), reload an enabled dev extension, launch a Chrome app, and open extension information/options/homepage/store pages. It does not invoke another extension’s private commands. |
| `clipboardWrite` | permissions | Powers "Copy URL/Title/Selection", "Copy as Markdown link", "Copy page HTML", "Extract all links/images", and "Copy all tabs". |
| `offscreen` | permissions | Writes configured action outputs to the clipboard in a private extension document instead of passing the text to webpage scripts. |
| `clipboardRead` | permissions | Reads the clipboard only when a user-configured chain uses the {clipboard} template variable. |
| `downloads` | permissions | Saves screenshots and MHTML archives, submits links to Chrome downloads when a configured batch-download action runs, and opens the Downloads folder. |
| `notifications` | permissions | Shows the "Show notification" action, AI summary results, and surfaces chain run execution feedback and error messages. |
| `tts` | permissions | Powers "Read selection aloud", "Speak custom text", and "Stop reading" via `chrome.tts`. |
| `alarms` | permissions | Runs chains on a user-set repeating schedule in minutes or one-time countdown in seconds via `chrome.alarms`. |
| `browsingData` | permissions | Powers "Clear browser cache", "Clear this site’s data", "Clear all cookies", and "Clear downloads history" when configured chains execute these actions. |
| `history` | permissions | Powers "Remove this page from history" (`chrome.history.deleteUrl`). |
| `power` | permissions | Powers the "Keep awake" toggle (`chrome.power.requestKeepAwake`); released when toggled off. |
| `readingList` | permissions | Powers "Add to reading list": queries Chrome’s reading list by the current URL to avoid duplicates, then adds the tab title and URL when missing. It does not edit or remove existing entries. |
| `search` | permissions | Powers "Search the selection" using the user's default search engine (`chrome.search.query`). |
| `pageCapture` | permissions | Powers "Save page as MHTML" (`chrome.pageCapture.saveAsMHTML`). |
| `sidePanel` | permissions | Powers the dedicated Hotkey Chain side panel companion and the "Open side panel" action (`chrome.sidePanel.open`) to manage and run chains alongside any webpage. |
| `webNavigation` | permissions | Detects completed HTTP(S) main-frame navigations and SPA route changes to run configured URL auto-run chains (`chrome.webNavigation`). |
| `contentSettings` | permissions | Powers per-site content rule toggles: "Toggle JavaScript for site", "Toggle images for site", and "Toggle popups for site" (`chrome.contentSettings`). |
| `topSites` | permissions | Powers the "Open top sites" action to launch the user's most frequently visited work sites in background tabs (`chrome.topSites.get`). |
| `<all_urls>` | host_permissions | Supports configured page actions and URL auto-run rules across supported sites, plus the optional floating dock on HTTP(S) pages when enabled and at least one chain is pinned. Browser-restricted pages still cannot be injected. The extension does not collect page data for analytics or telemetry. |

### On-demand page actions

Chrome loads the bundled `content.js` on demand when a chain or the element picker needs it.
The script handles subsequent requests in that document. The optional floating dock uses a separate `dock.js` script, registered on HTTP(S) pages only when enabled and a chain is pinned to it; it can be hidden per site or tab.
The toolbar badge and extension views show progress without injecting a progress overlay.

## Privacy & Data Use

### Data Collection

**Does the extension collect user data for the developer?** No. The following describes developer collection and sharing, not user-configured navigation, search, downloads or external messages. Review the current store disclosure requirements before submission.

| Data Type | Collected by developer? | Sent to developer? | Purpose | Shared by developer? |
|-----------|-----------|------------------------|---------|---------------------------|
| Personally identifiable info | No | No | N/A | No |
| Health info | No | No | N/A | No |
| Financial info | No | No | N/A | No |
| Authentication info | No | No | N/A | No |
| Personal communications | No | No | N/A | No |
| Location | No | No | N/A | No |
| Web history | No | No | N/A | No |
| User activity | No | No | N/A | No |
| Website content | No | No | N/A | No |

### Data Use Certification
- [x] Data is NOT sold to third parties
- [x] Data is NOT used for purposes unrelated to the extension's core functionality
- [x] Data is NOT used for creditworthiness or lending purposes

## Privacy Policy

**Privacy Policy URL** [REQUIRED if collecting data, RECOMMENDED otherwise]
https://github.com/rockbenben/hotkey-chain/blob/main/docs/privacy-policy.md

## Distribution

**Visibility**: Public
**Regions**: All regions
**Pricing**: Free

## Developer Info

**Publisher Name** [REQUIRED]
rockbenben

**Contact Email** [REQUIRED]
pr@newzone.top

**Support URL / Email** [RECOMMENDED]
https://github.com/rockbenben/hotkey-chain/issues

**Homepage URL** [RECOMMENDED]
https://github.com/rockbenben/hotkey-chain

## Version History

See the [GitHub Releases](https://github.com/rockbenben/hotkey-chain/releases) for published versions and release notes. The current source version is defined in `extension/manifest.json`.
