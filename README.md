# 🔗 Hotkey Chain (Chrome Extension)

> Chain 142+ browser actions and run them by hotkey, side panel, address bar, right-click, schedule, or URL match

**English** · [简体中文](README.zh.md)

[![License: MIT](https://img.shields.io/badge/license-MIT-green.svg)](LICENSE) [![365 Open Source Plan #014](https://img.shields.io/badge/365%20Open%20Source%20Plan-%23014-1f6feb)](https://github.com/rockbenben/365opensource)

**[⬇ Install from the Chrome Web Store](https://chromewebstore.google.com/detail/hotkey-chain/kcinhmiihahdgckoonemglanjpggdldb)** · [load an unpacked build](#-installation)

![Chain list](assets/screenshot/1-chain-list.png)

Think of macOS/iOS Shortcuts, but living inside Chrome. Build a sequence once (a "chain"), then run it anywhere — with per-step delays, conditions, variables, and chains that call other chains.

## Table of Contents

- [Highlights](#-highlights)
- [Compatibility](#-compatibility)
- [Triggers](#-triggers)
- [Actions](#-actions)
- [Flow control & variables](#-flow-control--variables)
- [Curated Template Library (58 Presets)](#-curated-template-library-58-presets)
- [On-Device AI Requirements](#-on-device-ai-requirements)
- [Permissions & privacy](#-permissions--privacy)
- [Installation](#-installation)
- [Quick Start](#-quick-start)
- [Configuration](#️-configuration)
- [Internationalization](#-internationalization)

## 🧩 Compatibility

| Aspect | Supported |
| --- | --- |
| Browser | Chromium 120+ (including Chrome and Edge) |
| Install | Chrome Web Store, or load `extension/` unpacked — no build step |
| On-device AI | The Prompt API requires a supported desktop browser, hardware, and an available local model (see [requirements](#-on-device-ai-requirements)) |
| Where chains run | Any `http(s)` page. Browser pages (`chrome://`, the Web Store) restrict page scripts; actions that require a web page may be rejected or report an error |
| Data | Settings and run history are local; no account, extension-managed sync, or backend. Actions that open external services contact their selected destinations. |

## ✨ Highlights

- **142+ actions**: across pages, tabs, windows, media, content, on-device AI, site content permissions, and browser automation
- **Built-in On-Device AI (Prompt API)**: summarize, explain, and translate selection or page content locally via Gemini Nano without sending the prompt to a cloud AI service; fully configurable target language (English, Chinese, Japanese, French, German, etc.) and format styles (concise, detailed, bullet points, casual, formal); chain cards feature distinct **Needs Chrome's built-in AI** badge indicators
- **System Speech Synthesis (TTS) & Pipeline**: native voice engine with adjustable speech rate (0.5x~2.0x), custom voice language, and direct consumption of upstream pipeline outputs
- **Workflow Automation Pipeline**: orchestrate multi-chain execution (`Chain A ➔ Chain B`) with automatic success transitions, failure fallback routes, and seamless context data piping (`{output}` / `{{output}}`)
- **Seven ways to trigger** a chain: hotkey, customizable toolbar icon click (quick launcher by default), side panel companion, right-click context menu, address bar (omnibox `hc`), scheduled timer & countdown, and URL & SPA auto-run
- **Dedicated Side Panel companion**: browse any webpage while triggering, inspecting, and monitoring chains with live AI dependency badges side-by-side, plus a curated template showcase with instant test-run and one-click add
- **Site permissions & content controls**: toggle per-site JavaScript, images, and popups on the fly; wait for tab loading and auto-trigger on single-page app (SPA) route changes
- **Modern template gallery**: 58 curated ready-to-run workflow & preset templates (multi-step automations, CSS recipes, and pre-configured URL/tool presets — while single-step atomic actions live directly in **Available actions** without duplication), with zero-configuration instant test-running, including four that ship as a chain *pair* to show off pipeline orchestration and conditional branching
- **Visual editor**: build chains with grouped action pickers, per-step delays (ms), drag-and-drop ordering, and visual timeline previews — it saves as you type and says so in the header, and the destructive steps come back with an undo
- **Appearance** follows your system by default. Choose Light or Dark in Settings to apply the same theme to the options page, side panel and quick launcher.
- **Backup & share**: download a full JSON backup or share a chain with linked workflows. Preview imports before adding copies or replacing settings
- **18 languages**: complete localization across English, 简体中文, 繁體中文, 日本語, 한국어, العربية, and 12 more, with automatic RTL layout for Arabic

## ⚡ Triggers

| Trigger | How |
| --- | --- |
| **Hotkey** | `Ctrl+Shift+H` runs the default chain; `Ctrl+Shift+1/2/3` run chains 1–3; chains 4–9 have bindable slots |
| **Toolbar icon** | Opens the quick launcher by default. Search by name, action or shortcut. With an empty search, press 1–9 to run a numbered item. Pin a chain to show it in both Pinned and the context menu. You can also set the icon to open the side panel, run the default chain or open Settings |
| **Side panel** | Open the Hotkey Chain side panel companion with dual tabs for "My Chains" and "Templates", with instant search and one-click execution |
| **In-page right-click** | Run a chain from the page, a text selection, a link, an image, or media |
| **Address bar** | Type `hc` + space + keyword to find and run any chain or preset template (omnibox) |
| **Schedule & Countdown** | Chrome handles repeating timers in minutes and one-time countdowns in seconds. Set either value to 0 to turn it off. |
| **URL & SPA auto-run** | Run a chain automatically when a page loads or when single-page app routes change (GitHub, YouTube, Next.js) matching your URL patterns |

After updating from an older build, if Ctrl+Shift+H is unassigned, bind it to **Run default action chain** (not **Activate the extension**) in the browser's extension shortcuts.

## 🎬 Actions

Find 142 actions across ten categories in **Available actions**. Search by name or task, check a worked example and the parameter options, then create a chain with that action. When editing a step, click **?** beside its name to open the matching entry without changing your settings.

All 142 actions have descriptions, parameter labels and examples in all 18 interface languages. Change the language in **Settings** to update the reference and action picker together. Variables, URLs and code in examples keep their original syntax.

| Group | Features & Key Configurations |
| --- | --- |
| **Execute command** | Fire a registered extension command: your own `execute_default_chain` or `execute_chain_N`, or a Chrome-supported management operation on another extension; private shortcuts cannot be invoked |
| **Page** | Scroll, reload (optional hard reload bypassing cache), back/forward, dark mode, design mode (in-place editing), toggle site JavaScript/images/popups, page translation (**configurable target language**), print, open a URL, CSS injection, unlock copy, eyedropper, highlight, QR code, bionic reading, auto-scroll, RSVP speed reader, reading ruler, page draw, element zapper, JSON formatter, font inspector, element ruler, password reveal, table sorting |
| **Tabs** | Close duplicates, sort by URL, group by domain, collapse/expand groups, mute, discard active/other tabs to free memory, reopen closed, open top workstation sites, open multiple URLs, move and switch |
| **Windows** | New window, close other windows, minimize, maximize, fullscreen, tile half-screen, resize viewport, merge all windows, incognito, side panel companion, move/duplicate tab to its own window |
| **Media** | Play/pause, **play without pausing** (for use in combinations), playback speed, read selection aloud (**voice language, 0.5x~2.0x speech rate, prefer upstream pipeline output**), custom text TTS speech (**variable interpolation & direct pipeline data streaming**) |
| **Content & AI** | **On-device AI summarization** (configurable language and concise/detailed/bullet styles); **On-device AI deep explanation** (configurable language and style); **On-device AI translation** (multiple languages and natural/formal/literal styles); extract all links or images; search selection (**with prefer upstream pipeline output**); copy HTML/Markdown/URL/title/selection; bookmark; reading list |
| **Zoom** | Zoom in, zoom out, reset |
| **Flow control** | Condition branching (URL matching / selection checking), confirmation prompts (with confirm / cancel branches), wait for page navigation (configurable millisecond timeout), sub-chain execution (with data piping), delay waits |
| **Advanced** | Screenshot (visible or full-page), save as MHTML, system notifications, open browser pages (downloads/history/bookmarks/extensions/settings/shortcuts/site settings), clear cache, cookies, downloads, or site data, keep awake, extension options, reload extension |
| **Extension control** | Enable/disable, uninstall, reload a dev build, open another extension's options or store page. This group is what the `management` permission is for — see [Permissions & privacy](#-permissions--privacy) |

## 🔀 Flow control & variables

A chain is not just a linear list — it is a versatile automation pipeline:

- **Conditions & Branching** — `Continue if URL matches` and `Continue if text is selected` evaluate conditions; failure stops the chain or immediately routes to a fallback chain
- **Interactive Confirmation** — On the active page, Chrome asks whether to continue. Cancel to stop the chain or run a fallback chain.
- **Follow-up chains** run after the current chain finishes. Choose a chain for success and another for errors. Stopping manually skips both.
  - Enable `passOutput` to give the next chain the previous result as `{output}`.
- **Context Data Piping** — Upstream action results (such as scraped links, AI summaries, or highlighted text) automatically flow down the execution pipeline:
  - Reference upstream results dynamically inside text fields using `{output}`, raw unescaped `{{output}}`, or `{prev.output}`
  - Read selection aloud (`speak_selection`) and search selection (`search_selection`) include **Prefer pipeline output**. Custom speech (`speak_text`) uses `{output}` in its text.
- **Dynamic Variable Interpolation** — Freely use contextual variables in fields like *Open URL*, *Copy text*, *Ask to confirm*, and *Show notification*:
  - `{url}`: current tab full URL
  - `{host}`: current site domain (e.g. `github.com`; includes a non-default port when present)
  - `{title}`: current tab page title
  - `{selection}`: current highlighted text selection
  - `{clipboard}`: system clipboard contents
  - `{date}`: current UTC date (e.g. `2026-09-18`)
  - `{time}`: local time (e.g. `14:30:00`)
  - `{output}` / `{{output}}`: piped output from previous steps or chains
- **Navigation Wait** — `Wait for page navigation` waits for tab loading to finish; it continues on timeout and stops if the tab closes. SPA routing is a separate auto-run trigger.
- **Sub-chain Execution** — `Run another chain` invokes modular chains as steps, guarded by recursion depth and circular loop protection
- **Run feedback** — Hover over the toolbar badge for the current action. Stop a running chain from the popup, side panel or settings page. Open Run History to inspect failed steps and rerun a chain.

## 📚 Curated Template Library (58 Presets)

Hotkey Chain includes 58 curated, ready-to-run workflow and preset templates across 6 productivity categories — focused on multi-step compositions, CSS recipes, and pre-configured tool presets (zero-config single-step atomic actions live directly in **Available actions** without duplication). All templates support instant test-running without prior setup, and four ship as a **pair of chains** to demonstrate pipeline orchestration and conditional branching.

### 📑 1. Tabs & Memory
- **Reclaim Memory & Organize Tabs**: deduplicates tabs, hibernates inactive tabs to free RAM, groups by domain, and collapses groups
- **Research Archive & Clean**: bookmarks each unique web page in the window, then asks before closing only the archived tabs
- **Export All Tabs as Markdown**: copies a Markdown list of unique URLs in the current window without closing tabs
- **Keep Only Audible Tab**: mutes every other tab and jumps to the active audio stream
- **Close Other Tabs (confirm first)**: asks for confirmation before closing other tabs
- **Split Screen Side-by-Side**: snaps the current window left, pops the active tab into a new window, and snaps it right (replaces Dualless / Tab Resize)

### 📖 2. Reading & Media
- **Video Picture-in-Picture**: ensures the video is playing and pops it into a floating PiP window; run again to exit
- **Video 1.5× Speed Boost**: starts video playback and steps speed up twice (+0.5×) without inverting page colors
- **Minimalist Reader (CSS Injection)**: hides sidebars and footers with wider article typography; run again to restore
- **Remove Overlay & Scroll Lock**: restores page scrolling and hides common modal backdrops and paywall overlays; run again to undo
- **Images On/Off (Data Saver)**: toggles image loading for the current site and reloads immediately; run again to restore
- **Copy Page Outline**: extracts `h1`–`h3` headings together with the page title and URL
- **Read Article Aloud**: extracts the main article text and reads it aloud via system TTS
- **Translate Selection or Full Page**: translates selected text in Google Translate, or translates the full page via a *second chain* if nothing is selected — no local AI required (replaces Google Translate)
- **Print Friendly & Clean PDF**: hides sidebars, nav bars, headers, and footers, then opens Chrome's Print / Save as PDF dialog (replaces Print Friendly & PDF)
- **Grayscale Anti-Distraction**: turns distracting sites grayscale to lower visual temptation; run again to restore color (replaces Grayscale the Web)
- **Kill Sticky Headers & Bars**: unsticks fixed and sticky headers blocking the viewport; run again to restore (replaces Kill Sticky Headers)
- **Multi-Keyword Highlighter**: prompts for comma-separated keywords and highlights them in distinct colors across the page; leave empty to clear (replaces Multi-Highlight)
- **Warm Night Shift Filter**: overlays a soft warm amber tint without inverting image colors; run again to turn off (replaces Screen Shader / Night Shift)
- **Distraction-Free YouTube (Hide Feed)**: hides YouTube home feed, related sidebar, Shorts, and comments; run again to restore (replaces Unhook)
- **Look Up Word in Dictionary**: opens Cambridge Dictionary in a new tab for definitions, phonetics, and examples of the selected word (replaces Google Dictionary)

### ⚡ 3. Daily Workflows
- **Batch Download Page Files**: extracts file links and downloads matching extensions via Chrome (defaults to `pdf`; switch with built-in PDF / Documents / Images / Archives / Audio & video presets or custom extensions)
- **Copy Clean Markdown Link**: strips tracking parameters (`utm_*`, `fbclid`, `spm`, `vd_source`, etc.) before copying a Markdown link
- **View Wayback Machine Snapshot**: opens archived snapshots of the current URL on Wayback Machine
- **Ask AI About Selection (branch)**: sends selected text to Perplexity in a new tab (no local model needed); if nothing is selected, a *second chain* reminds you — the branch (`elseChainKey`) example
- **Two-Way Note Clipper**: requires selected text, formats a Markdown quote with title, URL, and date to clipboard, and saves to Reading List
- **Meeting Mute Panic (Boss Key)**: instantly mutes all tabs in the window and minimizes it
- **Archive Page & Open Downloads**: saves the page as a single `.mhtml` file and reveals the Downloads folder
- **Prompted Multi-Site Search**: asks for a keyword via dialog and opens parallel Google and GitHub searches
- **Isolated Focus Workspace Sandbox**: hibernates background tabs first, then moves the active tab into its own maximized window
- **Clip Article as Markdown**: converts the main article offline into clean Markdown with headings, links, code blocks, tables, and source link (replaces MarkDownload / Web Clipper)
- **Page QR Code for Phone**: strips tracking parameters and displays a local QR code overlay to scan on your phone with zero external requests (replaces The QR Code Extension)
- **Distraction Site Blocker**: pair with URL auto-run on distracting sites; asks before staying and closes the tab via a *second chain* on cancel (replaces BlockSite / StayFocusd)
- **Pomodoro & Break Voice Alert**: set a 1500s one-time countdown (Pomodoro) or 20m schedule (eye break) for desktop + voice reminders (replaces Marinara / Tomato Clock)
- **Check HN & Reddit Discussions**: searches Hacker News and Reddit in parallel for discussions about the current page title (replaces Reddit Check / HN Discussions)
- **Copy Link to Highlighted Text**: strips tracking parameters and copies a `#:~:text=` link that jumps straight to your selected passage (replaces Link to Text Fragment)
- **Search Selection on Google Scholar**: opens Google Scholar in a new tab to look up papers and citations for selected text (replaces Google Scholar Button)
- **Search Inside Current Site**: prompts for keywords and runs a Google `site:{host}` search scoped strictly to the current domain (replaces Search the Current Site)
- **Reverse Image Search (Google Lens)**: click any picture on the page to grab its full URL and search it in Google Lens (replaces Search by Image)

### 🛠️ 4. Web & Developer Tools
- **Frontend Dev Fast Reset Pipeline**: clears the current site's storage/cookies/cache and hard-reloads without touching other sites
- **Screenshot & Copy Issue Details**: saves a visible-area screenshot and copies the title, URL, timestamp, and selection
- **Extract Page Links & Images**: extracts all image URLs and links into separate variables and merges them into one clipboard list
- **Page Watch & Voice Alert**: reloads, waits for load, extracts a target CSS selector, checks keywords, and speaks an alert if matched
- **Full-Page Scrolling Screenshot**: scrolls through the page, hides sticky bars on extra frames, and saves one stitched full-page PNG (replaces GoFullPage)
- **Scheduled Auto Refresh (URL Guard)**: checks the URL pattern before reloading so repeating timers never refresh the wrong tab (replaces Easy Auto Refresh)
- **Extract Tables as Markdown**: extracts HTML tables on the page and copies them as clean GitHub-flavored Markdown tables (replaces Table Capture)
- **Dev Test Form Filler**: fills email and name test fields with timestamped values on `localhost` (replaces Fake Filler)
- **PageSpeed & Core Web Vitals Check**: opens the current URL in Google PageSpeed Insights to inspect Lighthouse scores (replaces PageSpeed / Lighthouse extension)
- **CSS Layout Outlines (Pesticide)**: draws element outlines to spot alignment bugs and horizontal overflow; run again to turn off (replaces Pesticide)
- **Mobile Responsive Viewport (375×812)**: resizes the current window to 375×812 mobile dimensions with tablet/laptop/desktop presets in the editor (replaces Window Resizer)
- **WHOIS & Domain Lookup**: opens WHOIS registration details, expiry date, and DNS records for the current site domain (replaces WHOIS Lookup)

### 🛡️ 5. Privacy & Shields
- **Current Site Script Shield**: toggles JavaScript for the current site and reloads; run again to restore
- **Incognito Handoff & History Purge**: opens the current page in an incognito window, removes it from history, and closes the original tab
- **Quick Privacy Sweep (Confirm First)**: asks for confirmation, then clears download history and browser cache and closes other tabs (replaces Click&Clean / History Eraser)
- **VirusTotal URL Safety Check**: strips tracking parameters and opens VirusTotal in a new tab to inspect phishing and malware reports (replaces VirusTotal extension)

### 🤖 6. On-Device AI
- **AI Knowledge Card Clipper**: distils key takeaways into a Markdown note card with source and date
- **AI Translate & Read Aloud**: translates the selection into the target language and reads it out with system TTS
- **Long-form Summary & Read-Aloud Pipeline**: summarizes the page, then *auto-advances to a second chain* that speaks the summary — the pipeline (`nextChainKey`) example

## 🧠 On-Device AI Requirements

Hotkey Chain uses Google Chrome's built-in on-device AI (`LanguageModel` / Prompt API, powered by Gemini Nano):

- **Zero Cloud Data Transfer**: all prompts, selections, and page text are computed purely on your local hardware (NPU/GPU/CPU). After the one-time model download, no network request is made
- **No API Key, No Flags**: no subscription, no token, and nothing to enable in `chrome://flags` — the API ships with Chrome
- **Flexible Tuning**: configure target language (Auto-detect, English, Chinese, Japanese, etc.) and summarization/explanation styles (concise, detailed, casual, formal, etc.)
- **Visual AI Badges**: options cards and the side panel companion prominently display a **"Needs Chrome's built-in AI"** badge, and 55 of the 58 templates never touch AI at all
- **Hardware Requirements**: desktop Chrome only — Windows 10/11, macOS 13+, Linux, or Chromebook Plus (not Android/iOS); about 22 GB free on the profile drive; either over 4 GB VRAM, or 16 GB RAM with 4+ cores. Chrome manages the model download; this extension only uses a ready model and does not start the download itself. See [Chrome Prompt API requirements](https://developer.chrome.com/docs/ai/prompt-api#review_the_hardware_requirements) and `chrome://on-device-internals`
- **Honest Failure**: if the API is missing, the model is still downloading, or the hardware is unsupported, the action says which of those it is and stops the chain there — rather than failing silently and letting later steps build a card out of stale output
- **Check It Yourself**: the on-device AI status check under Settings → Tools & data probes every context that could host the model — the extension page, the service worker, and both page worlds — and reports exactly what Chrome said in each, so you can confirm whether AI works on your machine rather than guessing

## 🔐 Permissions & privacy

The install prompt asks for a lot, because an action can only be offered if the permission behind it is granted. Here is what the broad ones are actually for:

| Permission | Needed by |
| --- | --- |
| `<all_urls>` + `scripting` + `activeTab` | Every action that runs *inside* a page: scroll, dark mode, translate, copy selection, read aloud. It has to work on whatever site you're on, so it can't be scoped to a list. |
| `management` | The **Extension control** actions — enable / disable / uninstall another extension, reload a dev build. Uninstall always asks for confirmation. |
| `browsingData` | *Clear browser cache* and *Clear this site's data*. |
| `history` | *Remove page from history*. |
| `clipboardRead` / `clipboardWrite` | The copy actions, and the `{clipboard}` variable. |
| `offscreen` | Writes action output to the clipboard in a private extension document instead of sending it to page scripts. |
| `pageCapture` | *Save page as MHTML*. |
| `tabs` · `tabGroups` · `sessions` · `topSites` | Tab and window actions — sorting, grouping, reopening a closed tab, opening top work sites. |
| `bookmarks` · `readingList` · `downloads` · `search` | Bookmark, reading-list, download-folder, and search-selection actions. |
| `tts` · `notifications` · `alarms` · `power` | Read aloud, notifications, scheduled chains, keep-awake. |
| `webNavigation` · `contentSettings` | Single-Page App (SPA) route change auto-run, wait for page navigation, and per-site JavaScript/images/popups permission toggling. |
| `storage` · `contextMenus` · `sidePanel` | Your chains, right-click menu, and the side panel companion. |

**No analytics, telemetry, or extension-operated backend.** Chains, settings and run history are local. Export/import is a file you choose. Search, Google page translation, opening external services, batch downloads and external extension messages transmit information to the destination you configure. The optional floating dock loads its bundled script when enabled. See the [privacy policy](docs/privacy-policy.md).

If you don't want to grant this much, load an unpacked build and delete the permissions you don't need from `extension/manifest.json` — the actions that depend on them will fail, everything else keeps working.

## 📦 Installation

**[From the Chrome Web Store](https://chromewebstore.google.com/detail/hotkey-chain/kcinhmiihahdgckoonemglanjpggdldb)** — one click, auto-updates. This is all most people need.

To run it from source instead (to modify it, or to trim permissions):

1. Clone or download this repository
2. Open `chrome://extensions` and enable **Developer mode**
3. Click **Load unpacked** and select the **`extension`** folder (the one with `manifest.json` directly inside)
4. The 🔗 icon appears in the toolbar

Open **Keyboard shortcuts** in the toolbar or click a shortcut on a chain card. Select the target chain and confirm the change. For numbered commands, choose **None** to detach the chain or **Auto** to restore the original number and list order rules. Changing the default command’s target also changes the default chain.

Click a shortcut to edit or clear it in Chrome. When you return, the shortcut settings show which command lost its binding and which command in this extension received it, if any.

Working on the extension — tests, packaging, releasing, brand assets — is in [CONTRIBUTING.md](CONTRIBUTING.md). See the [action API reference (Chinese)](docs/API.md) and [atomic-action development guide (Chinese)](docs/ACTIONS.md) for action IDs, parameters and composition rules.

## 🚀 Quick Start

1. Open a scrollable web page. Click the extension icon and choose **Quick start**. You can reopen the guide in **Settings**.
2. Choose **Use example** to create a chain that scrolls to the top and zooms in. It only runs when you ask it to.
3. Rename the chain, drag steps to reorder them or add an action. Changes save automatically. Click **Test Run** to see the result on your web page.
4. Return to the list to assign a shortcut or pin the chain to the quick launcher and context menu.

## 🛠️ Configuration

- The options page is a visual editor: grouped action pickers, per-step delays (ms), and drag-and-drop ordering. Each chain card previews its first three steps as a timeline, with the delay shown on the connector between them
- Open **Settings** from the toolbar, side panel or quick launcher to change the toolbar icon behavior, default chain, language or appearance. Changes save automatically. **Tools & data** includes the AI status check, import, export and restore controls.
- Each chain can carry its own triggers — a schedule interval and URL auto-run patterns, plus a one-time countdown.
- Pin chains to the optional floating web dock, customize its position, size and visibility, or create a bookmark-bar launcher.
- **Execute command** supports this extension’s chain commands and Chrome management operations on other extensions; **Call extension** sends a structured message (template or custom JSON) to a compatible extension
- Chains and their order are stored in `chrome.storage.local`

### Backup and sharing

- Open **Backup & sharing** to download or copy JSON. Full backups include chain order, the default chain and shortcut assignments. Browser key combinations and run history stay on the original device.
- Use the share button on a card or **Export this chain** in the editor. Linked chains referenced by actions, success and fallback branches are included by default. Uncheck the option to send only the current chain. Review URLs and private parameters in the JSON before sharing. Numbered browser commands depend on the recipient's local assignments.
- Choose a file, drop it into **Import**, or paste JSON. Copies are appended with links remapped to the new chains. Schedules, countdowns and URL rules are imported only when selected. For a full migration, download the current settings before choosing **Replace all settings**.

## 🌍 Internationalization

- **18 languages**: English, 简体中文, 繁體中文, 日本語, 한국어, Español, Français, Deutsch, Português (Brasil), Русский, Italiano, العربية, हिन्दी, Bahasa Indonesia, Türkçe, Tiếng Việt, ไทย, Polski — default follows the browser
- The options page has a language selector that overrides the entire extension — background, menus, notifications, and commands; right-to-left layout is applied automatically for Arabic
- Locale files live in `extension/_locales/<code>/messages.json` (e.g. `en`, `zh_CN`, `ja`, `ar`); `npm test` checks that locale keys stay in sync
- Chrome's i18n has no plural rules, so counts that vary use a pair of keys (`actions_count_one` / `actions_count`); languages without a plural distinction simply repeat the same string

## About the 365 Open Source Plan

Project **#014** of the [365 Open Source Plan](https://github.com/rockbenben/365opensource) — one person + AI, 300+ open-source projects in a year.

[Submit your idea →](https://365.aishort.top/) · [Discord](https://discord.gg/PZTQfJ4GjX) · [Telegram](https://t.me/aishort_top)
