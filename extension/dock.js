// Webpage Floating Quick Dock for Hotkey Chain
// Dynamically registered via chrome.scripting.registerContentScripts only when
// enabled with at least one pinned-to-dock chain. Runs in Isolated World and
// mounts inside Shadow DOM to guarantee zero CSS conflict with host pages.

(() => {
  if (window.__hotkeyChainDockLoaded) return;
  window.__hotkeyChainDockLoaded = true;

  const HOST_ID = "hotkey-chain-floating-dock-root";
  const DARK_QUERY = window.matchMedia("(prefers-color-scheme: dark)");

  const CATEGORY_SVGS = {
    page_ops: '<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"><path d="M4 2.5h5.5L13 6v7.5a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1v-10a1 1 0 0 1 1-1z"/><path d="M9.5 2.5V6H13"/><path d="M5.5 9h5M5.5 11.5h3.5"/></svg>',
    tab_mgmt: '<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"><path d="M8 2 2 5.2 8 8.4l6-3.2L8 2z"/><path d="m2 8.2 6 3.2 6-3.2"/><path d="m2 11.2 6 3.2 6-3.2"/></svg>',
    window_mgmt: '<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"><rect x="2" y="3" width="12" height="10" rx="1.8"/><path d="M2 6.2h12"/></svg>',
    content: '<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"><rect x="4" y="3" width="8" height="11" rx="1.5"/><path d="M6 3V2h4v1"/><path d="M6.2 7.5h3.6M6.2 10h2.4"/></svg>',
    ai: '<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"><path d="m8 2 1.4 3.6L13 7l-3.6 1.4L8 12l-1.4-3.6L3 7l3.6-1.4L8 2z"/><path d="M12.5 10.5 13 12l1.5.5L13 13l-.5 1.5L12 13l-1.5-.5L12 12l.5-1.5z"/></svg>',
    media: '<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"><circle cx="8" cy="8" r="6"/><path d="M6.7 5.5 10.8 8l-4.1 2.5V5.5z" fill="currentColor" stroke="none"/></svg>',
    zoom: '<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"><circle cx="7" cy="7" r="4.5"/><path d="m10.5 10.5 3 3M7 5v4M5 7h4"/></svg>',
    flow: '<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"><circle cx="8" cy="3.2" r="1.7"/><circle cx="3.8" cy="12.5" r="1.7"/><circle cx="12.2" cy="12.5" r="1.7"/><path d="M8 5v3M8 8H3.8v2.8M8 8h4.4v2.8"/></svg>',
    execute_command: '<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"><rect x="1.8" y="4" width="12.4" height="8" rx="1.6"/><path d="M4.2 7h.8M7 7h.8M9.8 7h.8M5 9.6h6"/></svg>',
    extension: '<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"><path d="M6.5 3a1.5 1.5 0 1 1 3 0H12a1 1 0 0 1 1 1v2.5a1.5 1.5 0 1 1 0 3V12a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1V9.5a1.5 1.5 0 1 0 0-3V4a1 1 0 0 1 1-1h2.5z"/></svg>',
    advanced: '<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"><path d="M9.2 1.8 3.6 8.8h4L6.8 14.2l5.6-7h-4l.8-5.4z"/></svg>',
  };

  const UI_SVGS = {
    link: '<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><path d="M6.5 9.5a3.2 3.2 0 0 0 4.5 0l2-2a3.2 3.2 0 0 0-4.5-4.5l-1 1"/><path d="M9.5 6.5a3.2 3.2 0 0 0-4.5 0l-2 2a3.2 3.2 0 0 0 4.5 4.5l1-1"/></svg>',
    grip: '<svg viewBox="0 0 16 16" fill="currentColor"><circle cx="5" cy="5.5" r="1.25"/><circle cx="8" cy="5.5" r="1.25"/><circle cx="11" cy="5.5" r="1.25"/><circle cx="5" cy="10.5" r="1.25"/><circle cx="8" cy="10.5" r="1.25"/><circle cx="11" cy="10.5" r="1.25"/></svg>',
    pin: '<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"><path d="m9.8 2.5 3.7 3.7-1.2 1.2-1-.3-2.5 2.5.4 1.6-1.1 1.1-2.2-2.2-3.4 3.4M7.7 7.7 5.5 5.5l1.1-1.1 1.6.4 2.5-2.5-.3-1 1.2-1.2"/></svg>',
    more: '<svg viewBox="0 0 16 16" fill="currentColor"><circle cx="8" cy="3.5" r="1.35"/><circle cx="8" cy="8" r="1.35"/><circle cx="8" cy="12.5" r="1.35"/></svg>',
    tag: '<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"><rect x="2" y="4" width="12" height="8" rx="2"/><path d="M5 8h6"/></svg>',
    eyeOff: '<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"><path d="M2 2l12 12"/><path d="M6.4 6.5a2.3 2.3 0 0 0 3.1 3.1"/><path d="M3.5 5.2C2.4 6.2 1.7 7.4 1.5 8c.9 2.3 3.4 4.2 6.5 4.2 1.1 0 2.1-.2 3-.6"/><path d="M6.1 3.9c.6-.1 1.2-.2 1.9-.2 3.1 0 5.6 1.9 6.5 4.3-.3.8-.9 1.6-1.6 2.3"/></svg>',
    manage: '<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"><rect x="2.2" y="2.2" width="4.6" height="4.6" rx="1"/><rect x="9.2" y="2.2" width="4.6" height="4.6" rx="1"/><rect x="2.2" y="9.2" width="4.6" height="4.6" rx="1"/><rect x="9.2" y="9.2" width="4.6" height="4.6" rx="1"/></svg>',
    close: '<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round"><path d="M4 4l8 8M12 4l-8 8"/></svg>',
  };

  let hostEl = null;
  let shadow = null;
  let state = null;
  let dismissedForTab = false;
  let hoverExpanded = false;
  let collapseTimer = null;
  let menuOpen = false;
  let toastTimer = null;
  const runningKeys = new Set();
  let refreshId = 0;

  function isDarkTheme(appearance) {
    if (appearance === "dark") return true;
    if (appearance === "light") return false;
    return DARK_QUERY.matches;
  }

  function escapeText(value) {
    return String(value || "")
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;");
  }

  function dockCss() {
    return `
      :host {
        all: initial !important;
        position: fixed !important;
        z-index: 2147483645 !important;
        pointer-events: none !important;
        font-family: ui-sans-serif, system-ui, -apple-system, "Segoe UI", Roboto, sans-serif !important;
        -webkit-font-smoothing: antialiased !important;
      }
      :host([data-fullscreen="true"]) {
        display: none !important;
      }
      * {
        box-sizing: border-box;
      }
      .hc-anchor {
        position: fixed;
        pointer-events: none;
        display: flex;
        align-items: center;
        justify-content: center;
        --hc-surface: rgba(255, 255, 255, 0.96);
        --hc-surface-alt: #F3F5FA;
        --hc-surface-hover: #EEF2FF;
        --hc-border: rgba(196, 204, 222, 0.95);
        --hc-ink: #17213A;
        --hc-ink-2: #45516B;
        --hc-brand: #4338CA;
        --hc-brand-soft: #EEF2FF;
        --hc-brand-ink: #3730A3;
        --hc-shadow: 0 14px 36px -8px rgba(15, 23, 42, 0.28), 0 3px 10px -2px rgba(15, 23, 42, 0.12);
        --hc-tooltip-bg: #17213A;
        --hc-tooltip-ink: #FFFFFF;
        --hc-ok: #059669;
        --hc-err: #DC2626;
        /* Size scale: default md (44px) */
        --hc-btn: 44px;
        --hc-glyph: 20px;
        --hc-svg: 20px;
        --hc-badge: 30px;
        --hc-label-fs: 13px;
        --hc-pad: 8px;
        --hc-gap: 6px;
        --hc-util-h: 30px;
        --hc-radius: 12px;
      }
      .hc-anchor[data-size="sm"] {
        --hc-btn: 38px;
        --hc-glyph: 17px;
        --hc-svg: 17px;
        --hc-badge: 26px;
        --hc-label-fs: 12px;
        --hc-pad: 6px;
        --hc-gap: 5px;
        --hc-util-h: 28px;
        --hc-radius: 10px;
      }
      .hc-anchor[data-size="lg"] {
        --hc-btn: 50px;
        --hc-glyph: 24px;
        --hc-svg: 23px;
        --hc-badge: 34px;
        --hc-label-fs: 13.5px;
        --hc-pad: 9px;
        --hc-gap: 7px;
        --hc-util-h: 34px;
        --hc-radius: 13px;
      }
      .hc-anchor[data-theme="dark"] {
        --hc-surface: rgba(24, 28, 38, 0.96);
        --hc-surface-alt: #212634;
        --hc-surface-hover: #292E56;
        --hc-border: rgba(74, 83, 106, 0.92);
        --hc-ink: #F4F4F6;
        --hc-ink-2: #CBD2E1;
        --hc-brand: #6366F1;
        --hc-brand-soft: #292E56;
        --hc-brand-ink: #C7D2FE;
        --hc-shadow: 0 16px 40px -8px rgba(0, 0, 0, 0.62), 0 4px 12px rgba(0, 0, 0, 0.36);
        --hc-tooltip-bg: #0F1117;
        --hc-tooltip-ink: #F4F4F6;
        --hc-ok: #10B981;
        --hc-err: #F87171;
      }
      .hc-anchor[data-edge="right"] {
        right: 0;
        top: var(--hc-offset, 50%);
        transform: translateY(-50%);
        flex-direction: row-reverse;
      }
      .hc-anchor[data-edge="left"] {
        left: 0;
        top: var(--hc-offset, 50%);
        transform: translateY(-50%);
        flex-direction: row;
      }
      .hc-anchor[data-edge="bottom"] {
        bottom: 0;
        left: var(--hc-offset, 50%);
        transform: translateX(-50%);
        flex-direction: column-reverse;
      }
      /* Detached floating capsule gap when expanded so it never fights the scrollbar */
      .hc-anchor[data-expanded="true"][data-edge="right"] { right: 10px; }
      .hc-anchor[data-expanded="true"][data-edge="left"] { left: 10px; }
      .hc-anchor[data-expanded="true"][data-edge="bottom"] { bottom: 10px; }

      /* Invisible 10px hover bridge toward the edge while expanded so cursor doesn't trigger collapse */
      .hc-bar::after {
        content: "";
        position: absolute;
        pointer-events: auto;
      }
      .hc-anchor[data-edge="right"] .hc-bar::after { top: 0; bottom: 0; left: 100%; width: 12px; }
      .hc-anchor[data-edge="left"] .hc-bar::after { top: 0; bottom: 0; right: 100%; width: 12px; }
      .hc-anchor[data-edge="bottom"] .hc-bar::after { left: 0; right: 0; top: 100%; height: 12px; }

      /* Enlarged, clearly visible collapsed edge tab */
      .hc-handle {
        position: relative;
        pointer-events: auto;
        border: 1px solid var(--hc-border);
        background: var(--hc-surface);
        color: var(--hc-brand-ink);
        box-shadow: var(--hc-shadow);
        backdrop-filter: blur(12px);
        cursor: pointer;
        display: flex;
        align-items: center;
        justify-content: center;
        gap: 4px;
        padding: 0;
        transition: background-color 0.14s ease, transform 0.16s ease, opacity 0.14s ease, border-color 0.14s ease;
        opacity: 0.92;
      }
      .hc-handle::before {
        content: "";
        position: absolute;
        background: var(--hc-brand);
        border-radius: 99px;
      }
      .hc-handle:hover, .hc-handle:focus-visible {
        opacity: 1;
        background: var(--hc-brand-soft);
        border-color: var(--hc-brand);
        outline: none;
      }
      .hc-handle:focus-visible {
        box-shadow: 0 0 0 2px var(--hc-brand), var(--hc-shadow);
      }
      .hc-anchor[data-edge="right"] .hc-handle {
        width: 30px;
        height: 68px;
        border-right: 0;
        border-radius: 14px 0 0 14px;
        flex-direction: column;
        padding-left: 3px;
      }
      .hc-anchor[data-edge="right"] .hc-handle::before {
        left: 3px;
        top: 14px;
        bottom: 14px;
        width: 3px;
      }
      .hc-anchor[data-edge="right"] .hc-handle:hover { transform: translateX(-3px); }
      .hc-anchor[data-edge="left"] .hc-handle {
        width: 30px;
        height: 68px;
        border-left: 0;
        border-radius: 0 14px 14px 0;
        flex-direction: column;
        padding-right: 3px;
      }
      .hc-anchor[data-edge="left"] .hc-handle::before {
        right: 3px;
        top: 14px;
        bottom: 14px;
        width: 3px;
      }
      .hc-anchor[data-edge="left"] .hc-handle:hover { transform: translateX(3px); }
      .hc-anchor[data-edge="bottom"] .hc-handle {
        width: 76px;
        height: 30px;
        border-bottom: 0;
        border-radius: 14px 14px 0 0;
        flex-direction: row;
        padding-top: 3px;
      }
      .hc-anchor[data-edge="bottom"] .hc-handle::before {
        top: 3px;
        left: 16px;
        right: 16px;
        height: 3px;
      }
      .hc-anchor[data-edge="bottom"] .hc-handle:hover { transform: translateY(-3px); }
      .hc-handle svg {
        width: 16px;
        height: 16px;
        display: block;
      }
      .hc-handle-count {
        font-size: 11px;
        font-weight: 700;
        line-height: 1;
        color: var(--hc-ink-2);
      }

      /* Expanded floating capsule */
      .hc-bar {
        pointer-events: auto;
        position: relative;
        display: flex;
        align-items: center;
        gap: var(--hc-gap);
        padding: var(--hc-pad);
        background: var(--hc-surface);
        border: 1px solid var(--hc-border);
        border-radius: 16px;
        box-shadow: var(--hc-shadow);
        backdrop-filter: blur(14px);
      }
      .hc-anchor[data-edge="right"] .hc-bar,
      .hc-anchor[data-edge="left"] .hc-bar {
        flex-direction: column;
        max-height: 84vh;
      }
      .hc-anchor[data-edge="bottom"] .hc-bar {
        flex-direction: row;
        max-width: 88vw;
      }

      .hc-items {
        display: flex;
        gap: var(--hc-gap);
      }
      .hc-anchor[data-edge="right"] .hc-items,
      .hc-anchor[data-edge="left"] .hc-items {
        flex-direction: column;
        max-height: calc(84vh - 110px);
        overflow-y: auto;
        scrollbar-width: none;
      }
      .hc-anchor[data-edge="bottom"] .hc-items {
        flex-direction: row;
        max-width: calc(88vw - 120px);
        overflow-x: auto;
        scrollbar-width: none;
      }
      .hc-items::-webkit-scrollbar { display: none; }

      .hc-drag {
        border: 0;
        background: transparent;
        color: var(--hc-ink-2);
        opacity: 0.6;
        cursor: grab;
        display: grid;
        place-items: center;
        width: 100%;
        min-width: 36px;
        height: 20px;
        border-radius: 7px;
        padding: 0;
        touch-action: none;
        flex-shrink: 0;
        transition: opacity 0.14s ease, background-color 0.14s ease;
      }
      .hc-anchor[data-edge="bottom"] .hc-drag {
        width: 20px;
        min-width: 20px;
        height: var(--hc-btn);
      }
      .hc-drag:hover { opacity: 1; background: var(--hc-surface-hover); }
      .hc-drag:active { cursor: grabbing; }
      .hc-drag svg { width: 15px; height: 15px; }

      .hc-sep {
        background: var(--hc-border);
        flex-shrink: 0;
        opacity: 0.75;
      }
      .hc-anchor[data-edge="right"] .hc-sep,
      .hc-anchor[data-edge="left"] .hc-sep {
        width: 75%;
        height: 1px;
        margin: 1px 0;
      }
      .hc-anchor[data-edge="bottom"] .hc-sep {
        width: 1px;
        height: 26px;
        margin: 0 2px;
      }

      /* Chain action buttons (icon-only mode) */
      .hc-btn {
        position: relative;
        width: var(--hc-btn);
        height: var(--hc-btn);
        border-radius: var(--hc-radius);
        border: 1px solid transparent;
        background: var(--hc-brand-soft);
        color: var(--hc-brand-ink);
        display: inline-flex;
        align-items: center;
        justify-content: center;
        padding: 0;
        cursor: pointer;
        flex-shrink: 0;
        font-size: var(--hc-glyph);
        line-height: 1;
        transition: transform 0.12s ease, background-color 0.14s ease, border-color 0.14s ease, box-shadow 0.14s ease;
      }
      .hc-btn[data-cat="tab_mgmt"], .hc-btn[data-cat="window_mgmt"],
      .hc-btn-glyph[data-cat="tab_mgmt"], .hc-btn-glyph[data-cat="window_mgmt"] { color: #08785a; background: #ddf6ee; }
      .hc-btn[data-cat="content"],
      .hc-btn-glyph[data-cat="content"] { color: #965313; background: #fff1d6; }
      .hc-btn[data-cat="page_ops"],
      .hc-btn-glyph[data-cat="page_ops"] { color: #245ebc; background: #e5efff; }
      .hc-btn[data-cat="ai"], .hc-btn[data-cat="media"],
      .hc-btn-glyph[data-cat="ai"], .hc-btn-glyph[data-cat="media"] { color: #7b3abb; background: #f0e7ff; }

      .hc-anchor[data-theme="dark"] .hc-btn:not(.has-label),
      .hc-anchor[data-theme="dark"] .hc-btn-glyph {
        background: #272D3F;
        color: #E2E8F0;
      }
      .hc-btn:hover, .hc-btn:focus-visible {
        border-color: var(--hc-brand);
        transform: translateY(-1px);
        box-shadow: 0 4px 12px -4px rgba(67, 56, 202, 0.35);
        outline: none;
      }
      .hc-btn:active { transform: scale(0.96); }
      .hc-btn svg {
        width: var(--hc-svg);
        height: var(--hc-svg);
        display: block;
      }

      /* Labeled button mode: [tinted icon badge] Chain Name */
      .hc-btn.has-label {
        width: 168px;
        height: var(--hc-btn);
        padding: 0 10px 0 6px;
        gap: 8px;
        justify-content: flex-start;
        background: var(--hc-surface-alt);
        color: var(--hc-ink);
        border-color: var(--hc-border);
      }
      .hc-anchor[data-edge="bottom"] .hc-btn.has-label {
        width: auto;
        max-width: 168px;
      }
      .hc-btn.has-label:hover, .hc-btn.has-label:focus-visible {
        background: var(--hc-surface-hover);
        border-color: var(--hc-brand);
      }
      .hc-btn-glyph {
        width: var(--hc-badge);
        height: var(--hc-badge);
        border-radius: 8px;
        background: var(--hc-brand-soft);
        color: var(--hc-brand-ink);
        display: grid;
        place-items: center;
        flex-shrink: 0;
        font-size: calc(var(--hc-glyph) - 2px);
        line-height: 1;
      }
      .hc-btn-glyph svg {
        width: calc(var(--hc-svg) - 3px);
        height: calc(var(--hc-svg) - 3px);
      }
      .hc-btn-text {
        font-size: var(--hc-label-fs);
        font-weight: 600;
        line-height: 1.25;
        color: var(--hc-ink);
        white-space: nowrap;
        overflow: hidden;
        text-overflow: ellipsis;
        min-width: 0;
      }

      .hc-btn.is-running {
        opacity: 0.72;
        border-color: var(--hc-brand);
        animation: hcPulse 0.9s ease-in-out infinite;
      }
      .hc-btn.is-ok {
        border-color: var(--hc-ok) !important;
        box-shadow: 0 0 0 2px color-mix(in srgb, var(--hc-ok) 30%, transparent);
      }
      .hc-btn.is-err {
        border-color: var(--hc-err) !important;
        box-shadow: 0 0 0 2px color-mix(in srgb, var(--hc-err) 30%, transparent);
      }
      @keyframes hcPulse {
        0%, 100% { transform: scale(1); }
        50% { transform: scale(0.95); }
      }

      .hc-util-row {
        display: flex;
        gap: 4px;
        width: 100%;
        justify-content: center;
      }
      .hc-anchor[data-edge="right"][data-labels="false"] .hc-util-row,
      .hc-anchor[data-edge="left"][data-labels="false"] .hc-util-row {
        flex-direction: column;
        align-items: center;
      }
      .hc-anchor[data-edge="bottom"] .hc-util-row {
        width: auto;
        flex-direction: row;
        align-items: center;
      }
      .hc-util {
        width: var(--hc-btn);
        height: var(--hc-util-h);
        border: 0;
        border-radius: 9px;
        background: transparent;
        color: var(--hc-ink-2);
        display: grid;
        place-items: center;
        padding: 0;
        cursor: pointer;
        transition: background-color 0.14s ease, color 0.14s ease;
      }
      .hc-anchor[data-labels="true"]:not([data-edge="bottom"]) .hc-util {
        flex: 1;
        width: auto;
      }
      .hc-anchor[data-edge="bottom"] .hc-util {
        width: 34px;
        height: var(--hc-btn);
      }
      .hc-util:hover, .hc-util:focus-visible {
        background: var(--hc-surface-hover);
        color: var(--hc-ink);
        outline: none;
      }
      .hc-util[aria-pressed="true"] {
        color: var(--hc-brand-ink);
        background: var(--hc-brand-soft);
      }
      .hc-util svg { width: 15px; height: 15px; display: block; }

      /* Floating tooltip label shown on hover/focus */
      .hc-tooltip {
        position: fixed;
        pointer-events: none;
        background: var(--hc-tooltip-bg);
        color: var(--hc-tooltip-ink);
        font-size: 12.5px;
        font-weight: 600;
        line-height: 1.35;
        padding: 6px 10px;
        border-radius: 8px;
        white-space: nowrap;
        max-width: 240px;
        overflow: hidden;
        text-overflow: ellipsis;
        box-shadow: 0 8px 22px rgba(0, 0, 0, 0.28);
        opacity: 0;
        transition: opacity 0.12s ease;
        z-index: 2;
      }
      .hc-tooltip.visible { opacity: 1; }

      /* Inline utility popover menu */
      .hc-menu {
        pointer-events: auto;
        position: absolute;
        min-width: 196px;
        padding: 6px;
        border-radius: 13px;
        background: var(--hc-surface);
        border: 1px solid var(--hc-border);
        box-shadow: var(--hc-shadow);
        backdrop-filter: blur(14px);
        display: flex;
        flex-direction: column;
        gap: 3px;
        z-index: 3;
      }
      .hc-anchor[data-edge="right"] .hc-menu { right: calc(100% + 10px); bottom: 0; }
      .hc-anchor[data-edge="left"] .hc-menu { left: calc(100% + 10px); bottom: 0; }
      .hc-anchor[data-edge="bottom"] .hc-menu { bottom: calc(100% + 10px); right: 0; }
      .hc-menu[hidden] { display: none; }
      .hc-menu-sizes {
        display: grid;
        grid-template-columns: repeat(3, minmax(0, 1fr));
        gap: 4px;
        padding: 2px 2px 6px;
        margin-bottom: 2px;
        border-bottom: 1px solid var(--hc-border);
      }
      .hc-size-pill {
        border: 1px solid var(--hc-border);
        background: var(--hc-surface-alt);
        color: var(--hc-ink-2);
        font: 600 11.5px/1.2 inherit;
        padding: 6px 4px;
        border-radius: 7px;
        cursor: pointer;
        text-align: center;
        transition: background-color 0.12s ease, border-color 0.12s ease, color 0.12s ease;
      }
      .hc-size-pill:hover { border-color: var(--hc-brand); color: var(--hc-ink); }
      .hc-size-pill[aria-pressed="true"] {
        background: var(--hc-brand-soft);
        border-color: var(--hc-brand);
        color: var(--hc-brand-ink);
      }
      .hc-menu-item {
        border: 0;
        background: transparent;
        color: var(--hc-ink);
        font: 500 12.5px/1.3 inherit;
        padding: 8px 10px;
        border-radius: 8px;
        display: flex;
        align-items: center;
        gap: 9px;
        cursor: pointer;
        text-align: left;
        white-space: nowrap;
      }
      .hc-menu-item:hover, .hc-menu-item:focus-visible {
        background: var(--hc-surface-hover);
        color: var(--hc-brand-ink);
        outline: none;
      }
      .hc-menu-item svg { width: 15px; height: 15px; flex-shrink: 0; }

      /* Status toast */
      .hc-toast {
        pointer-events: none;
        position: absolute;
        padding: 6px 12px;
        border-radius: 9px;
        font-size: 12.5px;
        font-weight: 600;
        color: #FFFFFF;
        background: var(--hc-ok);
        white-space: nowrap;
        max-width: 260px;
        overflow: hidden;
        text-overflow: ellipsis;
        box-shadow: var(--hc-shadow);
      }
      .hc-toast.is-err { background: var(--hc-err); }
      .hc-toast[hidden] { display: none; }
      .hc-anchor[data-edge="right"] .hc-toast { right: calc(100% + 10px); top: 0; }
      .hc-anchor[data-edge="left"] .hc-toast { left: calc(100% + 10px); top: 0; }
      .hc-anchor[data-edge="bottom"] .hc-toast { bottom: calc(100% + 10px); left: 50%; transform: translateX(-50%); }

      @media (prefers-reduced-motion: reduce) {
        * { transition: none !important; animation: none !important; }
      }
    `;
  }

  function removeDock() {
    clearTimeout(collapseTimer);
    clearTimeout(toastTimer);
    if (hostEl) {
      hostEl.remove();
      hostEl = null;
      shadow = null;
    }
  }

  function ensureHost() {
    if (hostEl && hostEl.isConnected) return;
    hostEl = document.getElementById(HOST_ID) || document.createElement("div");
    hostEl.id = HOST_ID;
    hostEl.setAttribute("data-hotkey-chain-dock", "true");
    if (document.fullscreenElement) hostEl.dataset.fullscreen = "true";
    if (!hostEl.shadowRoot) {
      shadow = hostEl.attachShadow({ mode: "open" });
    } else {
      shadow = hostEl.shadowRoot;
    }
    if (!hostEl.isConnected) {
      (document.documentElement || document.body).appendChild(hostEl);
    }
  }

  function showDockToast(text, isError = false) {
    const toast = shadow?.querySelector(".hc-toast");
    if (!toast) return;
    toast.textContent = text;
    toast.classList.toggle("is-err", isError);
    toast.hidden = false;
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => {
      if (toast) toast.hidden = true;
    }, isError ? 3600 : 2000);
  }

  function positionTooltip(btn, text) {
    const tip = shadow?.querySelector(".hc-tooltip");
    if (!tip || !btn) return;
    const textEl = btn.querySelector(".hc-btn-text");
    if (textEl && textEl.scrollWidth <= textEl.clientWidth + 1) return;
    tip.textContent = text;
    const rect = btn.getBoundingClientRect();
    const edge = state?.dock?.edge || "right";
    tip.classList.add("visible");
    const tipRect = tip.getBoundingClientRect();
    let left;
    let top;
    if (edge === "right") {
      left = Math.max(8, rect.left - tipRect.width - 12);
      top = Math.max(8, Math.min(window.innerHeight - tipRect.height - 8, rect.top + (rect.height - tipRect.height) / 2));
    } else if (edge === "left") {
      left = Math.min(window.innerWidth - tipRect.width - 8, rect.right + 12);
      top = Math.max(8, Math.min(window.innerHeight - tipRect.height - 8, rect.top + (rect.height - tipRect.height) / 2));
    } else {
      left = Math.max(8, Math.min(window.innerWidth - tipRect.width - 8, rect.left + (rect.width - tipRect.width) / 2));
      top = Math.max(8, rect.top - tipRect.height - 12);
    }
    tip.style.left = `${left}px`;
    tip.style.top = `${top}px`;
  }

  function hideTooltip() {
    shadow?.querySelector(".hc-tooltip")?.classList.remove("visible");
  }

  function scheduleCollapse() {
    clearTimeout(collapseTimer);
    if (!state || state.dock.mode === "expanded" || menuOpen || runningKeys.size > 0) return;
    collapseTimer = setTimeout(() => {
      hoverExpanded = false;
      render();
    }, 320);
  }

  function cancelCollapse() {
    clearTimeout(collapseTimer);
  }

  function startDrag(event, anchorEl) {
    event.preventDefault();
    const edge = state?.dock?.edge || "right";
    const isBottom = edge === "bottom";
    let currentOffset = state?.dock?.offset ?? 50;

    const onMove = (moveEvent) => {
      const ratio = isBottom
        ? (moveEvent.clientX / Math.max(1, window.innerWidth)) * 100
        : (moveEvent.clientY / Math.max(1, window.innerHeight)) * 100;
      currentOffset = Math.max(10, Math.min(90, Math.round(ratio)));
      anchorEl.style.setProperty("--hc-offset", `${currentOffset}%`);
    };
    const onUp = () => {
      window.removeEventListener("pointermove", onMove, true);
      window.removeEventListener("pointerup", onUp, true);
      window.removeEventListener("pointercancel", onUp, true);
      if (state?.dock) {
        state.dock.offset = currentOffset;
        void chrome.runtime.sendMessage({
          action: "updateDockSettings",
          patch: { offset: currentOffset },
        }).catch(() => {});
      }
    };
    window.addEventListener("pointermove", onMove, true);
    window.addEventListener("pointerup", onUp, true);
    window.addEventListener("pointercancel", onUp, true);
  }

  async function runDockChain(chain, btn) {
    if (runningKeys.has(chain.key)) return;
    runningKeys.add(chain.key);
    btn.classList.remove("is-ok", "is-err");
    btn.classList.add("is-running");
    hideTooltip();
    let response;
    try {
      response = await chrome.runtime.sendMessage({ action: "executeChain", chainKey: chain.key });
    } catch {
      // The extension may have been updated while this page was open.
    } finally {
      runningKeys.delete(chain.key);
    }

    // A settings change or route transition can replace the button during the run.
    if (!btn.isConnected) btn = shadow?.querySelector(`[data-chain-key="${CSS.escape(chain.key)}"]`);
    btn?.classList.remove("is-running");
    const labels = state?.labels || {};
    if (response?.cancelled || (response?.stoppedEarly && !response.hadErrors)) {
      showDockToast(response.cancelled ? labels.cancelled : labels.stopped);
      return;
    }
    const ok = response?.success && !response.hadErrors;
    showDockToast(ok ? `${labels.executed} ${chain.name}` : response?.error || labels.failed, !ok);
    if (btn) {
      btn.classList.add(ok ? "is-ok" : "is-err");
      setTimeout(() => btn.classList.remove("is-ok", "is-err"), 1500);
    }
  }

  function render() {
    if (dismissedForTab || !state || !state.enabled || state.hidden || !state.chains?.length) {
      removeDock();
      return;
    }
    ensureHost();
    const { dock, chains, appearance, labels = {} } = state;
    const theme = isDarkTheme(appearance) ? "dark" : "light";
    const expanded = dock.mode === "expanded" || hoverExpanded || menuOpen || runningKeys.size > 0;
    const size = dock.size === "sm" || dock.size === "lg" ? dock.size : "md";
    const showLabels = dock.showLabels === true;

    shadow.innerHTML = "";
    const style = document.createElement("style");
    style.textContent = dockCss();
    shadow.appendChild(style);

    const anchor = document.createElement("div");
    anchor.className = "hc-anchor";
    anchor.dataset.edge = dock.edge;
    anchor.dataset.theme = theme;
    anchor.dataset.size = size;
    anchor.dataset.labels = String(showLabels);
    anchor.dataset.expanded = String(expanded);
    anchor.style.setProperty("--hc-offset", `${dock.offset}%`);

    const tooltip = document.createElement("div");
    tooltip.className = "hc-tooltip";
    tooltip.setAttribute("role", "tooltip");
    shadow.appendChild(tooltip);

    if (!expanded) {
      const handle = document.createElement("button");
      handle.type = "button";
      handle.className = "hc-handle";
      handle.title = labels.expand || "Expand quick dock";
      handle.setAttribute("aria-label", `${labels.expand || "Expand quick dock"} (${chains.length})`);
      handle.innerHTML = `${UI_SVGS.link}<span class="hc-handle-count">${chains.length}</span>`;
      handle.addEventListener("mouseenter", () => {
        cancelCollapse();
        hoverExpanded = true;
        render();
      });
      handle.addEventListener("click", () => {
        cancelCollapse();
        hoverExpanded = true;
        render();
      });
      anchor.appendChild(handle);
      shadow.appendChild(anchor);
      return;
    }

    const bar = document.createElement("div");
    bar.className = "hc-bar";
    bar.setAttribute("role", "toolbar");
    bar.setAttribute("aria-label", labels.title || "Quick dock");
    bar.addEventListener("mouseenter", cancelCollapse);
    bar.addEventListener("mouseleave", scheduleCollapse);

    // Drag grip
    const dragBtn = document.createElement("button");
    dragBtn.type = "button";
    dragBtn.className = "hc-drag";
    dragBtn.title = labels.drag || "Drag to reposition";
    dragBtn.setAttribute("aria-label", labels.drag || "Drag to reposition");
    dragBtn.innerHTML = UI_SVGS.grip;
    dragBtn.addEventListener("pointerdown", (e) => startDrag(e, anchor));
    bar.appendChild(dragBtn);

    // Chain buttons
    const items = document.createElement("div");
    items.className = "hc-items";
    for (const chain of chains) {
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = showLabels ? "hc-btn has-label" : "hc-btn";
      btn.dataset.chainKey = chain.key;
      const cat = chain.category || "advanced";
      btn.dataset.cat = cat;
      btn.setAttribute("aria-label", chain.name);
      if (runningKeys.has(chain.key)) btn.classList.add("is-running");
      const iconHtml = chain.icon ? escapeText(chain.icon) : (CATEGORY_SVGS[cat] || CATEGORY_SVGS.advanced);
      if (showLabels) {
        btn.innerHTML = `<span class="hc-btn-glyph" data-cat="${escapeText(cat)}" aria-hidden="true">${iconHtml}</span><span class="hc-btn-text">${escapeText(chain.name)}</span>`;
      } else if (chain.icon) {
        btn.textContent = chain.icon;
      } else {
        btn.innerHTML = CATEGORY_SVGS[cat] || CATEGORY_SVGS.advanced;
      }
      btn.addEventListener("mouseenter", () => positionTooltip(btn, chain.name));
      btn.addEventListener("focus", () => positionTooltip(btn, chain.name));
      btn.addEventListener("mouseleave", hideTooltip);
      btn.addEventListener("blur", hideTooltip);
      btn.addEventListener("click", event => {
        if (event.isTrusted) void runDockChain(chain, btn);
      });
      items.appendChild(btn);
    }
    bar.appendChild(items);

    const sep = document.createElement("div");
    sep.className = "hc-sep";
    bar.appendChild(sep);

    // Utility buttons: pin-open toggle & menu
    const utils = document.createElement("div");
    utils.className = "hc-util-row";

    const isPinnedOpen = dock.mode === "expanded";
    const pinBtn = document.createElement("button");
    pinBtn.type = "button";
    pinBtn.className = "hc-util";
    pinBtn.setAttribute("aria-pressed", String(isPinnedOpen));
    const pinLabel = isPinnedOpen ? (labels.autoHide || "Auto-collapse to edge") : (labels.pinOpen || "Keep dock expanded");
    pinBtn.title = pinLabel;
    pinBtn.setAttribute("aria-label", pinLabel);
    pinBtn.innerHTML = UI_SVGS.pin;
    pinBtn.addEventListener("click", () => {
      const nextMode = isPinnedOpen ? "collapsed" : "expanded";
      state.dock.mode = nextMode;
      hoverExpanded = nextMode === "expanded";
      render();
      void chrome.runtime.sendMessage({
        action: "updateDockSettings",
        patch: { mode: nextMode },
      }).catch(() => {});
    });
    utils.appendChild(pinBtn);

    const moreBtn = document.createElement("button");
    moreBtn.type = "button";
    moreBtn.className = "hc-util";
    moreBtn.setAttribute("aria-expanded", String(menuOpen));
    moreBtn.title = labels.more || "Dock options";
    moreBtn.setAttribute("aria-label", labels.more || "Dock options");
    moreBtn.innerHTML = UI_SVGS.more;
    moreBtn.addEventListener("click", (e) => {
      e.stopPropagation();
      menuOpen = !menuOpen;
      render();
    });
    utils.appendChild(moreBtn);
    bar.appendChild(utils);

    // Options popover menu (with quick size switcher & show-labels toggle)
    const menu = document.createElement("div");
    menu.className = "hc-menu";
    menu.setAttribute("role", "menu");
    menu.hidden = !menuOpen;

    const sizesRow = document.createElement("div");
    sizesRow.className = "hc-menu-sizes";
    sizesRow.setAttribute("role", "group");
    sizesRow.setAttribute("aria-label", labels.sizeLabel || "Button size");
    for (const [val, text] of [
      ["sm", labels.sizeSm || "Compact"],
      ["md", labels.sizeMd || "Standard"],
      ["lg", labels.sizeLg || "Large"],
    ]) {
      const pill = document.createElement("button");
      pill.type = "button";
      pill.className = "hc-size-pill";
      pill.textContent = text;
      pill.setAttribute("aria-pressed", String(size === val));
      pill.addEventListener("click", () => {
        state.dock.size = val;
        render();
        void chrome.runtime.sendMessage({
          action: "updateDockSettings",
          patch: { size: val },
        }).catch(() => {});
      });
      sizesRow.appendChild(pill);
    }
    menu.appendChild(sizesRow);

    const addMenuItem = (svg, text, onClick) => {
      const item = document.createElement("button");
      item.type = "button";
      item.className = "hc-menu-item";
      item.setAttribute("role", "menuitem");
      item.innerHTML = `${svg}<span>${escapeText(text)}</span>`;
      item.addEventListener("click", () => {
        menuOpen = false;
        onClick();
      });
      menu.appendChild(item);
    };

    addMenuItem(
      UI_SVGS.tag,
      showLabels ? (labels.toggleLabelsOff || "Icons only") : (labels.toggleLabelsOn || "Show names"),
      () => {
        const nextShow = !showLabels;
        state.dock.showLabels = nextShow;
        render();
        void chrome.runtime.sendMessage({
          action: "updateDockSettings",
          patch: { showLabels: nextShow },
        }).catch(() => {});
      }
    );

    if (state.host) {
      addMenuItem(UI_SVGS.eyeOff, labels.hideSite || "Hide on this site", () => {
        state.hidden = true;
        render();
        void chrome.runtime.sendMessage({
          action: "updateDockSettings",
          patch: { hideHost: state.host },
        }).catch(() => {});
      });
    }
    addMenuItem(UI_SVGS.close, labels.hideTab || "Hide on this tab", () => {
      dismissedForTab = true;
      render();
    });
    addMenuItem(UI_SVGS.manage, labels.settings || "Manage chains", () => {
      render();
      void chrome.runtime.sendMessage({ action: "openOptionsPage" }).catch(() => {});
    });
    bar.appendChild(menu);

    const toast = document.createElement("div");
    toast.className = "hc-toast";
    toast.setAttribute("role", "status");
    toast.hidden = true;
    bar.appendChild(toast);

    anchor.appendChild(bar);
    shadow.appendChild(anchor);
  }

  async function refreshDock() {
    if (dismissedForTab) return;
    const id = ++refreshId;
    try {
      const response = await chrome.runtime.sendMessage({
        action: "getDockState",
        url: window.location.href,
      });
      if (id !== refreshId) return;
      if (!response?.success) {
        removeDock();
        return;
      }
      state = response;
      render();
    } catch {
      if (id === refreshId) removeDock();
    }
  }

  document.addEventListener("fullscreenchange", () => {
    if (!hostEl) return;
    if (document.fullscreenElement) hostEl.dataset.fullscreen = "true";
    else delete hostEl.dataset.fullscreen;
  });

  document.addEventListener("click", (e) => {
    if (!menuOpen) return;
    if (hostEl && e.composedPath().includes(hostEl)) return;
    menuOpen = false;
    render();
  }, true);

  DARK_QUERY.addEventListener("change", () => {
    if (state && state.appearance === "system") render();
  });

  window.addEventListener("popstate", () => void refreshDock());
  window.addEventListener("hashchange", () => void refreshDock());

  chrome.runtime.onMessage.addListener((msg) => {
    if (msg?.action === "dockRefresh") void refreshDock();
  });

  chrome.storage.onChanged.addListener((changes, area) => {
    if (area !== "local") return;
    if (changes.hotkeyChainConfig || changes.appearance || changes.localeOverride) {
      void refreshDock();
    }
  });

  void refreshDock();
})();
