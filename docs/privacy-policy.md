# Privacy Policy — Hotkey Chain

**Last updated: 2026-12-31**

Hotkey Chain is a local-first browser automation extension for Chrome and Edge. It has no developer-operated backend, account, analytics, telemetry or crash reporting. The developer does not collect or sell user data.

## Local storage

Chains, settings, the chosen language, floating dock preferences, keep-awake state, scheduled countdown information and recent run history are stored in `chrome.storage.local`. Run history includes action names, status, timing, tab identifiers and error details; up to 20 recent runs are retained. The extension provides a clear-history control.

You can export a configuration as a JSON file, or share a chain and its linked chains. Review URLs and private parameters before sharing. Chrome keyboard bindings and run history are not part of the chain backup. Removing the extension removes its local extension storage; downloads, bookmarks and other changes made through browser actions remain under your control.

## Actions that access or send data

The extension does not automatically send your configuration or browsing activity to the developer. Local page actions read content only as needed for configured actions. You can run actions manually or set up schedules, countdowns and URL auto-run rules.

Some actions deliberately interact with external destinations: opening URLs with template variables (including selections or clipboard content), search using your default search engine, Google page/selection translation, file downloads, and website-based templates such as dictionary or image searches. These send the required information directly to the destination you configure; those services have their own data handling policies. The external-message action sends the message you configured to a compatible installed extension. Browser-native actions such as bookmarks and the reading list are subject to Chrome's own account and sync settings.

## On-device AI

Summarize, explain and translate actions use the built-in Chrome Prompt API (Gemini Nano) where available, rather than a cloud AI endpoint. Chrome controls any model downloads. Hotkey Chain only creates a session when the model is ready; it does not initiate model downloads. If the background API is absent, the extension can try the page’s isolated world and then its main world. The main world shares the page’s JavaScript environment; avoid using sensitive text on untrusted sites. For browser model requirements, see the [Chrome Prompt API documentation](https://developer.chrome.com/docs/ai/prompt-api).

## Page access and permissions

The bundled page-action script is injected on demand. If you enable the floating dock and pin at least one chain, a separate bundled dock script is registered on HTTP(S) pages; the dock can be hidden per site or tab.

Permissions support the features you configure, including tab and window management, bookmarks, extraction, clipboard, schedules, site settings and downloads. The extension does not load or execute remote code. Its direct fetch calls read bundled locale files and decode local screenshot data URLs; it has no analytics or reporting endpoint.

See the [permission-by-permission explanations](../store-permissions.md) and [store listing](../CHROMEWEBSTORE.md).

## Children's privacy

The developer does not collect personal information from anyone, including children under 13.

## Contact

Open an issue at <https://github.com/rockbenben/hotkey-chain/issues>.
