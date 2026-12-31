// Options page JavaScript for Hotkey Chain Extension

// Global variables
let currentConfig = {};
let configLoaded = false;
let editingChainId = null;
const TIMER_FIELDS = [
  { id: "chainScheduleInput", key: "scheduleMinutes" },
  { id: "chainCountdownInput", key: "countdownSeconds" },
];
const WORKFLOW_FIELDS = [
  { id: "chainNextStepSelect", key: "nextChainKey" },
  { id: "chainFallbackStepSelect", key: "fallbackChainKey" },
];
// 链的显示名 —— 逻辑在 shortcuts.js 的 chainDisplayNameWith（右键菜单的
// service worker 也 importScripts 了同一份），这里只补上「序号从哪来」。
// 不向用户显示内部标识，无名时给
// 「未命名动作链 N」，N 是它在链列表里的序号。
function getOrderedKeys() {
  return getOrderedChainKeys(currentConfig);
}

function displayNameOf(chainKey, orderedKeys) {
  // orderedKeys 没传就用配置里的显示顺序，保证序号稳定
  const order = orderedKeys && orderedKeys.length
    ? orderedKeys
    : getOrderedKeys();
  return chainDisplayNameWith(currentConfig.chains[chainKey], chainKey, order.indexOf(chainKey), t);
}

let actionPickerTargetChainKey = null;
let actionPickerReplaceIndex = null;

// Action types mapping (same as background.js)
const ACTION_TYPES = {
  SCROLL_TO_TOP: "scroll_to_top",
  SCROLL_TO_BOTTOM: "scroll_to_bottom",
  RELOAD_PAGE: "reload_page",
  CLOSE_TAB: "close_tab",
  NEW_TAB: "new_tab",
  COPY_URL: "copy_url",
  COPY_TITLE: "copy_title",
  FULLSCREEN: "toggle_fullscreen",
  ZOOM_IN: "zoom_in",
  ZOOM_OUT: "zoom_out",
  ZOOM_RESET: "zoom_reset",
  BACK: "go_back",
  FORWARD: "go_forward",
  BOOKMARK: "bookmark_page",
  CALL_EXTENSION: "call_extension",
  EXECUTE_COMMAND: "execute_command",
  DUPLICATE_TAB: "duplicate_tab",
  PIN_TAB: "pin_tab",
  MUTE_TAB: "mute_tab",
  CLOSE_OTHER_TABS: "close_other_tabs",
  MOVE_TAB_LEFT: "move_tab_left",
  MOVE_TAB_RIGHT: "move_tab_right",
  PREV_TAB: "prev_tab",
  NEXT_TAB: "next_tab",
  NEW_WINDOW: "new_window",
  REOPEN_CLOSED_TAB: "reopen_closed_tab",
  PRINT_PAGE: "print_page",
  OPEN_URL: "open_url",
  COPY_AS_MARKDOWN: "copy_as_markdown",
  COPY_TEXT: "copy_text",
  WAIT: "wait",
  SCROLL_PAGE_UP: "scroll_page_up",
  SCROLL_PAGE_DOWN: "scroll_page_down",
  CLOSE_TABS_RIGHT: "close_tabs_right",
  CLOSE_WINDOW: "close_window",
  TOGGLE_DARK_MODE: "toggle_dark_mode",
  TRANSLATE_PAGE: "translate_page",
  MEDIA_PLAY_PAUSE: "media_play_pause",
  MEDIA_PLAY: "media_play",
  MEDIA_PIP: "media_pip",
  MEDIA_SPEED_UP: "media_speed_up",
  MEDIA_SPEED_DOWN: "media_speed_down",
  MEDIA_SPEED_RESET: "media_speed_reset",
  CLOSE_LEFT_TABS: "close_left_tabs",
  CLOSE_DUPLICATE_TABS: "close_duplicate_tabs",
  SORT_TABS_BY_URL: "sort_tabs_by_url",
  GROUP_TABS_BY_DOMAIN: "group_tabs_by_domain",
  UNGROUP_ALL_TABS: "ungroup_all_tabs",
  MUTE_ALL_TABS: "mute_all_tabs",
  MUTE_OTHER_TABS: "mute_other_tabs",
  UNMUTE_ALL_TABS: "unmute_all_tabs",
  RELOAD_ALL_TABS: "reload_all_tabs",
  MOVE_TAB_FIRST: "move_tab_first",
  MOVE_TAB_LAST: "move_tab_last",
  MOVE_TAB_TO_NEW_WINDOW: "move_tab_to_new_window",
  MINIMIZE_WINDOW: "minimize_window",
  MAXIMIZE_WINDOW: "maximize_window",
  OPEN_INCOGNITO_WINDOW: "open_incognito_window",
  COPY_SELECTED_TEXT: "copy_selected_text",
  SEARCH_SELECTION: "search_selection",
  SPEAK_SELECTION: "speak_selection",
  STOP_SPEAKING: "stop_speaking",
  CAPTURE_SCREENSHOT: "capture_screenshot",
  SHOW_NOTIFICATION: "show_notification",
  OPEN_BROWSER_PAGE: "open_browser_page",
  DISCARD_OTHER_TABS: "discard_other_tabs",
  GOTO_AUDIBLE_TAB: "goto_audible_tab",
  BOOKMARK_ALL_TABS: "bookmark_all_tabs",
  READ_LATER: "read_later",
  CLEAR_BROWSING_CACHE: "clear_browsing_cache",
  CLEAR_SITE_DATA: "clear_site_data",
  DELETE_URL_FROM_HISTORY: "delete_url_from_history",
  TOGGLE_KEEP_AWAKE: "toggle_keep_awake",
  SHOW_DOWNLOADS_FOLDER: "show_downloads_folder",
  SAVE_PAGE_MHTML: "save_page_mhtml",
  IF_URL_MATCHES: "if_url_matches",
  IF_HAS_SELECTION: "if_has_selection",
  CONFIRM: "confirm",
  RUN_CHAIN: "run_chain",
  // Chrome open APIs & tools
  OPEN_SIDE_PANEL: "open_side_panel",
  AI_SUMMARIZE: "ai_summarize",
  AI_EXPLAIN: "ai_explain",
  AI_TRANSLATE: "ai_translate",
  DISCARD_CURRENT_TAB: "discard_current_tab",
  DUPLICATE_TAB_TO_NEW_WINDOW: "duplicate_tab_to_new_window",
  COLLAPSE_ALL_GROUPS: "collapse_all_groups",
  EXPAND_ALL_GROUPS: "expand_all_groups",
  CLOSE_OTHER_WINDOWS: "close_other_windows",
  OPEN_OPTIONS_PAGE: "open_options_page",
  RELOAD_EXTENSION: "reload_extension",
  OPEN_ACTION_POPUP: "open_action_popup",
  CLEAR_COOKIES: "clear_cookies",
  CLEAR_DOWNLOADS_HISTORY: "clear_downloads_history",
  SPEAK_TEXT: "speak_text",
  TOGGLE_DESIGN_MODE: "toggle_design_mode",
  COPY_PAGE_HTML: "copy_page_html",
  EXTRACT_FILE_LINKS: "extract_file_links",
  BATCH_DOWNLOAD: "batch_download",
  EXTRACT_ALL_LINKS: "extract_all_links",
  EXTRACT_ALL_IMAGES: "extract_all_images",
  TOGGLE_SITE_JAVASCRIPT: "toggle_site_javascript",
  TOGGLE_SITE_IMAGES: "toggle_site_images",
  TOGGLE_SITE_POPUPS: "toggle_site_popups",
  OPEN_TOP_SITES: "open_top_sites",
  WAIT_FOR_NAVIGATION: "wait_for_navigation",
  COPY_ALL_TABS: "copy_all_tabs",
  PROMPT_INPUT: "prompt_input",
  IF_OUTPUT_MATCHES: "if_output_matches",
  CLICK_ELEMENT: "click_element",
  FILL_INPUT: "fill_input",
  EXTRACT_SELECTOR: "extract_selector",
  INJECT_CSS: "inject_css",
  UNLOCK_COPY: "unlock_copy",
  TILE_WINDOW: "tile_window",
  PICK_COLOR: "pick_color",
  HIGHLIGHT_TEXT: "highlight_text",
  SHOW_QRCODE: "show_qrcode",
  OPEN_MULTIPLE_URLS: "open_multiple_urls",
  COPY_TEXT_FRAGMENT: "copy_text_fragment",
  COUNT_WORDS: "count_words",
  TOGGLE_BIONIC_READING: "toggle_bionic_reading",
  TOGGLE_AUTO_SCROLL: "toggle_auto_scroll",
  MEDIA_TOGGLE_LOOP: "media_toggle_loop",
  CAPTURE_VIDEO_FRAME: "capture_video_frame",
  FORMAT_JSON_PAGE: "format_json_page",
  RESIZE_WINDOW: "resize_window",
  INSPECT_FONT: "inspect_font",
  MEASURE_ELEMENT: "measure_element",
  EXTRACT_PAGE_SEO: "extract_page_seo",
  TOGGLE_CINEMA_DIM: "toggle_cinema_dim",
  MEDIA_TRANSFORM: "media_transform",
  SPEED_READ_RSVP: "speed_read_rsvp",
  TOGGLE_READING_RULER: "toggle_reading_ruler",
  TOGGLE_PAGE_DRAW: "toggle_page_draw",
  PICK_IMAGE_URL: "pick_image_url",
  ZAP_ELEMENT: "zap_element",
  EXTRACT_EMAILS: "extract_emails",
  DETECT_TECH_STACK: "detect_tech_stack",
  EXTRACT_PAGE_SVGS: "extract_page_svgs",
  TOGGLE_PASSWORD_VISIBILITY: "toggle_password_visibility",
  MERGE_ALL_WINDOWS: "merge_all_windows",
  ENABLE_TABLE_SORT: "enable_table_sort",
};

// Supported languages for AI and TTS configuration
const SUPPORTED_LANGUAGES = [
  { code: "auto", labelKey: "opt_lang_auto", defaultLabel: "跟随系统 / 界面语言" },
  { code: "zh_CN", name: "简体中文" },
  { code: "zh_TW", name: "繁體中文" },
  { code: "en", name: "English" },
  { code: "ja", name: "日本語" },
  { code: "ko", name: "한국어" },
  { code: "es", name: "Español" },
  { code: "fr", name: "Français" },
  { code: "de", name: "Deutsch" },
  { code: "pt_BR", name: "Português (Brasil)" },
  { code: "ru", name: "Русский" },
  { code: "it", name: "Italiano" },
  { code: "ar", name: "العربية" },
  { code: "hi", name: "हिन्दी" },
  { code: "id", name: "Bahasa Indonesia" },
  { code: "tr", name: "Türkçe" },
  { code: "vi", name: "Tiếng Việt" },
  { code: "th", name: "ไทย" },
  { code: "pl", name: "Polski" },
];

function browserPageLabel(page) {
  return t(`browserPage_${page}`, page);
}

function generateLanguageOptions(selectedCode = "auto") {
  return SUPPORTED_LANGUAGES.map((lang) => {
    const label = lang.labelKey ? t(lang.labelKey, lang.defaultLabel) : (lang.name || lang.defaultLabel || lang.code);
    const isSelected = (selectedCode || "auto") === lang.code ? "selected" : "";
    return `<option value="${lang.code}" ${isSelected}>${escapeHtmlAttr(label)}</option>`;
  }).join("");
}

// Action display names (i18n)
const ACTION_NAMES = {
  [ACTION_TYPES.SCROLL_TO_TOP]: () => t("actionName_scroll_to_top", "滚动到顶部"),
  [ACTION_TYPES.SCROLL_TO_BOTTOM]: () => t("actionName_scroll_to_bottom", "滚动到底部"),
  [ACTION_TYPES.RELOAD_PAGE]: () => t("actionName_reload_page", "刷新页面"),
  [ACTION_TYPES.CLOSE_TAB]: () => t("actionName_close_tab", "关闭标签页"),
  [ACTION_TYPES.NEW_TAB]: () => t("actionName_new_tab", "新标签页"),
  [ACTION_TYPES.COPY_URL]: () => t("actionName_copy_url", "复制网址"),
  [ACTION_TYPES.COPY_TITLE]: () => t("actionName_copy_title", "复制标题"),
  [ACTION_TYPES.FULLSCREEN]: () => t("actionName_toggle_fullscreen", "全屏切换"),
  [ACTION_TYPES.ZOOM_IN]: () => t("actionName_zoom_in", "放大"),
  [ACTION_TYPES.ZOOM_OUT]: () => t("actionName_zoom_out", "缩小"),
  [ACTION_TYPES.ZOOM_RESET]: () => t("actionName_zoom_reset", "重置缩放"),
  [ACTION_TYPES.BACK]: () => t("actionName_go_back", "后退"),
  [ACTION_TYPES.FORWARD]: () => t("actionName_go_forward", "前进"),
  [ACTION_TYPES.BOOKMARK]: () => t("actionName_bookmark_page", "添加书签"),
  [ACTION_TYPES.COPY_AS_MARKDOWN]: () => t("actionName_copy_as_markdown", "复制为 Markdown 链接"),
  [ACTION_TYPES.COPY_TEXT]: () => t("actionName_copy_text", "按格式复制文字"),
  [ACTION_TYPES.DUPLICATE_TAB]: () => t("actionName_duplicate_tab", "复制标签页"),
  [ACTION_TYPES.PIN_TAB]: () => t("actionName_pin_tab", "固定/取消固定标签页"),
  [ACTION_TYPES.MUTE_TAB]: () => t("actionName_mute_tab", "静音/取消静音标签页"),
  [ACTION_TYPES.CLOSE_OTHER_TABS]: () => t("actionName_close_other_tabs", "关闭其他标签页"),
  [ACTION_TYPES.MOVE_TAB_LEFT]: () => t("actionName_move_tab_left", "标签页左移"),
  [ACTION_TYPES.MOVE_TAB_RIGHT]: () => t("actionName_move_tab_right", "标签页右移"),
  [ACTION_TYPES.PREV_TAB]: () => t("actionName_prev_tab", "上一个标签页"),
  [ACTION_TYPES.NEXT_TAB]: () => t("actionName_next_tab", "下一个标签页"),
  [ACTION_TYPES.NEW_WINDOW]: () => t("actionName_new_window", "新建窗口"),
  [ACTION_TYPES.REOPEN_CLOSED_TAB]: () => t("actionName_reopen_closed_tab", "重新打开关闭的标签页"),
  [ACTION_TYPES.PRINT_PAGE]: () => t("actionName_print_page", "打印页面"),
  [ACTION_TYPES.OPEN_URL]: () => t("actionName_open_url", "打开网址"),
  [ACTION_TYPES.WAIT]: () => t("actionName_wait", "等待"),
  [ACTION_TYPES.EXECUTE_COMMAND]: () => t("actionName_execute_command", "执行命令"),
  [ACTION_TYPES.CALL_EXTENSION]: () => t("actionName_call_extension", "调用扩展"),
  [ACTION_TYPES.SCROLL_PAGE_UP]: () => t("actionName_scroll_page_up", "向上滚动一屏"),
  [ACTION_TYPES.SCROLL_PAGE_DOWN]: () => t("actionName_scroll_page_down", "向下滚动一屏"),
  [ACTION_TYPES.CLOSE_TABS_RIGHT]: () => t("actionName_close_tabs_right", "关闭右侧标签页"),
  [ACTION_TYPES.CLOSE_WINDOW]: () => t("actionName_close_window", "关闭窗口"),
  [ACTION_TYPES.TOGGLE_DARK_MODE]: () => t("actionName_toggle_dark_mode", "深色模式切换"),
  [ACTION_TYPES.TRANSLATE_PAGE]: () => t("actionName_translate_page", "翻译页面"),
  [ACTION_TYPES.MEDIA_PLAY_PAUSE]: () => t("actionName_media_play_pause", "播放/暂停媒体"),
  [ACTION_TYPES.MEDIA_PLAY]: () => t("actionName_media_play", "播放媒体（不暂停）"),
  [ACTION_TYPES.MEDIA_PIP]: () => t("actionName_media_pip", "视频画中画开/关"),
  [ACTION_TYPES.MEDIA_SPEED_UP]: () => t("actionName_media_speed_up", "加快播放速度"),
  [ACTION_TYPES.MEDIA_SPEED_DOWN]: () => t("actionName_media_speed_down", "减慢播放速度"),
  [ACTION_TYPES.MEDIA_SPEED_RESET]: () => t("actionName_media_speed_reset", "重置播放速度"),
  [ACTION_TYPES.CLOSE_LEFT_TABS]: () => t("actionName_close_left_tabs", "关闭左侧标签页"),
  [ACTION_TYPES.CLOSE_DUPLICATE_TABS]: () => t("actionName_close_duplicate_tabs", "关闭重复标签页"),
  [ACTION_TYPES.SORT_TABS_BY_URL]: () => t("actionName_sort_tabs_by_url", "按网址排序标签页"),
  [ACTION_TYPES.GROUP_TABS_BY_DOMAIN]: () => t("actionName_group_tabs_by_domain", "按网站分组标签页"),
  [ACTION_TYPES.UNGROUP_ALL_TABS]: () => t("actionName_ungroup_all_tabs", "取消所有标签分组"),
  [ACTION_TYPES.MUTE_ALL_TABS]: () => t("actionName_mute_all_tabs", "静音所有标签页"),
  [ACTION_TYPES.MUTE_OTHER_TABS]: () => t("actionName_mute_other_tabs", "静音其它标签页"),
  [ACTION_TYPES.UNMUTE_ALL_TABS]: () => t("actionName_unmute_all_tabs", "取消所有静音"),
  [ACTION_TYPES.RELOAD_ALL_TABS]: () => t("actionName_reload_all_tabs", "刷新所有标签页"),
  [ACTION_TYPES.MOVE_TAB_FIRST]: () => t("actionName_move_tab_first", "标签页移到最左"),
  [ACTION_TYPES.MOVE_TAB_LAST]: () => t("actionName_move_tab_last", "标签页移到最右"),
  [ACTION_TYPES.MOVE_TAB_TO_NEW_WINDOW]: () => t("actionName_move_tab_to_new_window", "标签页移到新窗口"),
  [ACTION_TYPES.MINIMIZE_WINDOW]: () => t("actionName_minimize_window", "最小化窗口"),
  [ACTION_TYPES.MAXIMIZE_WINDOW]: () => t("actionName_maximize_window", "最大化窗口"),
  [ACTION_TYPES.OPEN_INCOGNITO_WINDOW]: () => t("actionName_open_incognito_window", "打开无痕窗口"),
  [ACTION_TYPES.COPY_SELECTED_TEXT]: () => t("actionName_copy_selected_text", "复制选中文字"),
  [ACTION_TYPES.SEARCH_SELECTION]: () => t("actionName_search_selection", "搜索选中文字"),
  [ACTION_TYPES.SPEAK_SELECTION]: () => t("actionName_speak_selection", "朗读选中文字"),
  [ACTION_TYPES.STOP_SPEAKING]: () => t("actionName_stop_speaking", "停止朗读"),
  [ACTION_TYPES.CAPTURE_SCREENSHOT]: () => t("actionName_capture_screenshot", "网页截图"),
  [ACTION_TYPES.SHOW_NOTIFICATION]: () => t("actionName_show_notification", "显示系统通知"),
  [ACTION_TYPES.OPEN_BROWSER_PAGE]: () => t("actionName_open_browser_page", "打开浏览器页面"),
  [ACTION_TYPES.DISCARD_OTHER_TABS]: () => t("actionName_discard_other_tabs", "休眠其他标签页（释放内存）"),
  [ACTION_TYPES.GOTO_AUDIBLE_TAB]: () => t("actionName_goto_audible_tab", "跳到发声标签页"),
  [ACTION_TYPES.BOOKMARK_ALL_TABS]: () => t("actionName_bookmark_all_tabs", "收藏所有标签页"),
  [ACTION_TYPES.READ_LATER]: () => t("actionName_read_later", "加入阅读清单"),
  [ACTION_TYPES.CLEAR_BROWSING_CACHE]: () => t("actionName_clear_browsing_cache", "清除全部网站缓存"),
  [ACTION_TYPES.CLEAR_SITE_DATA]: () => t("actionName_clear_site_data", "仅清除当前网站数据"),
  [ACTION_TYPES.DELETE_URL_FROM_HISTORY]: () => t("actionName_delete_url_from_history", "从历史记录删除本页"),
  [ACTION_TYPES.TOGGLE_KEEP_AWAKE]: () => t("actionName_toggle_keep_awake", "防电脑息屏/休眠开/关"),
  [ACTION_TYPES.SHOW_DOWNLOADS_FOLDER]: () => t("actionName_show_downloads_folder", "打开下载文件夹"),
  [ACTION_TYPES.SAVE_PAGE_MHTML]: () => t("actionName_save_page_mhtml", "离线保存整页（单文件）"),
  [ACTION_TYPES.IF_URL_MATCHES]: () => t("actionName_if_url_matches", "条件：网址匹配则继续"),
  [ACTION_TYPES.IF_HAS_SELECTION]: () => t("actionName_if_has_selection", "条件：有选中文字则继续"),
  [ACTION_TYPES.CONFIRM]: () => t("actionName_confirm", "询问确认后继续"),
  [ACTION_TYPES.RUN_CHAIN]: () => t("actionName_run_chain", "运行另一条动作链"),
  [ACTION_TYPES.OPEN_SIDE_PANEL]: () => t("actionName_open_side_panel", "打开侧边栏"),
  [ACTION_TYPES.AI_SUMMARIZE]: () => t("actionName_ai_summarize", "AI 总结内容"),
  [ACTION_TYPES.AI_EXPLAIN]: () => t("actionName_ai_explain", "AI 解释选中内容"),
  [ACTION_TYPES.AI_TRANSLATE]: () => t("actionName_ai_translate", "AI 翻译选中内容"),
  [ACTION_TYPES.DISCARD_CURRENT_TAB]: () => t("actionName_discard_current_tab", "休眠当前标签页（释放内存）"),
  [ACTION_TYPES.DUPLICATE_TAB_TO_NEW_WINDOW]: () => t("actionName_duplicate_tab_to_new_window", "在新窗口中复制标签页"),
  [ACTION_TYPES.COLLAPSE_ALL_GROUPS]: () => t("actionName_collapse_all_groups", "折叠所有标签分组"),
  [ACTION_TYPES.EXPAND_ALL_GROUPS]: () => t("actionName_expand_all_groups", "展开所有标签分组"),
  [ACTION_TYPES.CLOSE_OTHER_WINDOWS]: () => t("actionName_close_other_windows", "关闭其他窗口"),
  [ACTION_TYPES.OPEN_OPTIONS_PAGE]: () => t("actionName_open_options_page", "打开 Hotkey Chain 主页"),
  [ACTION_TYPES.RELOAD_EXTENSION]: () => t("actionName_reload_extension", "重新加载扩展"),
  [ACTION_TYPES.OPEN_ACTION_POPUP]: () => t("actionName_open_action_popup", "打开扩展弹窗"),
  [ACTION_TYPES.CLEAR_COOKIES]: () => t("actionName_clear_cookies", "清除全部网站 Cookie（会退出登录）"),
  [ACTION_TYPES.CLEAR_DOWNLOADS_HISTORY]: () => t("actionName_clear_downloads_history", "清除全部下载记录"),
  [ACTION_TYPES.SPEAK_TEXT]: () => t("actionName_speak_text", "朗读指定文本"),
  [ACTION_TYPES.TOGGLE_DESIGN_MODE]: () => t("actionName_toggle_design_mode", "页面实时编辑开/关"),
  [ACTION_TYPES.COPY_PAGE_HTML]: () => t("actionName_copy_page_html", "复制页面 HTML 源码"),
  [ACTION_TYPES.EXTRACT_FILE_LINKS]: () => t("actionName_extract_file_links", "提取网页文件链接"),
  [ACTION_TYPES.BATCH_DOWNLOAD]: () => t("actionName_batch_download", "按类型批量下载"),
  [ACTION_TYPES.EXTRACT_ALL_LINKS]: () => t("actionName_extract_all_links", "提取页面所有链接"),
  [ACTION_TYPES.EXTRACT_ALL_IMAGES]: () => t("actionName_extract_all_images", "提取页面所有图片链接"),
  [ACTION_TYPES.TOGGLE_SITE_JAVASCRIPT]: () => t("actionName_toggle_site_javascript", "当前站点 JavaScript 开/关"),
  [ACTION_TYPES.TOGGLE_SITE_IMAGES]: () => t("actionName_toggle_site_images", "当前站点图片加载开/关"),
  [ACTION_TYPES.TOGGLE_SITE_POPUPS]: () => t("actionName_toggle_site_popups", "当前站点弹窗拦截开/关"),
  [ACTION_TYPES.OPEN_TOP_SITES]: () => t("actionName_open_top_sites", "打开最常访问的网站"),
  [ACTION_TYPES.WAIT_FOR_NAVIGATION]: () => t("actionName_wait_for_navigation", "等待页面加载/导航完成"),
  [ACTION_TYPES.COPY_ALL_TABS]: () => t("actionName_copy_all_tabs", "复制全部标签页清单"),
  [ACTION_TYPES.PROMPT_INPUT]: () => t("actionName_prompt_input", "弹窗输入文本"),
  [ACTION_TYPES.IF_OUTPUT_MATCHES]: () => t("actionName_if_output_matches", "条件：上一步结果含关键词才继续"),
  [ACTION_TYPES.CLICK_ELEMENT]: () => t("actionName_click_element", "点击页面元素"),
  [ACTION_TYPES.FILL_INPUT]: () => t("actionName_fill_input", "填充页面输入框"),
  [ACTION_TYPES.EXTRACT_SELECTOR]: () => t("actionName_extract_selector", "提取指定元素文本"),
  [ACTION_TYPES.INJECT_CSS]: () => t("actionName_inject_css", "自定义网页样式 (CSS)"),
  [ACTION_TYPES.UNLOCK_COPY]: () => t("actionName_unlock_copy", "解除网页禁止复制与右键"),
  [ACTION_TYPES.TILE_WINDOW]: () => t("actionName_tile_window", "窗口半屏贴靠"),
  [ACTION_TYPES.PICK_COLOR]: () => t("actionName_pick_color", "网页吸色滴管"),
  [ACTION_TYPES.HIGHLIGHT_TEXT]: () => t("actionName_highlight_text", "页内高亮关键词"),
  [ACTION_TYPES.SHOW_QRCODE]: () => t("actionName_show_qrcode", "生成当前页二维码"),
  [ACTION_TYPES.OPEN_MULTIPLE_URLS]: () => t("actionName_open_multiple_urls", "批量打开多个网址"),
  [ACTION_TYPES.COPY_TEXT_FRAGMENT]: () => t("actionName_copy_text_fragment", "复制划选高亮定位链接"),
  [ACTION_TYPES.COUNT_WORDS]: () => t("actionName_count_words", "统计字数与阅读时长"),
  [ACTION_TYPES.TOGGLE_BIONIC_READING]: () => t("actionName_toggle_bionic_reading", "仿生阅读开/关"),
  [ACTION_TYPES.TOGGLE_AUTO_SCROLL]: () => t("actionName_toggle_auto_scroll", "自动匀速滚动开/关"),
  [ACTION_TYPES.MEDIA_TOGGLE_LOOP]: () => t("actionName_media_toggle_loop", "视频循环播放开/关"),
  [ACTION_TYPES.CAPTURE_VIDEO_FRAME]: () => t("actionName_capture_video_frame", "截取视频原画帧"),
  [ACTION_TYPES.FORMAT_JSON_PAGE]: () => t("actionName_format_json_page", "格式化当前 JSON 页面"),
  [ACTION_TYPES.RESIZE_WINDOW]: () => t("actionName_resize_window", "调整窗口尺寸"),
  [ACTION_TYPES.INSPECT_FONT]: () => t("actionName_inspect_font", "网页字体识别"),
  [ACTION_TYPES.MEASURE_ELEMENT]: () => t("actionName_measure_element", "网页元素像素量尺"),
  [ACTION_TYPES.EXTRACT_PAGE_SEO]: () => t("actionName_extract_page_seo", "提取网页 SEO 报告"),
  [ACTION_TYPES.TOGGLE_CINEMA_DIM]: () => t("actionName_toggle_cinema_dim", "影院关灯模式开/关"),
  [ACTION_TYPES.MEDIA_TRANSFORM]: () => t("actionName_media_transform", "视频镜像/旋转"),
  [ACTION_TYPES.SPEED_READ_RSVP]: () => t("actionName_speed_read_rsvp", "RSVP 逐词闪读器"),
  [ACTION_TYPES.TOGGLE_READING_RULER]: () => t("actionName_toggle_reading_ruler", "阅读聚焦标尺开/关"),
  [ACTION_TYPES.TOGGLE_PAGE_DRAW]: () => t("actionName_toggle_page_draw", "网页画笔批注开/关"),
  [ACTION_TYPES.PICK_IMAGE_URL]: () => t("actionName_pick_image_url", "点选网页图片获取链接"),
  [ACTION_TYPES.ZAP_ELEMENT]: () => t("actionName_zap_element", "点击清除页面元素"),
  [ACTION_TYPES.EXTRACT_EMAILS]: () => t("actionName_extract_emails", "提取网页邮箱地址"),
  [ACTION_TYPES.DETECT_TECH_STACK]: () => t("actionName_detect_tech_stack", "探测网站技术栈"),
  [ACTION_TYPES.EXTRACT_PAGE_SVGS]: () => t("actionName_extract_page_svgs", "提取网页 SVG 图标"),
  [ACTION_TYPES.TOGGLE_PASSWORD_VISIBILITY]: () => t("actionName_toggle_password_visibility", "显示/隐藏密码框明文"),
  [ACTION_TYPES.MERGE_ALL_WINDOWS]: () => t("actionName_merge_all_windows", "合并所有浏览器窗口"),
  [ACTION_TYPES.ENABLE_TABLE_SORT]: () => t("actionName_enable_table_sort", "启用网页表格排序"),
};

// Common extension action templates.
// Each action carries a stable `nameKey` (i18n message id) used as both the
// <option> value and the match key, so the label can be localized without
// breaking selection when the UI language changes. `name` is the localized
// label shown to the user (resolved lazily via t()).
const EXTENSION_TEMPLATES = {
  gighmmpiobklfepjocnamgkkbiglidom: {
    // AdBlock
    name: "AdBlock",
    actions: [
      { nameKey: "extTmpl_toggleAdblock", message: { action: "toggle" } },
      { nameKey: "extTmpl_pauseBlocking", message: { action: "pause" } },
      { nameKey: "extTmpl_resumeBlocking", message: { action: "resume" } },
    ],
  },
  cjpalhdlnbpafiamejdnhcphjbkeiagm: {
    // uBlock Origin
    name: "uBlock Origin",
    actions: [
      { nameKey: "extTmpl_toggleBlocker", message: { action: "toggle" } },
      { nameKey: "extTmpl_reloadFilters", message: { action: "reload-filters" } },
    ],
  },
  hdokiejnpimakedhajhdlcegeplioahd: {
    // LastPass
    name: "LastPass",
    actions: [
      { nameKey: "extTmpl_fillForm", message: { action: "fill_form" } },
      { nameKey: "extTmpl_openVault", message: { action: "open_vault" } },
      { nameKey: "extTmpl_generatePassword", message: { action: "generate_password" } },
    ],
  },
  nngceckbapebfimnlniiiahkandclblb: {
    // Bitwarden
    name: "Bitwarden",
    actions: [
      { nameKey: "extTmpl_autofill", message: { action: "autofill" } },
      { nameKey: "extTmpl_openPopup", message: { action: "open_popup" } },
    ],
  },
  fhbjgbiflinjbdggehcddcbncdddomop: {
    // Postman
    name: "Postman",
    actions: [
      { nameKey: "extTmpl_captureRequest", message: { action: "capture_request" } },
      { nameKey: "extTmpl_importRequest", message: { action: "import_request" } },
    ],
  },
  kjacjjdnoddnpbbcjilcajfhhbdhkpgk: {
    // Web Developer
    name: "Web Developer",
    actions: [
      { nameKey: "extTmpl_showRuler", message: { action: "show_ruler" } },
      { nameKey: "extTmpl_disableCss", message: { action: "disable_css" } },
    ],
  },
  aapbdbdomjkkjkaonfhkkikfgjllcleb: {
    // Google Translate
    name: "Google Translate",
    actions: [
      { nameKey: "extTmpl_translatePage", message: { action: "translate_page" } },
      { nameKey: "extTmpl_translateSelection", message: { action: "translate_selection" } },
    ],
  },
  alelhddbbhepgpmgidjdcjakblofbmce: {
    // GoFullPage
    name: "GoFullPage",
    actions: [
      { nameKey: "extTmpl_captureFullPage", message: { action: "capture_full_page" } },
      { nameKey: "extTmpl_captureVisible", message: { action: "capture_visible" } },
    ],
  },
  generic: {
    nameKey: "extTmpl_genericName",
    actions: [
      { nameKey: "extTmpl_toggleFeature", message: { action: "toggle" } },
      { nameKey: "extTmpl_runMain", message: { action: "execute" } },
      { nameKey: "extTmpl_openPopup", message: { action: "open_popup" } },
      { nameKey: "extTmpl_refresh", message: { action: "refresh" } },
      { nameKey: "extTmpl_reset", message: { action: "reset" } },
    ],
  },
};

// Action categories (stable IDs) and their i18n labels
const ACTION_CATEGORY_LABELS = {
  execute_command: () => t("category_execute_command", "执行命令"),
  flow: () => t("category_flow", "流程控制"),
  page_ops: () => t("category_page_ops", "页面操作"),
  tab_mgmt: () => t("category_tab_mgmt", "标签管理"),
  window_mgmt: () => t("category_window", "窗口管理"),
  zoom: () => t("category_zoom", "缩放控制"),
  media: () => t("category_media", "媒体控制"),
  content: () => t("category_content", "内容操作"),
  advanced: () => t("category_advanced", "高级功能"),
  extension: () => t("category_extension", "扩展调用"),
};

// Action categories for grouped display (do not localize keys here)
const ACTION_CATEGORIES = {
  execute_command: [ACTION_TYPES.EXECUTE_COMMAND],
  flow: [
    ACTION_TYPES.IF_URL_MATCHES,
    ACTION_TYPES.IF_HAS_SELECTION,
    ACTION_TYPES.IF_OUTPUT_MATCHES,
    ACTION_TYPES.PROMPT_INPUT,
    ACTION_TYPES.CONFIRM,
    ACTION_TYPES.RUN_CHAIN,
    ACTION_TYPES.WAIT,
    ACTION_TYPES.WAIT_FOR_NAVIGATION,
  ],
  page_ops: [
    ACTION_TYPES.SCROLL_TO_TOP,
    ACTION_TYPES.SCROLL_TO_BOTTOM,
    ACTION_TYPES.SCROLL_PAGE_UP,
    ACTION_TYPES.SCROLL_PAGE_DOWN,
    ACTION_TYPES.RELOAD_PAGE,
    ACTION_TYPES.TOGGLE_DARK_MODE,
    ACTION_TYPES.TOGGLE_DESIGN_MODE,
    ACTION_TYPES.TOGGLE_SITE_JAVASCRIPT,
    ACTION_TYPES.TOGGLE_SITE_IMAGES,
    ACTION_TYPES.TOGGLE_SITE_POPUPS,
    ACTION_TYPES.TRANSLATE_PAGE,
    ACTION_TYPES.BACK,
    ACTION_TYPES.FORWARD,
    ACTION_TYPES.PRINT_PAGE,
    ACTION_TYPES.OPEN_URL,
    ACTION_TYPES.CLICK_ELEMENT,
    ACTION_TYPES.FILL_INPUT,
    ACTION_TYPES.INJECT_CSS,
    ACTION_TYPES.UNLOCK_COPY,
    ACTION_TYPES.PICK_COLOR,
    ACTION_TYPES.HIGHLIGHT_TEXT,
    ACTION_TYPES.SHOW_QRCODE,
    ACTION_TYPES.TOGGLE_BIONIC_READING,
    ACTION_TYPES.TOGGLE_AUTO_SCROLL,
    ACTION_TYPES.SPEED_READ_RSVP,
    ACTION_TYPES.TOGGLE_READING_RULER,
    ACTION_TYPES.TOGGLE_PAGE_DRAW,
    ACTION_TYPES.ZAP_ELEMENT,
    ACTION_TYPES.FORMAT_JSON_PAGE,
    ACTION_TYPES.INSPECT_FONT,
    ACTION_TYPES.MEASURE_ELEMENT,
    ACTION_TYPES.TOGGLE_PASSWORD_VISIBILITY,
    ACTION_TYPES.ENABLE_TABLE_SORT,
  ],
  tab_mgmt: [
    ACTION_TYPES.NEW_TAB,
    ACTION_TYPES.CLOSE_TAB,
    ACTION_TYPES.CLOSE_OTHER_TABS,
    ACTION_TYPES.CLOSE_TABS_RIGHT,
    ACTION_TYPES.CLOSE_LEFT_TABS,
    ACTION_TYPES.CLOSE_DUPLICATE_TABS,
    ACTION_TYPES.SORT_TABS_BY_URL,
    ACTION_TYPES.GROUP_TABS_BY_DOMAIN,
    ACTION_TYPES.UNGROUP_ALL_TABS,
    ACTION_TYPES.COLLAPSE_ALL_GROUPS,
    ACTION_TYPES.EXPAND_ALL_GROUPS,
    ACTION_TYPES.DUPLICATE_TAB,
    ACTION_TYPES.PIN_TAB,
    ACTION_TYPES.MUTE_TAB,
    ACTION_TYPES.MUTE_ALL_TABS,
    ACTION_TYPES.MUTE_OTHER_TABS,
    ACTION_TYPES.UNMUTE_ALL_TABS,
    ACTION_TYPES.RELOAD_ALL_TABS,
    ACTION_TYPES.MOVE_TAB_LEFT,
    ACTION_TYPES.MOVE_TAB_RIGHT,
    ACTION_TYPES.MOVE_TAB_FIRST,
    ACTION_TYPES.MOVE_TAB_LAST,
    ACTION_TYPES.PREV_TAB,
    ACTION_TYPES.NEXT_TAB,
    ACTION_TYPES.REOPEN_CLOSED_TAB,
    ACTION_TYPES.DISCARD_CURRENT_TAB,
    ACTION_TYPES.DISCARD_OTHER_TABS,
    ACTION_TYPES.GOTO_AUDIBLE_TAB,
    ACTION_TYPES.BOOKMARK_ALL_TABS,
    ACTION_TYPES.OPEN_TOP_SITES,
    ACTION_TYPES.OPEN_MULTIPLE_URLS,
  ],
  window_mgmt: [
    ACTION_TYPES.NEW_WINDOW,
    ACTION_TYPES.CLOSE_WINDOW,
    ACTION_TYPES.CLOSE_OTHER_WINDOWS,
    ACTION_TYPES.MINIMIZE_WINDOW,
    ACTION_TYPES.MAXIMIZE_WINDOW,
    ACTION_TYPES.FULLSCREEN,
    ACTION_TYPES.TILE_WINDOW,
    ACTION_TYPES.RESIZE_WINDOW,
    ACTION_TYPES.MERGE_ALL_WINDOWS,
    ACTION_TYPES.OPEN_INCOGNITO_WINDOW,
    ACTION_TYPES.OPEN_SIDE_PANEL,
    ACTION_TYPES.MOVE_TAB_TO_NEW_WINDOW,
    ACTION_TYPES.DUPLICATE_TAB_TO_NEW_WINDOW,
  ],
  zoom: [ACTION_TYPES.ZOOM_IN, ACTION_TYPES.ZOOM_OUT, ACTION_TYPES.ZOOM_RESET],
  media: [ACTION_TYPES.MEDIA_PLAY_PAUSE, ACTION_TYPES.MEDIA_PLAY, ACTION_TYPES.MEDIA_PIP, ACTION_TYPES.MEDIA_SPEED_UP, ACTION_TYPES.MEDIA_SPEED_DOWN, ACTION_TYPES.MEDIA_SPEED_RESET, ACTION_TYPES.MEDIA_TOGGLE_LOOP, ACTION_TYPES.CAPTURE_VIDEO_FRAME, ACTION_TYPES.TOGGLE_CINEMA_DIM, ACTION_TYPES.MEDIA_TRANSFORM, ACTION_TYPES.SPEAK_SELECTION, ACTION_TYPES.STOP_SPEAKING, ACTION_TYPES.SPEAK_TEXT],
  content: [
    ACTION_TYPES.COPY_URL,
    ACTION_TYPES.COPY_TITLE,
    ACTION_TYPES.COPY_AS_MARKDOWN,
    ACTION_TYPES.COPY_PAGE_HTML,
    ACTION_TYPES.COPY_TEXT,
    ACTION_TYPES.COPY_SELECTED_TEXT,
    ACTION_TYPES.COPY_TEXT_FRAGMENT,
    ACTION_TYPES.COUNT_WORDS,
    ACTION_TYPES.SEARCH_SELECTION,
    ACTION_TYPES.BOOKMARK,
    ACTION_TYPES.READ_LATER,
    ACTION_TYPES.AI_SUMMARIZE,
    ACTION_TYPES.AI_EXPLAIN,
    ACTION_TYPES.AI_TRANSLATE,
    ACTION_TYPES.EXTRACT_FILE_LINKS,
    ACTION_TYPES.BATCH_DOWNLOAD,
    ACTION_TYPES.EXTRACT_ALL_LINKS,
    ACTION_TYPES.EXTRACT_ALL_IMAGES,
    ACTION_TYPES.PICK_IMAGE_URL,
    ACTION_TYPES.EXTRACT_EMAILS,
    ACTION_TYPES.EXTRACT_PAGE_SVGS,
    ACTION_TYPES.COPY_ALL_TABS,
    ACTION_TYPES.EXTRACT_SELECTOR,
    ACTION_TYPES.EXTRACT_PAGE_SEO,
    ACTION_TYPES.DETECT_TECH_STACK,
  ],
  advanced: [
    ACTION_TYPES.CAPTURE_SCREENSHOT,
    ACTION_TYPES.SAVE_PAGE_MHTML,
    ACTION_TYPES.SHOW_NOTIFICATION,
    ACTION_TYPES.OPEN_BROWSER_PAGE,
    ACTION_TYPES.SHOW_DOWNLOADS_FOLDER,
    ACTION_TYPES.CLEAR_BROWSING_CACHE,
    ACTION_TYPES.CLEAR_SITE_DATA,
    ACTION_TYPES.CLEAR_COOKIES,
    ACTION_TYPES.CLEAR_DOWNLOADS_HISTORY,
    ACTION_TYPES.DELETE_URL_FROM_HISTORY,
    ACTION_TYPES.TOGGLE_KEEP_AWAKE,
    ACTION_TYPES.OPEN_OPTIONS_PAGE,
    ACTION_TYPES.RELOAD_EXTENSION,
    ACTION_TYPES.OPEN_ACTION_POPUP,
  ],
  extension: [ACTION_TYPES.CALL_EXTENSION],
};

// ---- Action visuals (Shortcut-style colored icon tiles) ----
// Color is by category (so a chain spanning categories reads as a colorful
// sequence); icons are line glyphs shared across related actions.
const CATEGORY_COLORS = {
  execute_command: "#14b8a6",
  flow: "#8b5cf6",
  page_ops: "#3b82f6",
  tab_mgmt: "#10b981",
  window_mgmt: "#6366f1",
  zoom: "#06b6d4",
  media: "#a855f7",
  content: "#f59e0b",
  advanced: "#0ea5e9",
  extension: "#f43f5e",
};

// Reverse lookup: action type -> category id
const ACTION_CATEGORY_OF = (() => {
  const map = {};
  for (const [cat, list] of Object.entries(ACTION_CATEGORIES)) {
    for (const type of list) map[type] = cat;
  }
  return map;
})();

// 24x24 line-icon inner markup (stroke = currentColor, set to #fff on tiles)
const ICONS = {
  arrowUp: '<path d="M12 19V5"/><path d="M5 12l7-7 7 7"/>',
  arrowDown: '<path d="M12 5v14"/><path d="M19 12l-7 7-7-7"/>',
  arrowLeft: '<path d="M19 12H5"/><path d="M12 19l-7-7 7-7"/>',
  arrowRight: '<path d="M5 12h14"/><path d="M12 5l7 7-7 7"/>',
  chevUp: '<path d="M17 11l-5-5-5 5"/><path d="M17 18l-5-5-5 5"/>',
  chevDown: '<path d="M7 6l5 5 5-5"/><path d="M7 13l5 5 5-5"/>',
  chevLeft: '<path d="M11 17l-5-5 5-5"/><path d="M18 17l-5-5 5-5"/>',
  chevRight: '<path d="M13 17l5-5-5-5"/><path d="M6 17l5-5-5-5"/>',
  refresh: '<path d="M21 12a9 9 0 11-3-6.7L21 8"/><path d="M21 3v5h-5"/>',
  expand: '<path d="M8 3H5a2 2 0 00-2 2v3"/><path d="M16 3h3a2 2 0 012 2v3"/><path d="M8 21H5a2 2 0 01-2-2v-3"/><path d="M16 21h3a2 2 0 002-2v-3"/>',
  moon: '<path d="M21 12.8A9 9 0 1111.2 3a7 7 0 009.8 9.8z"/>',
  globe: '<circle cx="12" cy="12" r="9"/><path d="M3 12h18"/><path d="M12 3a14 14 0 010 18 14 14 0 010-18z"/>',
  printer: '<path d="M6 9V3h12v6"/><path d="M6 18H4a2 2 0 01-2-2v-4a2 2 0 012-2h16a2 2 0 012 2v4a2 2 0 01-2 2h-2"/><rect x="6" y="14" width="12" height="7" rx="1"/>',
  external: '<path d="M15 3h6v6"/><path d="M10 14L21 3"/><path d="M21 14v5a2 2 0 01-2 2H5a2 2 0 01-2-2V5a2 2 0 012-2h5"/>',
  plus: '<path d="M12 5v14M5 12h14"/>',
  minus: '<path d="M5 12h14"/>',
  x: '<path d="M18 6L6 18M6 6l12 12"/>',
  xCircle: '<circle cx="12" cy="12" r="9"/><path d="M15 9l-6 6M9 9l6 6"/>',
  copy: '<rect x="9" y="9" width="11" height="11" rx="2"/><path d="M5 15H4a2 2 0 01-2-2V4a2 2 0 012-2h9a2 2 0 012 2v1"/>',
  sort: '<path d="M11 5h10M11 9h7M11 13h4"/><path d="M3 8l3-3 3 3"/><path d="M6 5v14"/>',
  group: '<rect x="3" y="3" width="8" height="8" rx="1"/><rect x="13" y="13" width="8" height="8" rx="1"/><path d="M13 6h5a3 3 0 013 3v0"/>',
  pin: '<path d="M12 17v5"/><path d="M9 3h6l-1 7 3 2v2H7v-2l3-2-1-7z"/>',
  volume: '<path d="M11 5L6 9H3v6h3l5 4V5z"/><path d="M15.5 8.5a5 5 0 010 7"/>',
  volumeDown: '<path d="M11 5L6 9H3v6h3l5 4V5z"/><path d="M15 9.5a3.5 3.5 0 010 5"/>',
  volumeX: '<path d="M11 5L6 9H3v6h3l5 4V5z"/><path d="M22 9l-6 6M16 9l6 6"/>',
  bookmark: '<path d="M6 3h12v18l-6-4-6 4z"/>',
  bookmarkPlus: '<path d="M6 3h12v18l-6-4-6 4z"/><path d="M12 7v6M9 10h6"/>',
  window: '<rect x="3" y="4" width="18" height="16" rx="2"/><path d="M3 9h18"/>',
  maximize: '<path d="M8 3H5a2 2 0 00-2 2v3M21 8V5a2 2 0 00-2-2h-3M3 16v3a2 2 0 002 2h3M16 21h3a2 2 0 002-2v-3"/>',
  eyeOff: '<path d="M17.9 17.9A9.8 9.8 0 0112 20c-7 0-10-8-10-8a18 18 0 015.1-5.9M9.9 4.2A9.6 9.6 0 0112 4c7 0 10 8 10 8a18 18 0 01-2.2 3.2"/><path d="M1 1l22 22"/>',
  zoomIn: '<circle cx="11" cy="11" r="7"/><path d="M11 8v6M8 11h6M21 21l-4.3-4.3"/>',
  zoomOut: '<circle cx="11" cy="11" r="7"/><path d="M8 11h6M21 21l-4.3-4.3"/>',
  search: '<circle cx="11" cy="11" r="7"/><path d="M21 21l-4.3-4.3"/>',
  play: '<path d="M7 4l13 8-13 8V4z"/>',
  fastFwd: '<path d="M13 5l8 7-8 7V5z"/><path d="M3 5l8 7-8 7V5z"/>',
  rewind: '<path d="M11 5L3 12l8 7V5z"/><path d="M21 5l-8 7 8 7V5z"/>',
  speak: '<path d="M3 10v4h3l4 4V6L6 10H3z"/><path d="M14 8a5 5 0 010 8M17 5a9 9 0 010 14"/>',
  link: '<path d="M10 13a5 5 0 007 0l3-3a5 5 0 00-7-7l-1 1"/><path d="M14 11a5 5 0 00-7 0l-3 3a5 5 0 007 7l1-1"/>',
  type: '<path d="M4 7V5h16v2"/><path d="M9 19h6M12 5v14"/>',
  code: '<path d="M16 18l6-6-6-6"/><path d="M8 6l-6 6 6 6"/>',
  clipboard: '<rect x="6" y="4" width="12" height="17" rx="2"/><path d="M9 4V3h6v1"/><path d="M9 11h6M9 15h4"/>',
  branch: '<circle cx="6" cy="6" r="2.5"/><circle cx="6" cy="18" r="2.5"/><circle cx="18" cy="9" r="2.5"/><path d="M6 8.5v7M6 12h6a3 3 0 003-3"/>',
  clock: '<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>',
  command: '<path d="M6 4a2 2 0 110 4h12a2 2 0 110-4 2 2 0 11-4 0v12a2 2 0 11-4 0V8a2 2 0 11-4 0 2 2 0 11-4 0z"/>',
  camera: '<path d="M3 7h3l2-2h8l2 2h3v12H3z"/><circle cx="12" cy="13" r="3.5"/>',
  save: '<path d="M5 3h11l3 3v15H5z"/><path d="M8 3v5h7M8 21v-7h8v7"/>',
  bell: '<path d="M18 8a6 6 0 00-12 0c0 7-3 9-3 9h18s-3-2-3-9"/><path d="M13.7 21a2 2 0 01-3.4 0"/>',
  layout: '<rect x="3" y="3" width="18" height="18" rx="2"/><path d="M3 9h18M9 21V9"/>',
  folder: '<path d="M3 7a2 2 0 012-2h4l2 2h8a2 2 0 012 2v8a2 2 0 01-2 2H5a2 2 0 01-2-2V7z"/>',
  trash: '<path d="M3 6h18M8 6V4h8v2M6 6l1 14h10l1-14"/>',
  sun: '<circle cx="12" cy="12" r="4"/><path d="M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4"/>',
  puzzle: '<path d="M9 4a2 2 0 014 0v1h2a2 2 0 012 2v2h1a2 2 0 010 4h-1v3a2 2 0 01-2 2h-2v-1a2 2 0 00-4 0v1H7a2 2 0 01-2-2v-2H4a2 2 0 010-4h1V7a2 2 0 012-2h2V4z"/>',
  help: '<circle cx="12" cy="12" r="9"/><path d="M9.6 9.2a2.5 2.5 0 014.9.6c0 1.6-2.4 2-2.4 3.4"/><path d="M12 17.2h.01"/>',
  dot: '<circle cx="12" cy="12" r="3"/>',
  sidebar: '<rect x="3" y="3" width="18" height="18" rx="2"/><path d="M15 3v18"/>',
  sparkle: '<path d="M12 3l1.9 5.8a2 2 0 001.3 1.3L21 12l-5.8 1.9a2 2 0 00-1.3 1.3L12 21l-1.9-5.8a2 2 0 00-1.3-1.3L3 12l5.8-1.9a2 2 0 001.3-1.3L12 3z"/>',
  edit: '<path d="M11 4H4a2 2 0 00-2 2v14a2 2 0 002 2h14a2 2 0 002-2v-7"/><path d="M18.5 2.5a2.121 2.121 0 013 3L12 15l-4 1 1-4 9.5-9.5z"/>',
  codeDoc: '<path d="M14 2H6a2 2 0 00-2 2v16a2 2 0 002 2h12a2 2 0 002-2V8z"/><polyline points="14 2 14 8 20 8"/><path d="M10 13l-2 2 2 2"/><path d="M14 13l2 2-2 2"/>',
  image: '<rect x="3" y="3" width="18" height="18" rx="2"/><circle cx="8.5" cy="8.5" r="1.5"/><polyline points="21 15 16 10 5 21"/>',
  cookie: '<circle cx="12" cy="12" r="9"/><circle cx="8.5" cy="8.5" r="1.5"/><circle cx="15.5" cy="10" r="1"/><circle cx="11" cy="15" r="1.5"/>',
  cursor: '<path d="M5 3l14 7-6 2-2 6-6-15z"/>',
  pip: '<rect x="3" y="4" width="18" height="16" rx="2"/><rect x="12" y="11" width="7" height="6" rx="1"/>',
  unlock: '<rect x="5" y="11" width="14" height="10" rx="2"/><path d="M8 11V7a4 4 0 017.5-2"/>',
  split: '<rect x="3" y="4" width="18" height="16" rx="2"/><line x1="12" y1="4" x2="12" y2="20"/>',
  eyedropper: '<path d="M19.5 4.5a2.12 2.12 0 00-3 0l-2.3 2.3-1.4-1.4-1.4 1.4 1.4 1.4-7.3 7.3L4 20l4.5-1.5 7.3-7.3 1.4 1.4 1.4-1.4-1.4-1.4 2.3-2.3a2.12 2.12 0 000-3z"/>',
  highlight: '<path d="M9 11l-6 6v3h3l6-6"/><path d="M22 12l-4.6 4.6a2 2 0 01-2.8 0l-5.2-5.2a2 2 0 010-2.8L14 4"/>',
  qrcode: '<rect x="3" y="3" width="7" height="7" rx="1"/><rect x="14" y="3" width="7" height="7" rx="1"/><rect x="3" y="14" width="7" height="7" rx="1"/><path d="M14 14h3v3h-3zM19 14h2v2M14 19h2v2M18 18h3v3h-3z"/>',
  ruler: '<path d="M21 7l-4-4-14 14 4 4L21 7z"/><path d="M14 6l2 2M11 9l2 2M8 12l2 2"/>',
  eye: '<path d="M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7-10-7-10-7z"/><circle cx="12" cy="12" r="3"/>',
  settings: '<circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.65 1.65 0 00.33 1.82l.06.06a2 2 0 010 2.83 2 2 0 01-2.83 0l-.06-.06a1.65 1.65 0 00-1.82-.33 1.65 1.65 0 00-1 1.51V21a2 2 0 01-2 2 2 2 0 01-2-2v-.09A1.65 1.65 0 009 19.4a1.65 1.65 0 00-1.82.33l-.06.06a2 2 0 01-2.83 0 2 2 0 010-2.83l.06-.06a1.65 1.65 0 00.33-1.82 1.65 1.65 0 00-1.51-1H3a2 2 0 01-2-2 2 2 0 012-2h.09A1.65 1.65 0 004.6 9a1.65 1.65 0 00-.33-1.82l-.06-.06a2 2 0 010-2.83 2 2 0 012.83 0l.06.06a1.65 1.65 0 001.82.33H9a1.65 1.65 0 001-1.51V3a2 2 0 012-2 2 2 0 012 2v.09a1.65 1.65 0 001 1.51 1.65 1.65 0 001.82-.33l.06-.06a2 2 0 012.83 0 2 2 0 010 2.83l-.06.06a1.65 1.65 0 00-.33 1.82V9a1.65 1.65 0 001.51 1H21a2 2 0 012 2 2 2 0 01-2 2h-.09a1.65 1.65 0 00-1.51 1z"/>',
};

// Per-action icon key (falls back to a per-category default)
const ACTION_ICON_KEYS = {
  [ACTION_TYPES.SCROLL_TO_TOP]: "arrowUp",
  [ACTION_TYPES.SCROLL_TO_BOTTOM]: "arrowDown",
  [ACTION_TYPES.SCROLL_PAGE_UP]: "chevUp",
  [ACTION_TYPES.SCROLL_PAGE_DOWN]: "chevDown",
  [ACTION_TYPES.RELOAD_PAGE]: "refresh",
  [ACTION_TYPES.FULLSCREEN]: "expand",
  [ACTION_TYPES.TOGGLE_DARK_MODE]: "moon",
  [ACTION_TYPES.TRANSLATE_PAGE]: "globe",
  [ACTION_TYPES.BACK]: "arrowLeft",
  [ACTION_TYPES.FORWARD]: "arrowRight",
  [ACTION_TYPES.PRINT_PAGE]: "printer",
  [ACTION_TYPES.OPEN_URL]: "external",
  [ACTION_TYPES.NEW_TAB]: "plus",
  [ACTION_TYPES.CLOSE_TAB]: "x",
  [ACTION_TYPES.CLOSE_OTHER_TABS]: "xCircle",
  [ACTION_TYPES.CLOSE_TABS_RIGHT]: "chevRight",
  [ACTION_TYPES.CLOSE_LEFT_TABS]: "chevLeft",
  [ACTION_TYPES.CLOSE_DUPLICATE_TABS]: "copy",
  [ACTION_TYPES.SORT_TABS_BY_URL]: "sort",
  [ACTION_TYPES.GROUP_TABS_BY_DOMAIN]: "group",
  [ACTION_TYPES.UNGROUP_ALL_TABS]: "group",
  [ACTION_TYPES.DUPLICATE_TAB]: "copy",
  [ACTION_TYPES.PIN_TAB]: "pin",
  [ACTION_TYPES.MUTE_TAB]: "volumeX",
  [ACTION_TYPES.MUTE_ALL_TABS]: "volumeX",
  [ACTION_TYPES.MUTE_OTHER_TABS]: "volumeDown",
  [ACTION_TYPES.UNMUTE_ALL_TABS]: "volume",
  [ACTION_TYPES.RELOAD_ALL_TABS]: "refresh",
  [ACTION_TYPES.MOVE_TAB_LEFT]: "arrowLeft",
  [ACTION_TYPES.MOVE_TAB_RIGHT]: "arrowRight",
  [ACTION_TYPES.MOVE_TAB_FIRST]: "chevLeft",
  [ACTION_TYPES.MOVE_TAB_LAST]: "chevRight",
  [ACTION_TYPES.PREV_TAB]: "arrowLeft",
  [ACTION_TYPES.NEXT_TAB]: "arrowRight",
  [ACTION_TYPES.REOPEN_CLOSED_TAB]: "refresh",
  [ACTION_TYPES.DISCARD_OTHER_TABS]: "moon",
  [ACTION_TYPES.GOTO_AUDIBLE_TAB]: "volume",
  [ACTION_TYPES.BOOKMARK_ALL_TABS]: "bookmark",
  [ACTION_TYPES.NEW_WINDOW]: "window",
  [ACTION_TYPES.CLOSE_WINDOW]: "x",
  [ACTION_TYPES.MINIMIZE_WINDOW]: "minus",
  [ACTION_TYPES.MAXIMIZE_WINDOW]: "maximize",
  [ACTION_TYPES.OPEN_INCOGNITO_WINDOW]: "eyeOff",
  [ACTION_TYPES.MOVE_TAB_TO_NEW_WINDOW]: "external",
  [ACTION_TYPES.ZOOM_IN]: "zoomIn",
  [ACTION_TYPES.ZOOM_OUT]: "zoomOut",
  [ACTION_TYPES.ZOOM_RESET]: "search",
  [ACTION_TYPES.MEDIA_PLAY_PAUSE]: "play",
  [ACTION_TYPES.MEDIA_PLAY]: "play",
  [ACTION_TYPES.MEDIA_PIP]: "pip",
  [ACTION_TYPES.MEDIA_SPEED_UP]: "fastFwd",
  [ACTION_TYPES.MEDIA_SPEED_DOWN]: "rewind",
  [ACTION_TYPES.MEDIA_SPEED_RESET]: "refresh",
  [ACTION_TYPES.SPEAK_SELECTION]: "speak",
  [ACTION_TYPES.STOP_SPEAKING]: "volumeX",
  [ACTION_TYPES.COPY_URL]: "link",
  [ACTION_TYPES.COPY_TITLE]: "type",
  [ACTION_TYPES.COPY_AS_MARKDOWN]: "code",
  [ACTION_TYPES.COPY_SELECTED_TEXT]: "clipboard",
  [ACTION_TYPES.SEARCH_SELECTION]: "search",
  [ACTION_TYPES.BOOKMARK]: "bookmark",
  [ACTION_TYPES.READ_LATER]: "bookmarkPlus",
  [ACTION_TYPES.CAPTURE_SCREENSHOT]: "camera",
  [ACTION_TYPES.SAVE_PAGE_MHTML]: "save",
  [ACTION_TYPES.SHOW_NOTIFICATION]: "bell",
  [ACTION_TYPES.OPEN_BROWSER_PAGE]: "layout",
  [ACTION_TYPES.SHOW_DOWNLOADS_FOLDER]: "folder",
  [ACTION_TYPES.CLEAR_BROWSING_CACHE]: "trash",
  [ACTION_TYPES.CLEAR_SITE_DATA]: "trash",
  [ACTION_TYPES.DELETE_URL_FROM_HISTORY]: "trash",
  [ACTION_TYPES.TOGGLE_KEEP_AWAKE]: "sun",
  [ACTION_TYPES.IF_URL_MATCHES]: "branch",
  [ACTION_TYPES.IF_HAS_SELECTION]: "branch",
  [ACTION_TYPES.CONFIRM]: "help",
  [ACTION_TYPES.COPY_TEXT]: "clipboard",
  [ACTION_TYPES.RUN_CHAIN]: "link",
  [ACTION_TYPES.WAIT]: "clock",
  [ACTION_TYPES.EXECUTE_COMMAND]: "command",
  [ACTION_TYPES.CALL_EXTENSION]: "puzzle",
  [ACTION_TYPES.OPEN_SIDE_PANEL]: "sidebar",
  [ACTION_TYPES.AI_SUMMARIZE]: "sparkle",
  [ACTION_TYPES.AI_EXPLAIN]: "sparkle",
  [ACTION_TYPES.AI_TRANSLATE]: "globe",
  [ACTION_TYPES.DISCARD_CURRENT_TAB]: "moon",
  [ACTION_TYPES.DUPLICATE_TAB_TO_NEW_WINDOW]: "window",
  [ACTION_TYPES.COLLAPSE_ALL_GROUPS]: "chevUp",
  [ACTION_TYPES.EXPAND_ALL_GROUPS]: "chevDown",
  [ACTION_TYPES.CLOSE_OTHER_WINDOWS]: "xCircle",
  [ACTION_TYPES.OPEN_OPTIONS_PAGE]: "settings",
  [ACTION_TYPES.RELOAD_EXTENSION]: "refresh",
  [ACTION_TYPES.OPEN_ACTION_POPUP]: "external",
  [ACTION_TYPES.CLEAR_COOKIES]: "cookie",
  [ACTION_TYPES.CLEAR_DOWNLOADS_HISTORY]: "trash",
  [ACTION_TYPES.SPEAK_TEXT]: "speak",
  [ACTION_TYPES.TOGGLE_DESIGN_MODE]: "edit",
  [ACTION_TYPES.COPY_PAGE_HTML]: "codeDoc",
  [ACTION_TYPES.EXTRACT_FILE_LINKS]: "link",
  [ACTION_TYPES.BATCH_DOWNLOAD]: "save",
  [ACTION_TYPES.EXTRACT_ALL_LINKS]: "link",
  [ACTION_TYPES.EXTRACT_ALL_IMAGES]: "image",
  [ACTION_TYPES.TOGGLE_SITE_JAVASCRIPT]: "code",
  [ACTION_TYPES.TOGGLE_SITE_IMAGES]: "image",
  [ACTION_TYPES.TOGGLE_SITE_POPUPS]: "external",
  [ACTION_TYPES.OPEN_TOP_SITES]: "globe",
  [ACTION_TYPES.WAIT_FOR_NAVIGATION]: "clock",
  [ACTION_TYPES.COPY_ALL_TABS]: "copy",
  [ACTION_TYPES.PROMPT_INPUT]: "edit",
  [ACTION_TYPES.IF_OUTPUT_MATCHES]: "branch",
  [ACTION_TYPES.CLICK_ELEMENT]: "cursor",
  [ACTION_TYPES.FILL_INPUT]: "edit",
  [ACTION_TYPES.EXTRACT_SELECTOR]: "search",
  [ACTION_TYPES.INJECT_CSS]: "code",
  [ACTION_TYPES.UNLOCK_COPY]: "unlock",
  [ACTION_TYPES.TILE_WINDOW]: "split",
  [ACTION_TYPES.PICK_COLOR]: "eyedropper",
  [ACTION_TYPES.HIGHLIGHT_TEXT]: "highlight",
  [ACTION_TYPES.SHOW_QRCODE]: "qrcode",
  [ACTION_TYPES.OPEN_MULTIPLE_URLS]: "external",
  [ACTION_TYPES.COPY_TEXT_FRAGMENT]: "link",
  [ACTION_TYPES.COUNT_WORDS]: "type",
  [ACTION_TYPES.TOGGLE_BIONIC_READING]: "eye",
  [ACTION_TYPES.TOGGLE_AUTO_SCROLL]: "arrowDown",
  [ACTION_TYPES.MEDIA_TOGGLE_LOOP]: "refresh",
  [ACTION_TYPES.CAPTURE_VIDEO_FRAME]: "camera",
  [ACTION_TYPES.FORMAT_JSON_PAGE]: "codeDoc",
  [ACTION_TYPES.RESIZE_WINDOW]: "maximize",
  [ACTION_TYPES.INSPECT_FONT]: "type",
  [ACTION_TYPES.MEASURE_ELEMENT]: "ruler",
  [ACTION_TYPES.EXTRACT_PAGE_SEO]: "search",
  [ACTION_TYPES.TOGGLE_CINEMA_DIM]: "moon",
  [ACTION_TYPES.MEDIA_TRANSFORM]: "refresh",
  [ACTION_TYPES.SPEED_READ_RSVP]: "play",
  [ACTION_TYPES.TOGGLE_READING_RULER]: "layout",
  [ACTION_TYPES.TOGGLE_PAGE_DRAW]: "edit",
  [ACTION_TYPES.PICK_IMAGE_URL]: "image",
  [ACTION_TYPES.ZAP_ELEMENT]: "trash",
  [ACTION_TYPES.EXTRACT_EMAILS]: "clipboard",
  [ACTION_TYPES.DETECT_TECH_STACK]: "code",
  [ACTION_TYPES.EXTRACT_PAGE_SVGS]: "image",
  [ACTION_TYPES.TOGGLE_PASSWORD_VISIBILITY]: "eye",
  [ACTION_TYPES.MERGE_ALL_WINDOWS]: "window",
  [ACTION_TYPES.ENABLE_TABLE_SORT]: "sort",
};

const CATEGORY_DEFAULT_ICON = {
  execute_command: "command", flow: "branch", page_ops: "dot", tab_mgmt: "window",
  window_mgmt: "window", zoom: "search", media: "play", content: "clipboard",
  advanced: "dot", extension: "puzzle",
};

// Resolve an action type to { color, svg } for a colored icon tile
function actionVisual(type) {
  const cat = ACTION_CATEGORY_OF[type] || "advanced";
  const color = CATEGORY_COLORS[cat] || "#64748b";
  const iconKey = ACTION_ICON_KEYS[type] || CATEGORY_DEFAULT_ICON[cat] || "dot";
  return { color, svg: ICONS[iconKey] || ICONS.dot };
}

// Build a colored icon-tile element for an action type
function actionTile(type, size = "") {
  const { color, svg } = actionVisual(type);
  return `<span class="action-tile ${size}" style="background:${color}"><svg viewBox="0 0 24 24">${svg}</svg></span>`;
}

// 卡片上预览多少个动作，超出的折成「+ N more」
const PREVIEW_ACTIONS = 3;

// 「1 actions」是明显的语法错误。Chrome i18n 没有复数支持，
// 所以给单复数各留一个 key；中日韩等无复数变化的语言两个 key 写成一样即可。
function formatActionCount(n) {
  const word = n === 1 ? t("actions_count_one", "个动作") : t("actions_count", "个动作");
  return `${n} ${word}`;
}

function renderChainTimeline(actions) {
  return actions
    .slice(0, PREVIEW_ACTIONS)
    .map((action) => {
      const delay = stepDelayMs(action.delay);
      const name = (ACTION_NAMES[action.type] && ACTION_NAMES[action.type]()) || escapeHtmlAttr(action.type);
      const delayBadge =
        delay > 0
          ? `<span class="action-delay"><i class="bi bi-clock" aria-hidden="true"></i><span class="visually-hidden">${t("label_delay", "延迟")} </span>${t("label_msValue", "$1ms", String(delay))}</span>`
          : "";
      return `<div class="action-item">
                ${actionTile(action.type)}
                <span class="action-name" title="${name}">${name}</span>
                ${delayBadge}
              </div>`;
    })
    .join("");
}

const CHAIN_TEMPLATES = CHAIN_TEMPLATES_METAS;

// Initialize options page
document.addEventListener("DOMContentLoaded", async () => {
  const localeSelect = document.getElementById("localeSelect");
  const supported = new Set(Array.from(localeSelect.options, option => option.value));
  async function changeLocale(locale) {
    if (!supported.has(locale)) locale = "auto";
    localeSelect.value = locale;
    await loadLocaleMessages(locale);
    if (localeOverride !== locale) return;
    applyI18n();
    document.title = t("appTitle", document.title);
    applyTextDirection(localeOverrideMap ? locale : "auto");
    document.dispatchEvent(new Event("localechange"));
    if (actionPickerTargetChainKey) renderPickerContents();
    if (!configLoaded) return;
    renderMainView();
    if (document.getElementById("templateGalleryModal").classList.contains("show")) renderTemplateGallery();
    if (editingChainId && localeOverride === locale) renderChainEdit(editingChainId);
  }
  let { localeOverride: locale } = await chrome.storage.local.get("localeOverride");
  try {
    const legacy = localStorage.getItem("hotkey_chain_locale");
    if (legacy) {
      if (locale == null && supported.has(legacy)) {
        locale = legacy;
        await chrome.storage.local.set({ localeOverride: legacy });
      }
      localStorage.removeItem("hotkey_chain_locale");
    }
  } catch (error) {
    console.warn("Failed to migrate language preference", error);
  }
  chrome.storage.onChanged.addListener((changes, area) => {
    if (area === "local" && changes.localeOverride) void changeLocale(changes.localeOverride.newValue || "auto");
  });
  await changeLocale(locale ?? "auto");
  localeSelect.addEventListener("change", async () => {
    try {
      await chrome.storage.local.set({ localeOverride: localeSelect.value });
    } catch {
      localeSelect.value = localeOverride;
      setSaveStatus("failed");
    }
  });
  const optionsTab = await chrome.tabs.getCurrent();
  optionsTabId = optionsTab?.id ?? null;
  await loadConfig();
  showQuickStart = !!(await chrome.storage.local.get("showQuickStart")).showQuickStart;
  configLoaded = true;
  knownChainKeys = new Set(Object.keys(currentConfig.chains || {}));
  // 快捷键徽章要显示 Chrome 实际登记的值，所以渲染前先读一次
  await refreshCommandShortcuts();
  setupEventListeners();

  const preferences = document.getElementById("preferencesDialog");
  function openPreferences() {
    renderPreferences();
    preferences.showModal();
    preferences.scrollTop = 0;
  }
  document.getElementById("preferencesDropdownBtn").addEventListener("click", openPreferences);
  preferences.addEventListener("click", event => {
    if (event.target.closest(".btn-close")) preferences.close();
  }, true);
  preferences.addEventListener("change", async event => {
    const target = event.target;
    if (target.name === "actionClickBehavior") {
      currentConfig.actionClickBehavior = normalizeActionClickBehavior(target.value);
      await saveConfig({ full: true, immediate: true });
      return;
    }
    if (target.id === "dockEnabledCheck" || target.id === "dockShowLabelsCheck" || target.name === "dockEdge" || target.name === "dockMode" || target.name === "dockSize") {
      const dock = normalizeDockSettings(currentConfig.dock);
      if (target.id === "dockEnabledCheck") dock.enabled = target.checked;
      else if (target.id === "dockShowLabelsCheck") dock.showLabels = target.checked;
      else if (target.name === "dockEdge") dock.edge = target.value;
      else if (target.name === "dockMode") dock.mode = target.value;
      else if (target.name === "dockSize") dock.size = target.value;
      currentConfig.dock = normalizeDockSettings(dock);
      renderPreferences();
      await saveConfig({ full: true, immediate: true });
    }
  });
  document.getElementById("dockHiddenHostsList")?.addEventListener("click", async event => {
    const btn = event.target.closest("[data-unhide-host]");
    if (!btn) return;
    const host = btn.dataset.unhideHost;
    const dock = normalizeDockSettings(currentConfig.dock);
    dock.hiddenHosts = dock.hiddenHosts.filter((h) => h !== host);
    currentConfig.dock = dock;
    renderPreferences();
    await saveConfig({ full: true, immediate: true });
  });
  document.getElementById("defaultChainSelect").addEventListener("change", event => setDefaultChain(event.target.value));

  renderMainView();
  renderFooterVersion();

  // 支持从外部（如侧边栏）直接跳入编辑某条动作链
  try {
    const urlParams = new URLSearchParams(window.location.search);
    if (urlParams.has("preferences")) {
      openPreferences();
      history.replaceState(null, "", "options.html");
    } else if (urlParams.has("new")) {
      history.replaceState(null, "", "options.html");
      void addNewChain();
    }
    const editParam = urlParams.get("edit");
    if (editParam && currentConfig.chains && currentConfig.chains[editParam]) {
      history.replaceState(null, "", "options.html");
      setTimeout(() => {
        editChain(editParam);
      }, 150);
    }
  } catch (e) {}

  chrome.tabs.onActivated.addListener(({ tabId }) => {
    if (tabId === optionsTabId) void syncShortcutBindings();
  });

  // Chrome warns ("Blocked aria-hidden on an element because its descendant
  // retained focus") when a dialog is hidden while focus is still inside it:
  // Bootstrap sets aria-hidden at the start of the hide and only restores focus
  // once the transition ends. Move focus out at that moment instead.
  document.querySelectorAll(".modal").forEach((m) =>
    m.addEventListener("hide.bs.modal", () => {
      if (m.contains(document.activeElement)) document.activeElement.blur();
    })
  );
});

// Setup event listeners
let showQuickStart = false;
let optionsTabId = null;

function dismissQuickStart() {
  if (!showQuickStart) return;
  showQuickStart = false;
  document.getElementById("quickStart").hidden = true;
  void chrome.storage.local.remove("showQuickStart");
}

function setupEventListeners() {
  document.getElementById("dismissGuide").addEventListener("click", () => {
    dismissQuickStart();
    document.getElementById("chainSearchInput").focus();
  });
  function openGuide() {
    document.getElementById("preferencesDialog").close();
    if (batchSelection) setBatchMode(false);
    showQuickStart = true;
    clearLibraryFilters();
    document.getElementById("createExample").focus();
  }
  document.getElementById("openGuide").onclick = openGuide;
  chrome.runtime.onMessage.addListener((request, _sender, sendResponse) => {
    if (request.action === "showQuickStart" && !document.hidden && !editingChainId &&
        !document.querySelector("dialog[open], .modal.show")) openGuide();
    if (request.action === "startNewChain" || request.action === "openChainEditor") {
      if (request.tabId != null && optionsTabId != null && request.tabId !== optionsTabId) return;
      document.querySelectorAll("dialog[open]").forEach(d => d.close());
      document.querySelectorAll(".modal.show").forEach(m => bootstrap.Modal.getInstance(m)?.hide());
      if (batchSelection) setBatchMode(false);
      if (request.action === "openChainEditor") {
        if (!request.chainKey || !currentConfig.chains?.[request.chainKey]) return;
        editChain(request.chainKey);
      } else {
        void addNewChain();
      }
      sendResponse({ handled: true });
    }
  });
  document.getElementById("createExample").addEventListener("click", async event => {
    const button = event.currentTarget;
    button.disabled = true;
    try {
      await addNewChain({
        name: t("guide_example", "Back to top and zoom in"),
        actions: [{ type: "scroll_to_top", delay: 0 }, { type: "zoom_in", delay: 200 }],
      });
    } finally {
      button.disabled = false;
    }
  });
  document.getElementById("firstStep").addEventListener("click", event => {
    const button = event.target.closest("[data-first-action]");
    if (button) addActionToChain(editingChainId, button.dataset.firstAction);
  });

  document.getElementById("addChainBtn").onclick = document.getElementById("emptyAddBtn").onclick = () => addNewChain();
  document.getElementById("resetMainSearchBtn").onclick = clearLibraryFilters;

  setupLibraryControls();
  setupBatchControls();
  setupMoveControls();
  // Main workspace search filter + "/" shortcut
  const chainSearchInput = document.getElementById("chainSearchInput");
  chainSearchInput?.addEventListener("input", filterMainView);
  chainSearchInput?.addEventListener("keydown", (e) => {
    if (!isPlainKey(e)) return;
    if (e.key === "ArrowDown" || e.key === "ArrowUp") {
      e.preventDefault();
      chainGrid.expand();
      focusChainControl(e.key === "ArrowDown" ? chainsContainer.firstElementChild : chainsContainer.lastElementChild);
    }
  });
  document.addEventListener("keydown", (e) => {
    if (!isPlainKey(e)) return;
    if (e.key !== "/" && e.key !== "Escape") return;
    if (document.querySelector(".modal.show, dialog[open]") || document.body.classList.contains("modal-open")) return;
    if (e.key === "Escape" && e.target === chainSearchInput && chainSearchInput.value) return;
    if (batchSelection && e.key === "Escape" && !e.repeat && !e.target.matches("select")) {
      e.preventDefault();
      setBatchMode(false);
      return;
    }
    if (document.body.classList.contains("editing")) {
      if (e.key === "Escape" && !e.repeat && !e.target.matches("select, input[type=search]")) {
        e.preventDefault();
        document.getElementById("backBtn").click();
      }
      return;
    }
    if (e.key !== "/") return;
    const active = document.activeElement;
    if (active && (active.matches("input, textarea, select") || active.isContentEditable)) return;
    if (chainSearchInput) {
      e.preventDefault();
      chainSearchInput.focus();
      chainSearchInput.select();
    }
  });

  // Template gallery category filters
  const categoryFilters = document.getElementById("templateCategoryFilters");
  if (categoryFilters) {
    categoryFilters.addEventListener("click", (e) => {
      const btn = e.target.closest(".category-filter-btn");
      if (btn && btn.dataset.category) {
        currentTemplateCategory = btn.dataset.category;
        renderTemplateGallery();
        categoryFilters.querySelector(".active").focus();
      }
    });
  }

  document.getElementById("templateCategorySelect").addEventListener("change", (event) => {
    currentTemplateCategory = event.target.value;
    renderTemplateGallery();
  });

  const searchInput = document.getElementById("templateSearchInput");
  const gallery = document.getElementById("templateGalleryModal");
  gallery.addEventListener("show.bs.modal", renderTemplateGallery);
  gallery.addEventListener("shown.bs.modal", () => searchInput.focus());
  if (searchInput) {
    searchInput.addEventListener("input", (e) => {
      templateSearchQuery = e.target.value;
      renderTemplateGallery();
    });
  }

  // Template search reset button
  const resetBtn = document.getElementById("templateSearchResetBtn");
  if (resetBtn) {
    resetBtn.addEventListener("click", () => {
      if (searchInput) searchInput.value = "";
      templateSearchQuery = "";
      currentTemplateCategory = "all";
      renderTemplateGallery();
      searchInput.focus();
    });
  }

  // Template cards container click
  const cardsContainer = document.getElementById("templateCardsContainer");
  if (cardsContainer) {
    cardsContainer.addEventListener("click", async (event) => {
      const button = event.target.closest("button[data-template-key]");
      if (!button) {
        event.target.closest(".template-card")?.querySelector(".template-customize-btn")?.focus();
        return;
      }
      const key = button.dataset.templateKey;
      button.disabled = true;
      try {
        if (button.matches(".template-run-btn")) await runTemplateFromGallery(key);
        else await addChainFromTemplate(key, button.matches(".template-customize-btn"));
      } finally {
        button.disabled = false;
      }
    });
  }

  const actionSearchInput = document.getElementById("actionPickerSearchInput");
  const actionListContainer = document.getElementById("actionPickerListContainer");
  document.getElementById("actionPickerCategorySelect").onchange = renderActionPickerList;
  const addStep = () => openActionPicker(editingChainId);
  document.getElementById("addActionBtn").onclick = addStep;
  document.getElementById("addActionBottomBtn").onclick = addStep;
  document.getElementById("actionPickerResetBtn").addEventListener("click", () => {
    resetActionPicker();
    actionSearchInput.focus();
  });
  const pickerModal = document.getElementById("actionPickerModal");
  pickerModal.querySelector(".btn-close").onclick = () => pickerModal.close();
  actionSearchInput.addEventListener("input", renderActionPickerList);
  actionSearchInput.addEventListener("keydown", (event) => {
    if (!isPlainKey(event)) return;
    if (event.key === "ArrowDown") {
      event.preventDefault();
      actionListContainer.firstElementChild?.focus();
    } else if (event.key === "Enter" && !event.repeat &&
        (actionListContainer.childElementCount === 1 || actionListContainer.dataset.exact === "true")) {
      event.preventDefault();
      actionListContainer.firstElementChild.click();
    }
  });

  const selectPickerAction = async (actionType) => {
    const key = actionPickerTargetChainKey;
    const index = actionPickerReplaceIndex;
    if (!key) return;
    pickerModal.close();
    await addActionToChain(key, actionType, index);
  };
  actionListContainer.addEventListener("click", (event) => {
    const item = event.target.closest(".action-picker-item");
    if (item) selectPickerAction(item.dataset.actionType);
  });

  actionListContainer.addEventListener("keydown", (event) => {
    if (!isPlainKey(event) || !event.key.startsWith("Arrow")) return;
    const items = actionListContainer.children;
    const index = Array.prototype.indexOf.call(items, event.target);
    if (index < 0) return;
    event.preventDefault();
    const style = getComputedStyle(actionListContainer);
    const columns = style.gridTemplateColumns.split(" ").length;
    const forward = style.direction === "rtl" ? -1 : 1;
    const delta = { ArrowRight: forward, ArrowLeft: -forward, ArrowDown: columns, ArrowUp: -columns };
    if (event.key === "ArrowUp" && index < columns) actionSearchInput.focus();
    else items[index + delta[event.key]]?.focus();
  });
  pickerModal.addEventListener("close", () => {
    actionPickerTargetChainKey = null;
    actionPickerReplaceIndex = null;
  });

  document.getElementById("runHistoryBtn").onclick = openRunHistoryModal;
  document.getElementById("clearRunHistoryBtn").onclick = async () => {
    if (!confirm(t("history_confirmClear", "Clear all run history, including entries hidden by filters?"))) return;
    const result = await chrome.runtime.sendMessage({ action: "clearRunHistory" }).catch(() => null);
    if (!result?.success) showMessage(t("transfer_failed", "Please try again."), true);
  };
  document.getElementById("runHistoryList")?.addEventListener("click", (e) => {
    if (e.target.closest(".history-downloads")) return openChromeDownloads();
    const rerunBtn = e.target.closest(".history-rerun-btn");
    if (!rerunBtn || rerunBtn.hidden) return;
    bootstrap.Modal.getInstance(document.getElementById("runHistoryModal"))?.hide();
    const { templateKey, chainKey } = rerunBtn.dataset;
    if (templateKey) runTemplateFromGallery(templateKey);
    else executeChain(chainKey);
  });

  document.getElementById("restoreDefaultsBtn").onclick = document.getElementById("emptyRestoreBtn").onclick = restoreDefaults;

  document.getElementById("shortcutsBtn").addEventListener("click", () => openShortcutSettings());

  // Open side panel
  document.getElementById("sidePanelBtn")?.addEventListener("click", async () => {
    try {
      await openCurrentSidePanel();
    } catch (error) {
      showMessage(error.message || t("toast_executeFailed", "Execution failed"), true);
    }
  });

  const checkAiStatusBtn = document.getElementById("checkAiStatusBtn");
  const report = document.getElementById("aiReport");
  function showAiReport(summary, details) {
    report.querySelector("summary").textContent = summary;
    report.querySelector("pre").textContent = details;
    report.hidden = false;
    report.scrollIntoView({ block: "nearest" });
  }
  const resetReport = () => {
    report.hidden = true;
    report.open = false;
  };
  document.addEventListener("localechange", resetReport);
  document.getElementById("preferencesDialog").addEventListener("close", resetReport);
  checkAiStatusBtn.addEventListener("click", async () => {
    if (checkAiStatusBtn.ariaBusy === "true") return;
    checkAiStatusBtn.ariaBusy = "true";
    const locale = localeOverride;
    try {
      const [local, probe] = await Promise.all([
        readAiAvailability(),
        chrome.runtime.sendMessage({ action: "probeAiContexts" }),
      ]);
      if (!report.closest("dialog").open || locale !== localeOverride) return;
      if (!probe || probe.error) throw new Error(probe?.error || t("transfer_failed", "Please try again."));
      const contexts = { "extension page": local, "service worker": probe.sw, "page isolated": probe.isolated, "page main": probe.main };
      const state = normalizeAiAvailability(probe.sw ?? probe.isolated ?? probe.main);
      const details = [
        ...Object.entries(contexts).map(([name, value]) => `${name} · ${value ?? "(no API)"}`),
        `probed tab · ${probe.tabUrl || "(none)"}`,
        `${t("ai_diag_language", "AI output language")} · ${probe.aiLanguage} [${probe.aiLanguageSource}]`,
        `interface · ${probe.interfaceOverride} / browser · ${probe.browserUiLanguage}`,
      ].join("\n");
      if (state === "ready") showAiReport(t("ai_statusReady"), details);
      else if (state === "downloading") showAiReport(t("ai_modelDownloading"), details);
      else if (state === "downloadable") showAiReport(t("ai_modelDownloadable"), details);
      else showAiReport(t("ai_modelUnavailable"), `${t("ai_statusGuide")}\n\n${details}`);
    } catch (error) {
      showAiReport(t("label_error"), error.message);
    } finally {
      checkAiStatusBtn.ariaBusy = "false";
    }
  });

  // Back button in edit view
  document.getElementById("backBtn").addEventListener("click", (event) => {
    const key = editingChainId;
    showMainView();
    if (event.detail === 0) {
      chainGrid.expand();
      const card = chainsContainer.querySelector(`.chain-card[data-chain-key="${CSS.escape(key)}"]`);
      if (card) focusChainControl(card, true);
      else chainSearchInput.focus();
    }
  });

  // Event delegation for main chain grid
  const chainsContainer = document.getElementById("chains-container");
  if (chainsContainer) {
    chainsContainer.addEventListener("keydown", (e) => {
      if (!isPlainKey(e)) return;
      const card = e.target.closest(".chain-card");
      if (!card) return;
      if (e.repeat && e.key === "Enter") {
        e.preventDefault();
        return;
      }
      const edit = e.target.matches(".edit-chain-btn");
      switch (e.key) {
        case "Escape":
          if (!e.repeat) chainSearchInput.focus();
          break;
        case "ArrowUp":
          if (card.previousElementSibling) focusChainControl(card.previousElementSibling, edit);
          else chainSearchInput.focus();
          break;
        case "ArrowDown":
          focusChainControl(card.nextElementSibling, edit);
          break;
        case "Home":
          chainGrid.expand();
          focusChainControl(chainsContainer.firstElementChild, edit);
          break;
        case "End":
          chainGrid.expand();
          focusChainControl(chainsContainer.lastElementChild, edit);
          break;
        case "ArrowRight":
        case "ArrowLeft":
          focusChainControl(card, (e.key === "ArrowRight") !== (getComputedStyle(card).direction === "rtl"));
          break;
        default: return;
      }
      e.preventDefault();
    });

    chainsContainer.addEventListener("click", (e) => {
      if (batchSelection) return;
      const group = e.target.closest(".group-chip");
      if (group) {
        const select = document.getElementById("groupFilter");
        select.value = ":" + group.querySelector("bdi").textContent;
        filterMainView();
        select.focus();
        return;
      }
      const executeBtn = e.target.closest(".execute-btn");
      if (executeBtn) {
        const chainKey = executeBtn.dataset.chainKey;
        executeChain(chainKey);
        return;
      }

      const editBtn = e.target.closest(".edit-chain-btn");
      if (editBtn) {
        const chainKey = editBtn.dataset.chainKey;
        editChain(chainKey);
        return;
      }

      const duplicateBtn = e.target.closest(".duplicate-chain-btn");
      if (duplicateBtn) {
        duplicateChains([duplicateBtn.dataset.chainKey], duplicateBtn);
        return;
      }

      const deleteBtn = e.target.closest(".delete-chain-btn");
      if (deleteBtn) {
        deleteChains([deleteBtn.dataset.chainKey]);
        return;
      }

      const setDefaultBtn = e.target.closest(".set-default-btn");
      if (setDefaultBtn) {
        const chainKey = setDefaultBtn.dataset.chainKey;
        setDefaultChain(chainKey);
        return;
      }

      // 固定到右键菜单。勾选与否完全由用户决定 —— 菜单项有 Chrome 上限，
      // 默认全放会让最老的链被挤掉且无人察觉。
      const pinMenuBtn = e.target.closest(".pin-menu-btn");
      if (pinMenuBtn) {
        const chainKey = pinMenuBtn.dataset.chainKey;
        if (currentConfig.chains[chainKey]) {
          currentConfig.chains[chainKey].pinToMenu = !currentConfig.chains[chainKey].pinToMenu;
          saveConfig({ full: true, immediate: true });
          renderMainView();
        }
        return;
      }

      const pinDockBtn = e.target.closest(".pin-dock-btn");
      if (pinDockBtn) {
        const chainKey = pinDockBtn.dataset.chainKey;
        const chain = currentConfig.chains[chainKey];
        if (chain) {
          setDockPin(chain, !chain.pinToDock);
          renderMainView();
        }
        return;
      }

      const workflowChip = e.target.closest(".workflow-chip");
      if (workflowChip && workflowChip.dataset.workflowTarget) {
        editChain(workflowChip.dataset.workflowTarget);
        return;
      }

      // Click-to-edit on the card title or timeline body (ignoring explicit controls)
      if (!e.target.closest("button, a, .drag-handle, .workflow-chip")) {
        const hitTitleOrBody = e.target.closest(".chain-title, .chain-actions");
        const card = e.target.closest(".chain-card");
        if (hitTitleOrBody && card?.dataset.chainKey) {
          editChain(card.dataset.chainKey);
        }
      }
    });
  }

  for (const { id, key } of WORKFLOW_FIELDS) {
    document.getElementById(id).addEventListener("change", (event) => {
      const chain = currentConfig.chains[editingChainId];
      chain[key] = event.target.value || undefined;
      renderWorkflowMiniPipeline(editingChainId);
      saveConfig();
    });
  }

  document.getElementById("chainPassOutputCheck").addEventListener("change", (event) => {
    currentConfig.chains[editingChainId].passOutput = event.target.checked;
    saveConfig();
  });

  document.getElementById("workflowMiniPipeline").addEventListener("click", (event) => {
    const target = event.target.closest("[data-goto-chain]");
    if (!target) return;
    editChain(target.dataset.gotoChain);
  });

  // 点击其他地方关闭菜单（保留以防其他地方需要）
  document.addEventListener("click", () => {
    document.querySelectorAll(".chain-menu-dropdown.show").forEach((menu) => {
      menu.classList.remove("show");
    });
  });

  // Event delegation for edit config area
  const chainEditConfigEl = document.getElementById("chainEditConfig");
  if (window.Sortable) new Sortable(chainEditConfigEl, {
    ...SORTABLE_OPTIONS,
    onEnd: ({ item, oldIndex, newIndex }) => {
      if (item.dataset.chainKey === editingChainId && oldIndex !== newIndex) {
        moveAction(editingChainId, oldIndex, newIndex - oldIndex);
      }
    },
  });

  chainEditConfigEl.addEventListener("click", (e) => {
    const step = e.target.closest(".action-config");
    if (!step) return;
    const { chainKey, actionIndex } = step.dataset;
    const index = Number(actionIndex);
    if (e.target.closest(".edit-tile-btn")) return openActionPicker(chainKey, index);
    if (e.target.closest(".move-action-up-btn")) return moveAction(chainKey, index, -1);
    if (e.target.closest(".move-action-down-btn")) return moveAction(chainKey, index, 1);
    if (e.target.closest(".duplicate-action-btn")) return duplicateAction(chainKey, index);
    if (e.target.closest(".remove-action-btn")) return removeAction(chainKey, index);

    const continueBtn = e.target.closest(".continue-on-error-btn");
    if (continueBtn) {
      const act = currentConfig.chains[chainKey]?.actions[index];
      if (act) {
        if (act.continueOnError) delete act.continueOnError;
        else act.continueOnError = true;
        const on = !!act.continueOnError;
        continueBtn.classList.toggle("active", on);
        continueBtn.setAttribute("aria-pressed", on ? "true" : "false");
        saveConfig();
      }
      return;
    }

    const varChip = e.target.closest(".var-chip");
    if (varChip) {
      const targetField = varChip.closest(".var-field-group")?.querySelector("input[type='text'], textarea");
      const token = varChip.dataset.var || "";
      if (targetField && token) {
        targetField.setRangeText(token, targetField.selectionStart, targetField.selectionEnd, "end");
        targetField.focus();
        targetField.dispatchEvent(new Event("input", { bubbles: true }));
      }
      return;
    }

    const actionPresetChip = e.target.closest(".action-preset-chip");
    if (actionPresetChip) {
      const group = actionPresetChip.closest(".preset-field-group");
      if (group?.dataset.presetType === ACTION_TYPES.RESIZE_WINDOW) {
        const [width, height] = actionPresetChip.dataset.presetValue.split("×").map(Number);
        group.querySelector('[data-param="width"]').valueAsNumber = width;
        group.querySelector('[data-param="height"]').valueAsNumber = height;
        Object.assign(currentConfig.chains[chainKey].actions[index], { width, height });
        syncActionPresetChips(group, actionPresetChip.dataset.presetValue);
        saveConfig();
        return;
      }
      const actionType = group?.dataset.presetType;
      const presetConfig = ACTION_VALUE_PRESETS[actionType];
      const targetField = presetConfig ? group.querySelector(`[data-param="${presetConfig.param}"]`) : null;
      const presetValue = actionPresetChip.dataset.presetValue ?? "";
      if (targetField && presetValue) {
        targetField.value = presetValue;
        targetField.focus();
        targetField.dispatchEvent(new Event("input", { bubbles: true }));
      }
      return;
    }

    const pickBtn = e.target.closest(".pick-element-btn");
    if (pickBtn) {
      pickElementForAction(chainKey, index, pickBtn);
      return;
    }

    if (e.target.closest(".refresh-extensions-btn, .refresh-commands-btn")) {
      void initializeExtensionSelectors(step, true);
    }
  });

  chainEditConfigEl.addEventListener("change", ({ target }) => {
    if (!target.matches("input, select")) return;
    const { chainKey, actionIndex } = target.closest(".action-config").dataset;
    const index = Number(actionIndex);
    if (target.type === "number" && target.dataset.param) {
      target.value = currentConfig.chains[chainKey].actions[index][target.dataset.param];
    } else if (target.matches(".extension-selector")) handleExtensionSelection(chainKey, index, target);
    else if (target.matches(".command-selector")) handleCommandSelection(chainKey, index, target.value);
    else if (target.matches(".extension-action-selector")) handleExtensionActionSelection(chainKey, index, target.value);
  });

  chainEditConfigEl.addEventListener("input", ({ target }) => {
    const field = target.dataset.param;
    if (!field) return;
    const { chainKey, actionIndex } = target.closest(".action-config").dataset;
    const action = currentConfig.chains[chainKey].actions[actionIndex];
    if (target.type === "checkbox") {
      if (!target.checked && (field === "noCopy" || field === "openCurrentUrl" || field === "stripTracking" || field === "fullPage")) delete action[field];
      else action[field] = target.checked;
    } else if (target.type === "number") {
      action[field] = actionNumber(field, target.valueAsNumber);
      if (field === "delay") target.closest(".action-delay-group").classList.toggle("has-delay", action.delay > 0);
    } else if (field === "message") {
      try {
        action.message = target.value ? JSON.parse(target.value) : {};
      } catch {
        action.message = target.value;
      }
    } else if (field === "extensionId") {
      action.extensionId = target.value.trim();
    } else if (field === "elseChainKey" && !target.value) {
      delete action.elseChainKey;
    } else {
      action[field] = target.value;
    }
    if (field === "width" || field === "height") {
      const { width, height } = windowSize(action);
      syncActionPresetChips(target.closest(".preset-field-group"), width + "×" + height);
    } else if (target.matches(".preset-target-input")) {
      syncActionPresetChips(target.closest(".preset-field-group"), target.value);
    }
    saveConfig();
  });

  // Event listeners for new edit form fields
  const chainNameInput = document.getElementById("chainNameInput");
  if (chainNameInput) {
    chainNameInput.addEventListener("input", (e) => {
      if (editingChainId) {
        updateChainName(editingChainId, e.target.value);
      }
    });
  }

  const chainDescInput = document.getElementById("chainDescInput");
  if (chainDescInput) {
    chainDescInput.addEventListener("input", (e) => {
      if (editingChainId) {
        updateChainDescription(editingChainId, e.target.value);
      }
    });
  }

  const setAsDefaultCheck = document.getElementById("setAsDefaultCheck");
  if (setAsDefaultCheck) {
    setAsDefaultCheck.addEventListener("change", (e) => {
      if (editingChainId && e.target.checked) {
        setDefaultChain(editingChainId);
      }
    });
  }

  const testChainBtn = document.getElementById("testChainBtn");
  if (testChainBtn) {
    testChainBtn.addEventListener("click", () => {
      if (editingChainId) {
        executeChain(editingChainId);
      }
    });
  }

  for (const { id, key } of TIMER_FIELDS) {
    const input = document.getElementById(id);
    input.addEventListener("input", () => {
      const chain = currentConfig.chains[editingChainId];
      if (!chain || !input.reportValidity()) return;
      chain[key] = input.valueAsNumber || 0;
      updateTriggerSummary(chain);
      saveConfig();
    });
    input.addEventListener("blur", () => {
      const chain = currentConfig.chains[editingChainId];
      if (chain) input.value = chain[key] || 0;
    });
  }
  document.getElementById("chainAutoRunInput").addEventListener("input", (event) => {
    const chain = currentConfig.chains[editingChainId];
    chain.autoRunPatterns = event.target.value;
    updateTriggerSummary(chain);
    saveConfig();
  });
  document.getElementById("triggerTestUrl").addEventListener("input", updateTriggerTest);

  // Chain icon picker & quick access controls in editor
  const iconBtn = document.getElementById("chainIconBtn");
  const iconPicker = document.getElementById("chainIconPicker");
  const iconGrid = document.getElementById("chainIconGrid");
  const iconCustomInput = document.getElementById("chainIconCustomInput");
  const iconClearBtn = document.getElementById("chainIconClearBtn");
  if (iconGrid && typeof CHAIN_ICON_PRESETS !== "undefined") {
    iconGrid.innerHTML = CHAIN_ICON_PRESETS.map(
      (emoji) => `<button type="button" class="chain-icon-option" data-icon="${escapeHtmlAttr(emoji)}" aria-pressed="false">${escapeHtmlAttr(emoji)}</button>`
    ).join("");
    iconGrid.addEventListener("click", (e) => {
      const btn = e.target.closest(".chain-icon-option");
      if (!btn || !editingChainId) return;
      applyEditingChainIcon(btn.dataset.icon);
      iconPicker.hidden = true;
      iconBtn.setAttribute("aria-expanded", "false");
    });
  }
  iconBtn?.addEventListener("click", () => {
    const nextOpen = iconPicker.hidden;
    iconPicker.hidden = !nextOpen;
    iconBtn.setAttribute("aria-expanded", String(nextOpen));
  });
  iconCustomInput?.addEventListener("input", () => {
    if (!editingChainId) return;
    applyEditingChainIcon(iconCustomInput.value, false);
  });
  iconClearBtn?.addEventListener("click", () => {
    if (!editingChainId) return;
    applyEditingChainIcon("");
    iconPicker.hidden = true;
    iconBtn.setAttribute("aria-expanded", "false");
  });

  document.getElementById("chainPinMenuCheck")?.addEventListener("change", (e) => {
    const chain = currentConfig.chains[editingChainId];
    if (!chain) return;
    chain.pinToMenu = e.target.checked;
    updateQuickAccessUI(chain);
    saveConfig();
  });
  document.getElementById("chainPinDockCheck")?.addEventListener("change", (e) => {
    const chain = currentConfig.chains[editingChainId];
    if (!chain) return;
    setDockPin(chain, e.target.checked);
    updateQuickAccessUI(chain);
  });
  document.getElementById("chainDockMatchOnlyCheck")?.addEventListener("change", (e) => {
    const chain = currentConfig.chains[editingChainId];
    if (!chain) return;
    if (e.target.checked) chain.dockMatchOnly = true;
    else delete chain.dockMatchOnly;
    updateQuickAccessUI(chain);
    saveConfig();
  });
  document.getElementById("addBookmarkBarBtn")?.addEventListener("click", async (e) => {
    if (!editingChainId) return;
    const btn = e.currentTarget;
    btn.disabled = true;
    try {
      if (saveConfigDirty) await flushSaveConfig();
      const res = await chrome.runtime.sendMessage({ action: "addBookmarkButton", chainKey: editingChainId });
      if (res?.success) {
        showMessage(
          res.updated
            ? t("quickAccess_bookmarkUpdated", "已更新书签栏按钮：$1", res.title)
            : t("quickAccess_bookmarkAdded", "已添加到书签栏：$1", res.title)
        );
      } else {
        showMessage(res?.error || t("transfer_failed", "Please try again."), true);
      }
    } catch {
      showMessage(t("transfer_failed", "Please try again."), true);
    } finally {
      btn.disabled = false;
    }
  });
}

function applyEditingChainIcon(rawValue, syncInput = true) {
  const chain = currentConfig.chains[editingChainId];
  if (!chain) return;
  const icon = sanitizeChainIcon(rawValue);
  if (icon) chain.icon = icon;
  else delete chain.icon;
  renderChainIconPickerState(chain, syncInput);
  saveConfig();
}

function renderChainIconPickerState(chain, syncInput = true) {
  const preview = document.getElementById("chainIconPreview");
  const customInput = document.getElementById("chainIconCustomInput");
  const icon = sanitizeChainIcon(chain?.icon);
  const fallback = defaultEmojiForCategory(chainCategoryOf((chain?.actions || [])[0]?.type));
  if (preview) preview.textContent = icon || fallback;
  if (syncInput && customInput) customInput.value = icon;
  for (const btn of document.querySelectorAll("#chainIconGrid .chain-icon-option")) {
    btn.setAttribute("aria-pressed", String(btn.dataset.icon === icon));
  }
}

function setDockPin(chain, pinned) {
  if (pinned) chain.pinToDock = true;
  else delete chain.pinToDock;
  const dock = normalizeDockSettings(currentConfig.dock);
  const enable = pinned && !dock.enabled;
  if (enable) {
    currentConfig.dock = { ...dock, enabled: true };
    showMessage(t("dock_autoEnabledToast", "已自动开启网页悬浮快捷栏，可在设置中调整位置或关闭"));
  }
  saveConfig({ full: enable || !editingChainId, immediate: true });
}

function updateQuickAccessUI(chain) {
  const pinMenuCheck = document.getElementById("chainPinMenuCheck");
  const pinDockCheck = document.getElementById("chainPinDockCheck");
  const matchWrap = document.getElementById("chainDockMatchWrap");
  const matchCheck = document.getElementById("chainDockMatchOnlyCheck");
  const badge = document.getElementById("quickAccessSummaryBadge");
  if (pinMenuCheck) pinMenuCheck.checked = !!chain.pinToMenu;
  if (pinDockCheck) pinDockCheck.checked = !!chain.pinToDock;
  if (matchWrap) matchWrap.hidden = !chain.pinToDock;
  if (matchCheck) matchCheck.checked = !!chain.dockMatchOnly;
  if (badge) {
    const parts = [];
    if (chain.pinToMenu) parts.push(t("quick_pinned", "已固定"));
    if (chain.pinToDock) parts.push(t("dock_filterPinned", "悬浮栏"));
    badge.textContent = parts.join(" · ") || t("trigger_off", "关闭");
    badge.classList.toggle("inactive", !parts.length);
  }
  return !!(chain.pinToMenu || chain.pinToDock);
}

function updateTriggerTest() {
  const patterns = document.getElementById("chainAutoRunInput").value.trim();
  document.getElementById("triggerTester").hidden = !patterns;
  const result = document.getElementById("triggerTestResult");
  const address = document.getElementById("triggerTestUrl").value.trim();
  if (!address || !patterns) {
    result.textContent = "";
    result.classList.remove("matched");
    return;
  }
  const url = URL.canParse(address) ? new URL(address) : null;
  const match = !!url && ["http:", "https:"].includes(url.protocol) && urlMatchesAny(url.href, patterns);
  result.classList.toggle("matched", match);
  result.textContent = match ? t("trigger_match", "匹配") : t("trigger_noMatch", "不匹配");
}

// Show main view
function showMainView() {
  document.getElementById("main-view").style.display = "block";
  document.getElementById("edit-view").style.display = "none";

  // 重新渲染主页面以显示最新的动作信息
  renderMainView();

  // 清除编辑状态
  if (saveConfigDirty) void flushSaveConfig();
  editingChainId = null;
  document.body.classList.remove("editing");
}

// Show edit view
function showEditView() {
  if (batchSelection) setBatchMode(false);
  document.getElementById("main-view").style.display = "none";
  document.getElementById("edit-view").style.display = "block";
  // The masthead belongs to the list; the editor needs its own header's room.
  document.body.classList.add("editing");
  setSaveStatus("idle");
}

// Edit chain function
// The default chain is required. A checkbox that can be visually unchecked but
// keeps writing defaultChain leaves the user with a state the UI does not honor.
function syncDefaultCheckboxState() {
  const box = document.getElementById("setAsDefaultCheck");
  if (!box) return;
  const isDefault = !!editingChainId && currentConfig.defaultChain === editingChainId;
  box.checked = isDefault;
  box.disabled = isDefault;
  if (isDefault) box.setAttribute("title", t("tooltip_defaultChain", "默认动作链"));
  else box.removeAttribute("title");
}

function updateTriggerSummary(chain) {
  const parts = [];
  for (const { id, key } of TIMER_FIELDS) {
    const field = document.getElementById(id).closest(".timer-field");
    const value = Number(chain[key]) || 0;
    if (value > 0) parts.push(`${value} ${field.querySelector(".input-group-text").textContent}`);
  }
  if (String(chain.autoRunPatterns || "").trim()) parts.push("URL");

  const badge = document.getElementById("triggersSummaryBadge");
  badge.textContent = parts.join(" · ") || t("trigger_off", "关闭");
  badge.classList.toggle("inactive", !parts.length);
  updateTriggerTest();
  return parts.length > 0;
}

function editChain(chainKey) {
  const chain = currentConfig.chains[chainKey];
  if (!chain) return;
  showEditView();
  editingChainId = chainKey;
  updateEditTitle(chainKey);

  // Fill in the form fields
  const chainNameInput = document.getElementById("chainNameInput");
  const chainDescInput = document.getElementById("chainDescInput");

  if (chainNameInput) chainNameInput.value = chain.name || "";
  if (chainDescInput) chainDescInput.value = chain.description || "";
  document.getElementById("chainGroupInput").value = chainGroupName(chain);
  syncDefaultCheckboxState();
  renderChainIconPickerState(chain);
  const iconPicker = document.getElementById("chainIconPicker");
  const iconBtn = document.getElementById("chainIconBtn");
  if (iconPicker) iconPicker.hidden = true;
  if (iconBtn) iconBtn.setAttribute("aria-expanded", "false");
  const qaDisclosure = document.getElementById("quickAccessDisclosure");
  if (qaDisclosure) qaDisclosure.open = updateQuickAccessUI(chain);

  document.getElementById("chainAutoRunInput").value = chain.autoRunPatterns || "";
  document.getElementById("triggerTestUrl").value = "";
  for (const { id, key } of TIMER_FIELDS) {
    document.getElementById(id).value = chain[key] > 0 ? chain[key] : 0;
  }
  document.getElementById("triggersDisclosure").open = updateTriggerSummary(chain);

  for (const { id, key } of WORKFLOW_FIELDS) {
    fillChainSelect(document.getElementById(id), chainKey, chain[key]);
  }
  document.getElementById("chainPassOutputCheck").checked = chain.passOutput !== false;
  document.getElementById("workflowDisclosure").open = !!(chain.nextChainKey || chain.fallbackChainKey);
  renderWorkflowMiniPipeline(chainKey);
  renderChainEdit(chainKey);
  chainNameInput.focus({ preventScroll: true });
  window.scrollTo({ top: 0, behavior: "instant" });
}

function fillChainSelect(select, currentKey, selected) {
  select.options.length = 1;
  getOrderedKeys().forEach((key, index) => {
    if (key === currentKey) return;
    const name = chainDisplayNameWith(currentConfig.chains[key], key, index, t);
    select.add(new Option(name, key, false, key === selected));
  });
  if (selected && select.value !== selected) {
    const label = selected === currentKey ? t("workflow_cycle", "Workflow cycle detected")
      : t("launcher_notFound", "Action chain not found");
    const invalid = new Option(label, selected, false, true);
    invalid.disabled = true;
    select.add(invalid);
  }
}

function workflowPath(chainKey, firstKey) {
  const keys = [];
  const seen = new Set([chainKey]);
  let key = firstKey;
  while (key && Object.hasOwn(currentConfig.chains, key)) {
    if (seen.has(key)) return { keys, cycle: true };
    seen.add(key);
    keys.push(key);
    key = currentConfig.chains[key].nextChainKey;
  }
  return { keys, cycle: false };
}

function renderWorkflowMiniPipeline(chainKey) {
  const chain = currentConfig.chains[chainKey];
  const order = getOrderedKeys();
  const incoming = order.filter((key) => key !== chainKey && currentConfig.chains[key].nextChainKey === chainKey);
  const next = workflowPath(chainKey, chain.nextChainKey);
  const fallback = workflowPath(chainKey, chain.fallbackChainKey);
  const badge = document.getElementById("workflowSummaryBadge");
  const labels = [];
  if (next.keys.length) labels.push(t("workflow_pipeline_active", "执行顺序（$1 条链）", String(next.keys.length + 1)));
  if (fallback.keys.length) labels.push(t("workflow_fallback_label", "出错备用"));
  badge.textContent = labels.join(" · ") || t("workflow_pipeline_single", "未设置后续动作链");
  badge.classList.toggle("inactive", !labels.length);
  const passOutput = document.getElementById("chainPassOutputCheck");
  passOutput.disabled = !next.keys.length;
  passOutput.parentElement.hidden = passOutput.disabled;

  const preview = document.getElementById("workflowMiniPipeline");
  preview.hidden = !incoming.length && !labels.length && !next.cycle && !fallback.cycle;

  const arrow = '<i class="bi bi-arrow-right workflow-pipeline-arrow" aria-hidden="true"></i>';
  const node = (key, kind) => {
    const hint = kind === "incoming" ? t("workflow_step_incoming", "上一环节：点击跳转编辑") : t("workflow_step_next", "后续环节：点击跳转编辑");
    return `<button type="button" class="workflow-pipeline-node ${kind}" data-goto-chain="${escapeHtmlAttr(key)}" title="${escapeHtmlAttr(hint)}">${escapeHtmlAttr(displayNameOf(key, order))}</button>`;
  };
  const path = (route, kind, label) => {
    if (!route.keys.length && !route.cycle) return "";
    return `<div class="workflow-pipeline-flow">
      <span class="workflow-path-label">${escapeHtmlAttr(label)}</span>
      ${route.keys.map((key) => arrow + node(key, kind)).join("")}
      ${route.cycle ? `<span class="workflow-warning"><i class="bi bi-exclamation-triangle"></i> ${t("workflow_cycle", "检测到循环，重复的链不会再次执行。")}</span>` : ""}
    </div>`;
  };
  preview.innerHTML = `
    ${incoming.length ? `<div class="workflow-pipeline-flow">
      ${incoming.map((key) => node(key, "incoming")).join("")}${arrow}
      ${escapeHtmlAttr(displayNameOf(chainKey, order))}
    </div>` : ""}
    ${path(next, "next", t("workflow_nextChain", "成功后自动运行"))}
    ${path(fallback, "fallback", t("workflow_fallback_label", "出错备用"))}
  `;
}

// Load configuration from storage
async function loadConfig() {
  try {
    const response = await chrome.runtime.sendMessage({ action: "getConfig" });
    currentConfig = response;

    // 确保有 chainOrder 字段，如果没有则根据现有顺序创建
    if (!currentConfig.chainOrder) {
      currentConfig.chainOrder = Object.keys(currentConfig.chains);
    }
  } catch (error) {
    console.error("Failed to load config:", error);
    // Use default config if loading fails
    currentConfig = {
      defaultChain: "chain_1",
      chainOrder: ["chain_1"],
      chains: {
        chain_1: {
          name: t("defaultChain_tidyTabs", "Tidy tabs"),
          icon: "🧹",
          pinToMenu: true,
          actions: [
            { type: ACTION_TYPES.CLOSE_DUPLICATE_TABS, delay: 0 },
            { type: ACTION_TYPES.SORT_TABS_BY_URL, delay: 200 },
            { type: ACTION_TYPES.GROUP_TABS_BY_DOMAIN, delay: 200 },
          ],
        },
      },
    };
  }
}

// Save configuration to storage.
// Debounced: the editor saves on every keystroke, and each write fans out to
// the background (rebuilds context menus, re-syncs alarms). Coalescing rapid
// edits avoids that churn.
let saveConfigTimer = null;
let saveConfigDirty = false;
let saveConfigInFlight = null;
let pendingFullSave = false;
let knownChainKeys = new Set();
const pendingChainSaves = new Set();

function saveConfig(options = {}) {
  const key = options.chainKey ?? editingChainId;
  if (key && !options.full) {
    pendingChainSaves.add(key);
  } else {
    // A full-config save includes every chain edit, so it supersedes patches.
    pendingFullSave = true;
    pendingChainSaves.clear();
  }
  saveConfigDirty = true;
  clearTimeout(saveConfigTimer);
  if (options.immediate) return flushSaveConfig();
  saveConfigTimer = setTimeout(flushSaveConfig, 400);
}

function mergeExternalAdditions(next) {
  if (!next?.chains || !currentConfig.chains) return;
  const nextOrder = getOrderedChainKeys(next);
  const firstExistingIdx = nextOrder.findIndex((key) => currentConfig.chains[key]);
  const prepended = [];
  const appended = [];
  for (let i = 0; i < nextOrder.length; i++) {
    const key = nextOrder[i];
    const chain = next.chains[key];
    if (!chain || typeof chain !== "object") continue;
    if (currentConfig.chains[key]) continue;
    // Only additions. Existing chains may have local edits or pending patches;
    // the storage listener already merges their background-owned countdown.
    currentConfig.chains[key] = JSON.parse(JSON.stringify(chain));
    knownChainKeys.add(key);
    if (firstExistingIdx >= 0 && i < firstExistingIdx) prepended.push(key);
    else appended.push(key);
  }
  if (!Array.isArray(currentConfig.chainOrder)) currentConfig.chainOrder = [];
  if (prepended.length || appended.length) {
    const existing = currentConfig.chainOrder.filter((key) => !prepended.includes(key) && !appended.includes(key));
    currentConfig.chainOrder = [...prepended, ...existing, ...appended];
  }
}

async function flushSaveConfig() {
  // An immediate run must wait for both the current write and any newer edits.
  while (saveConfigInFlight || saveConfigDirty) {
    saveConfigInFlight ??= writePendingConfig().finally(() => { saveConfigInFlight = null; });
    if (await saveConfigInFlight === false) return false;
  }
  return true;
}

async function writePendingConfig() {
  const full = pendingFullSave;
  const chainKeys = [...pendingChainSaves];
  pendingFullSave = false;
  pendingChainSaves.clear();
  saveConfigDirty = false;
  clearTimeout(saveConfigTimer);
  setSaveStatus("pending");

  try {
    let response;
    if (full) {
      response = await chrome.runtime.sendMessage({
        action: "saveConfig",
        config: currentConfig,
        knownChainKeys: [...knownChainKeys],
      });
    } else {
      const chains = {};
      for (const key of chainKeys) {
        if (currentConfig.chains?.[key]) chains[key] = currentConfig.chains[key];
      }
      if (Object.keys(chains).length === 0) {
        setSaveStatus("saved");
        return;
      }
      response = await chrome.runtime.sendMessage({
        action: "saveChains",
        chains,
      });
    }
    if (response && response.success === false) {
      throw new Error(response.error || "unknown error");
    }
    if (full) {
      knownChainKeys = new Set(Object.keys(currentConfig.chains || {}));
    }
    setSaveStatus("saved");
  } catch (error) {
    // Keep the failed work pending so the next edit (or pagehide) retries it and
    // the storage listener cannot replace the user's unsaved changes.
    if (full) pendingFullSave = true;
    chainKeys.forEach((key) => pendingChainSaves.add(key));
    saveConfigDirty = true;
    console.error("Failed to save config:", error);
    setSaveStatus("failed");
    showMessage(t("toast_saveFailed", "保存失败: $1", error.message), true);
    return false;
  }
}

function readCountdownSeconds(chain) {
  const seconds = Number(chain && chain.countdownSeconds);
  return Number.isFinite(seconds) && seconds > 0 ? seconds : 0;
}

// The background consumes one-shot countdowns and other surfaces add/rename
// chains. Without observing storage, this page keeps a stale copy and its next
// autosave writes the consumed countdown back, re-arming a "run once" timer.
chrome.storage.onChanged.addListener((changes, area) => {
  if (area === "local" && changes.showQuickStart && configLoaded) {
    showQuickStart = !!changes.showQuickStart.newValue;
    filterMainView();
  }
  if (area === "local" && (changes.hotkeyChainRunHistory || changes.hotkeyChainConfig)
      && document.getElementById("runHistoryModal")?.classList.contains("show")) {
    const filter = document.querySelector('#historyFilters [aria-pressed="true"]')?.dataset.filter;
    if (changes.hotkeyChainRunHistory) renderRunHistory(changes.hotkeyChainRunHistory.newValue, filter);
    if (changes.hotkeyChainConfig) syncHistoryTargets(changes.hotkeyChainConfig.newValue?.chains || {});
  }
  if (area !== "local" || !changes.hotkeyChainConfig || document.readyState === "loading") return;
  if (!configLoaded) return;
  const next = changes.hotkeyChainConfig.newValue;
  if (!next || !next.chains) return;

  if (document.body?.classList.contains("editing")) {
    if (!editingChainId) return;
    if (!currentConfig.chains) return;
    const previousChains = changes.hotkeyChainConfig.oldValue?.chains || {};
    if (Object.hasOwn(previousChains, editingChainId) && !Object.hasOwn(next.chains, editingChainId)) {
      const name = displayNameOf(editingChainId);
      pendingChainSaves.delete(editingChainId);
      currentConfig = next;
      knownChainKeys = new Set(Object.keys(next.chains));
      showMainView();
      document.getElementById("chainSearchInput").focus();
      showMessage(t("toast_deletedChain", "Deleted “$1”", name));
      return;
    }
    mergeExternalAdditions(next);
    if (!pendingFullSave && !saveConfigInFlight && (currentConfig.shortcutTargets || next.shortcutTargets)) {
      currentConfig.shortcutTargets = next.shortcutTargets;
    }
    for (const key of Object.keys(next.chains)) {
      const local = currentConfig.chains[key];
      if (!local) continue;
      local.pinToMenu = next.chains[key].pinToMenu;
      if (Object.hasOwn(next.chains[key], "pinToDock")) local.pinToDock = next.chains[key].pinToDock;
      else delete local.pinToDock;
      if (key === editingChainId) updateQuickAccessUI(local);
      const oldGroup = chainGroupName(previousChains[key]);
      const group = chainGroupName(next.chains[key]);
      if (group !== oldGroup && chainGroupName(local) === oldGroup) {
        if (group) local.groupName = group;
        else delete local.groupName;
        if (key === editingChainId) document.getElementById("chainGroupInput").value = group;
      }
      const incomingCountdown = readCountdownSeconds(next.chains[key]);
      const previous = readCountdownSeconds(previousChains[key]);
      if (incomingCountdown === previous || readCountdownSeconds(local) !== previous) continue;
      local.countdownSeconds = incomingCountdown;
      if (key === editingChainId) {
        const input = document.getElementById("chainCountdownInput");
        if (input && document.activeElement !== input) input.value = incomingCountdown;
        updateTriggerSummary(local);
      }
    }
    if (!saveConfigDirty && !saveConfigInFlight &&
        (Object.keys(previousChains).length !== Object.keys(next.chains).length ||
         Object.keys(next.chains).some(key => previousChains[key]?.name !== next.chains[key].name))) {
      const key = editingChainId;
      const chain = next.chains[key];
      if (!chain) return;
      if (currentConfig.chains[key].name !== chain.name) document.getElementById("chainNameInput").value = chain.name;
      currentConfig = next;
      knownChainKeys = new Set(Object.keys(next.chains));
      updateEditTitle(key);
      syncDefaultCheckboxState();
      for (const field of WORKFLOW_FIELDS) fillChainSelect(document.getElementById(field.id), key, chain[field.key]);
      for (const select of document.querySelectorAll('#chainEditConfig select[data-param="chainKey"], #chainEditConfig select[data-param="elseChainKey"]')) {
        const step = chain.actions[select.closest(".action-config").dataset.actionIndex];
        if (step) fillChainSelect(select, key, step[select.dataset.param]);
      }
      renderWorkflowMiniPipeline(key);
    }
    return;
  }

  // Never replace the list while a local write is still pending. Keep external
  // additions so the pending save includes them instead of overwriting them.
  if (saveConfigDirty || saveConfigInFlight) {
    const previousSize = currentConfig.chainOrder?.length;
    mergeExternalAdditions(next);
    if (previousSize !== currentConfig.chainOrder?.length) renderMainView();
    return;
  }
  if (JSON.stringify(next) === JSON.stringify(currentConfig)) return;

  currentConfig = next;
  refreshShortcutSettings();
  if (!currentConfig.chainOrder) currentConfig.chainOrder = Object.keys(currentConfig.chains);
  knownChainKeys = new Set(Object.keys(currentConfig.chains || {}));
  renderMainView();
});

// The editor has no save button on purpose — it writes as you type. That is only
// reassuring if the screen says so, so the header carries a live receipt.
function setSaveStatus(state) {
  const el = document.getElementById("saveStatus");
  if (!el) return;
  el.dataset.state = state;
  const text =
    state === "pending" ? "⋯" :
    state === "failed" ? t("label_error", "错误") :
    state === "saved" ? t("edit_saved", "已保存") :
    t("edit_autosave", "改动自动保存");
  const clock = state === "saved" ? " " + new Date().toLocaleTimeString(document.documentElement.lang || undefined) : "";
  el.textContent = text + clock;
  const pref = document.getElementById("prefSaveStatus");
  if (pref && document.getElementById("preferencesDialog").open) {
    pref.dataset.state = state;
    pref.textContent = text;
  }
}

// Persist the trailing debounced write when the options page closes
window.addEventListener("pagehide", () => {
  flushSaveConfig();
});

function libraryCommand(key) {
  return hotkeyChainCommandName(key, mainIndex.keys, currentConfig, commandShortcuts);
}

function hasFacet() {
  return !!(document.getElementById("groupFilter").value || document.getElementById("statusFilter").value);
}

function libraryFiltered() {
  return !!document.getElementById("chainSearchInput").value.trim() || hasFacet();
}

function clearLibraryFilters() {
  document.getElementById("groupFilter").value = "";
  document.getElementById("statusFilter").value = "";
  const input = document.getElementById("chainSearchInput");
  input.value = "";
  filterMainView();
  input.focus();
}

function libraryResults() {
  const results = mainIndex.search(document.getElementById("chainSearchInput").value, currentConfig, commandShortcuts);
  const group = document.getElementById("groupFilter").value;
  const status = document.getElementById("statusFilter").value;
  if (!group && !status) return results;
  return results.filter(key => {
    const chain = currentConfig.chains[key];
    if (group && group !== ":" + chainGroupName(chain)) return false;
    switch (status) {
      case "pinned": return !!chain.pinToMenu;
      case "dock": return !!chain.pinToDock;
      case "triggers": return hasTransferTriggers(chain);
      case "shortcut": return !!commandShortcuts.get(libraryCommand(key));
      case "unassigned": return !commandShortcuts.get(libraryCommand(key));
      default: return true;
    }
  });
}

function refreshGroupOptions() {
  const filter = document.getElementById("groupFilter");
  const previous = filter.value;
  const counts = new Map([["", 0]]);
  for (const key of mainIndex.keys) {
    const name = chainGroupName(currentConfig.chains[key]);
    counts.set(name, (counts.get(name) || 0) + 1);
  }
  const names = [...counts.keys()].filter(Boolean).sort((a, b) => a.localeCompare(b, document.documentElement.lang || undefined));
  document.getElementById("groupNames").replaceChildren(...names.map(name => new Option(name, name)));
  filter.replaceChildren(new Option(t("library_allGroups", "全部分组"), ""),
    ...["", ...names].map(name => new Option(`${name || t("library_ungrouped", "未分组")} (${counts.get(name)})`, ":" + name)));
  if (previous && counts.has(previous.slice(1))) filter.value = previous;
}

function setupLibraryControls() {
  for (const id of ["groupFilter", "statusFilter"]) document.getElementById(id).addEventListener("change", filterMainView);
  document.getElementById("clearFilters").addEventListener("click", clearLibraryFilters);
  document.getElementById("chainGroupInput").addEventListener("input", event => {
    const chain = currentConfig.chains[editingChainId];
    if (!chain) return;
    const group = event.target.value.trim();
    if (group) chain.groupName = group;
    else delete chain.groupName;
    saveConfig();
  });
}

let mainIndex;
let showCards;
let chainGrid;

function renderPreferences() {
  const behavior = normalizeActionClickBehavior(currentConfig.actionClickBehavior);
  for (const radio of document.querySelectorAll('[name="actionClickBehavior"]')) {
    radio.checked = radio.value === behavior;
  }
  const select = document.getElementById("defaultChainSelect");
  select.replaceChildren(...mainIndex.keys.map(key => new Option(mainIndex.names.get(key), key)));
  select.disabled = !mainIndex.keys.length;
  select.value = mainIndex.names.has(currentConfig.defaultChain) ? currentConfig.defaultChain : mainIndex.keys[0];

  const dock = normalizeDockSettings(currentConfig.dock);
  const dockEnabled = document.getElementById("dockEnabledCheck");
  const dockBody = document.getElementById("dockOptionsBody");
  if (dockEnabled) dockEnabled.checked = dock.enabled;
  if (dockBody) dockBody.classList.toggle("is-disabled", !dock.enabled);
  for (const radio of document.querySelectorAll('[name="dockEdge"]')) {
    radio.checked = radio.value === dock.edge;
    radio.disabled = !dock.enabled;
  }
  for (const radio of document.querySelectorAll('[name="dockMode"]')) {
    radio.checked = radio.value === dock.mode;
    radio.disabled = !dock.enabled;
  }
  for (const radio of document.querySelectorAll('[name="dockSize"]')) {
    radio.checked = radio.value === dock.size;
    radio.disabled = !dock.enabled;
  }
  const dockShowLabels = document.getElementById("dockShowLabelsCheck");
  if (dockShowLabels) {
    dockShowLabels.checked = dock.showLabels;
    dockShowLabels.disabled = !dock.enabled;
  }
  const hiddenWrap = document.getElementById("dockHiddenHostsWrap");
  const hiddenList = document.getElementById("dockHiddenHostsList");
  if (hiddenWrap && hiddenList) {
    hiddenWrap.hidden = dock.hiddenHosts.length === 0;
    hiddenList.innerHTML = dock.hiddenHosts
      .map(
        (host) => `<span class="pref-dock-host-chip"><span dir="ltr">${escapeHtmlAttr(host)}</span><button type="button" data-unhide-host="${escapeHtmlAttr(host)}" title="${escapeHtmlAttr(t("dock_unhideSite", "恢复显示"))}" aria-label="${escapeHtmlAttr(t("dock_unhideSite", "恢复显示"))} · ${escapeHtmlAttr(host)}"><i class="bi bi-x" aria-hidden="true"></i></button></span>`
      )
      .join("");
  }
}

function renderMainView() {
  const active = document.activeElement;
  const card = active.closest(".chain-card");
  const order = getOrderedKeys();
  mainIndex = createChainIndex(currentConfig.chains, order, t, type => ACTION_NAMES[type]?.());
  refreshGroupOptions();
  if (document.getElementById("preferencesDialog")?.open) renderPreferences();
  const grid = document.getElementById("chains-container");
  chainGrid ??= createChainGrid(grid);
  const renderCards = createChainList(grid, createChainCard, 60);
  showCards = keys => {
    renderCards(keys);
    if (batchSelection) syncBatchChecks();
  };
  filterMainView();
  if (card && !active.isConnected) {
    chainGrid.expand();
    const replacement = grid.querySelector(`.chain-card[data-chain-key="${CSS.escape(card.dataset.chainKey)}"]`);
    const selector = [".drag-handle", ".pin-dock-btn", ".pin-menu-btn", ".duplicate-chain-btn", ".edit-chain-btn", ".hotkey"].find(s => active.matches(s));
    const button = selector && replacement?.querySelector(selector);
    if (button) button.focus();
    else if (replacement) focusChainControl(replacement);
    else document.getElementById("chainSearchInput").focus();
  }
}

function filterMainView() {
  const chainsContainer = document.getElementById("chains-container");
  const mainCountEl = document.getElementById("mainChainCount");
  if (chainsContainer) {
    const validKeys = mainIndex.keys;
    const hasAny = validKeys.length > 0;
    const filtered = libraryFiltered();
    const visibleKeys = libraryResults();
    document.getElementById("clearFilters").hidden = !hasFacet();

    if (mainCountEl) {
      const count = filtered
        ? `${visibleKeys.length} / ${validKeys.length}`
        : `${validKeys.length}`;
      if (mainCountEl.textContent !== count) mainCountEl.textContent = count;
      mainCountEl.classList.toggle("d-none", !hasAny);
    }

    if (batchSelection) refreshBatchBar(visibleKeys);
    const locked = filtered || !!batchSelection;
    chainGrid.update(visibleKeys, showCards);

    document.getElementById("quickStart").hidden = hasAny && (!showQuickStart || locked);
    document.getElementById("dismissGuide").hidden = !hasAny;
    document.querySelector("#main-view .toolbar").hidden = !hasAny;
    document.getElementById("emptyLibrary").hidden = hasAny;
    document.querySelector(".guide-tag span").textContent = hasAny ? t("guide_open") : t("empty_title");
    document.getElementById("noChainMatches").hidden = !hasAny || visibleKeys.length > 0;
  }
}

function focusChainControl(card, edit = false) {
  const button = card?.querySelector(batchSelection ? ".batch-check" : edit ? ".edit-chain-btn" : ".execute-btn, .edit-chain-btn");
  if (!button) return;
  button.focus({ preventScroll: true });
  card.scrollIntoView({ block: "nearest", behavior: "instant" });
  button.scrollIntoView({ block: "nearest", behavior: "instant" });
}

function createChainCard(chainKey) {
  const chain = currentConfig.chains[chainKey];

  const isDefault = chainKey === currentConfig.defaultChain;
  const groupName = chainGroupName(chain);
  const chainCard = document.createElement("div");
  chainCard.className = `chain-card${isDefault ? " is-default" : ""}`;
  chainCard.dataset.chainKey = chainKey;
  chainCard.setAttribute("role", "group");
  const displayName = mainIndex.names.get(chainKey);
  chainCard.setAttribute("aria-label", displayName);
  const cmdName = libraryCommand(chainKey);
  const pinTitle = escapeHtmlAttr(chain.pinToMenu ? t("quick_unpin", "Unpin from context menu") : t("tooltip_pinToMenu", "Show in right-click menu"));
  const dockTitle = escapeHtmlAttr(chain.pinToDock ? t("dock_unpinChain", "从网页悬浮栏移除") : t("dock_pinChain", "固定到网页悬浮栏"));
  const chainIcon = sanitizeChainIcon(chain.icon);
  const realShortcut = cmdName ? commandShortcuts.get(cmdName) || "" : "";
  const shortcutText = realShortcut
    ? t("shortcut_badge_withKey", "快捷键: {key}").replace("{key}", realShortcut)
    : cmdName ? t("shortcut_badge_unset", "未设置快捷键") : t("toolbar_shortcuts", "快捷键设置");
  const shortcutStyle = !realShortcut ? " hotkey-unset" : isDefault ? " def-hotkey" : "";
  const shortcutBadge = `<button type="button" class="cc-chip hotkey${shortcutStyle}" title="${escapeHtmlAttr(t("shortcut_hint_click", "查看或分配快捷键"))}">
    <i class="bi bi-${cmdName ? "keyboard" : "plus"} me-1" aria-hidden="true"></i><bdi dir="${cmdName ? "ltr" : "auto"}">${escapeHtmlAttr(shortcutText)}</bdi></button>
    ${cmdName ? "" : `<span class="cc-chip hotkey-subtle" title="${escapeHtmlAttr(t("shortcut_badge_omnibox", "在浏览器地址栏输入 hc + 空格 + 链名即可运行"))}"><i class="bi bi-terminal me-1" aria-hidden="true"></i>${t("shortcut_badge_omniboxShort", "地址栏 hc")}</span>`}`;

  const scheduleMin = Number(chain.scheduleMinutes) > 0 ? Number(chain.scheduleMinutes) : 0;
  const countdownSec = Number(chain.countdownSeconds) > 0 ? Number(chain.countdownSeconds) : 0;
  const hasAutoRun = !!(chain.autoRunPatterns && String(chain.autoRunPatterns).trim());
  const triggerChips =
    (scheduleMin ? `<span class="cc-chip" title="${t("info_schedule", "Schedule")}"><i class="bi bi-arrow-repeat"></i>${scheduleMin} ${t("trigger_minutes", "分钟")}</span>` : "") +
    (countdownSec ? `<span class="cc-chip" title="${t("info_countdown", "Countdown")}"><i class="bi bi-hourglass-split"></i>${countdownSec} ${t("trigger_seconds", "秒")}</span>` : "") +
    (hasAutoRun ? `<span class="cc-chip" title="${t("info_autoRun", "Auto-run")}"><i class="bi bi-globe2"></i>URL</span>` : "");

  let workflowChips = "";
  if (chain.nextChainKey && currentConfig.chains[chain.nextChainKey]) {
    const nextName = mainIndex.names.get(chain.nextChainKey) ?? displayNameOf(chain.nextChainKey);
    const tooltip = t("workflow_chipTooltip", "工作流：执行完毕后自动流转至 $1", nextName);
    workflowChips += `<button type="button" class="cc-chip workflow-chip" data-workflow-target="${escapeHtmlAttr(chain.nextChainKey)}" title="${escapeHtmlAttr(tooltip)}"><i class="bi bi-arrow-right-circle" aria-hidden="true"></i>${escapeHtmlAttr(nextName)}</button>`;
  }
  if (chain.fallbackChainKey && currentConfig.chains[chain.fallbackChainKey]) {
    const name = mainIndex.names.get(chain.fallbackChainKey) ?? displayNameOf(chain.fallbackChainKey);
    workflowChips += `<button type="button" class="cc-chip workflow-chip fallback" data-workflow-target="${escapeHtmlAttr(chain.fallbackChainKey)}"><i class="bi bi-shield-exclamation" aria-hidden="true"></i>${t("workflow_fallback_label", "出错备用")} · ${escapeHtmlAttr(name)}</button>`;
  }
  const hasIncoming = mainIndex.incoming.has(chainKey);
  if (hasIncoming) {
    workflowChips += `<span class="cc-chip workflow-incoming" title="${t("workflow_incomingTooltip", "工作流下游节点：由其他动作链触发")}"><i class="bi bi-arrow-down-left-circle me-1" aria-hidden="true"></i>Workflow</span>`;
  }

  const hasAi = (chain.actions || []).some(action => requiresAi(action.type));
  const aiChip = hasAi
    ? `<span class="cc-chip ai-chip" title="${t("badge_requiresAi", "需浏览器内置 AI")}"><i class="bi bi-cpu me-1" aria-hidden="true"></i>${t("badge_requiresAi", "需浏览器内置 AI")}</span>`
    : "";

  chainCard.innerHTML = `
    <div class="chain-card-header">
      <button type="button" class="drag-handle" aria-haspopup="dialog"
              title="${escapeHtmlAttr(t("move_handle"))}" aria-label="${escapeHtmlAttr(t("move_handle"))} · ${escapeHtmlAttr(mainIndex.names.get(chainKey))}">
        <i class="bi bi-grip-vertical" aria-hidden="true"></i>
      </button>
      <div class="cc-titlewrap">
        <h6 class="chain-title" dir="auto" title="${escapeHtmlAttr(displayName)}">${chainIcon ? `<span class="chain-card-emoji" aria-hidden="true">${escapeHtmlAttr(chainIcon)}</span>` : ""}${escapeHtmlAttr(displayName)}</h6>
        <div class="chain-meta">
          <span class="chain-actions-count">${formatActionCount(chain.actions.length)}</span>
          ${groupName ? `<button type="button" class="cc-chip group-chip" title="${escapeHtmlAttr(groupName)}"><i class="bi bi-folder2" aria-hidden="true"></i><bdi>${escapeHtmlAttr(groupName)}</bdi></button>` : ""}
          ${aiChip}
          ${shortcutBadge}
          ${workflowChips}
          ${isDefault ? `<span class="cc-chip def"><i class="bi bi-star-fill me-1"></i>${t("tooltip_defaultChain", "Default")}</span>` : ""}
          ${triggerChips}
        </div>
      </div>
      ${
        !isDefault
          ? `<button class="set-default-btn" data-chain-key="${chainKey}" title="${t("tooltip_setDefaultChain", "Set as default chain")}" aria-label="${t("tooltip_setDefaultChain", "Set as default chain")}"><i class="bi bi-star" aria-hidden="true"></i></button>`
          : ""
      }
      <button class="pin-dock-btn${chain.pinToDock ? " active" : ""}" data-chain-key="${chainKey}" title="${dockTitle}" aria-label="${dockTitle}" aria-pressed="${chain.pinToDock ? "true" : "false"}"><i class="bi bi-app-indicator" aria-hidden="true"></i></button>
      <button class="pin-menu-btn${chain.pinToMenu ? " active" : ""}" data-chain-key="${chainKey}" title="${pinTitle}" aria-label="${pinTitle}" aria-pressed="${chain.pinToMenu ? "true" : "false"}"><i class="bi bi-pin-angle${chain.pinToMenu ? "-fill" : ""}" aria-hidden="true"></i></button>
    </div>
    <div class="chain-card-body">
      <div class="chain-actions">
        ${renderChainTimeline(chain.actions)}
        ${
          chain.actions.length > PREVIEW_ACTIONS
            ? `<div class="chain-more">${t("actions_more", "+$1 more", chain.actions.length - PREVIEW_ACTIONS)}</div>`
            : ""
        }
        ${chain.actions.length === 0 ? `<div class="chain-empty">${t("actions_none", "暂无动作")}</div>` : ""}
      </div>
      <div class="chain-card-actions">
        ${
          chain.actions.length === 0
            ? `<button class="btn btn-outline-primary btn-sm edit-chain-btn" data-chain-key="${chainKey}">
                 <i class="bi bi-plus-lg me-1" aria-hidden="true"></i>${t("card_addActions", "添加动作")}
               </button>`
            : `<button class="btn btn-primary btn-sm execute-btn" data-chain-key="${chainKey}">
                 <i class="bi bi-play-fill me-1" aria-hidden="true"></i>${t("card_exec", "运行")}
               </button>
               <button class="btn btn-outline-secondary btn-sm edit-chain-btn" data-chain-key="${chainKey}">
                 <i class="bi bi-pencil me-1" aria-hidden="true"></i>${t("card_edit", "编辑")}
               </button>`
        }
        <button type="button" class="btn btn-outline-secondary btn-sm icon-btn share-chain-btn" data-chain-key="${chainKey}" title="${escapeHtmlAttr(t("transfer_share", "Share chain"))}" aria-label="${escapeHtmlAttr(t("transfer_share", "Share chain"))}">
          <i class="bi bi-share" aria-hidden="true"></i>
        </button>
        <button class="btn btn-outline-secondary btn-sm icon-btn duplicate-chain-btn" data-chain-key="${chainKey}" title="${t("card_duplicate", "复制")}" aria-label="${t("card_duplicate", "复制")}">
          <i class="bi bi-copy" aria-hidden="true"></i>
        </button>
        <button class="btn btn-outline-danger btn-sm icon-btn delete-chain-btn" data-chain-key="${chainKey}" title="${t("card_delete", "删除")}" aria-label="${t("card_delete", "删除")}">
          <i class="bi bi-trash" aria-hidden="true"></i>
        </button>
      </div>
    </div>
  `;

  if (batchSelection) {
    const check = document.createElement("input");
    check.type = "checkbox";
    check.className = "form-check-input batch-check";
    check.setAttribute("aria-label", mainIndex.names.get(chainKey));
    chainCard.querySelector(".drag-handle").before(check);
    chainCard.querySelector(".chain-meta").inert = true;
    return chainCard;
  }

  for (const button of chainCard.querySelectorAll(".chain-card-actions button")) {
    const label = button.getAttribute("aria-label") || button.textContent.trim();
    button.setAttribute("aria-label", `${label} · ${mainIndex.names.get(chainKey)}`);
  }

  chainCard.querySelectorAll(".cc-chip.hotkey").forEach((el) => {
    el.addEventListener("click", (e) => {
      e.stopPropagation();
      openShortcutSettings(chainKey);
    });
  });

  return chainCard;
}

// Render chain edit interface
function renderChainEdit(chainKey) {
  const chain = currentConfig.chains[chainKey];
  if (!chain) return;
  ensureCssStepIds(chain.actions);

  const actionsList = document.getElementById("chainEditConfig");
  if (!actionsList) return;

  // Clear existing content
  actionsList.innerHTML = "";
  document.getElementById("firstStep").hidden = chain.actions.length > 0;
  document.getElementById("addActionBottomBtn").hidden = chain.actions.length < 4;

  // Render each action
  chain.actions.forEach((action, index) => {
    const actionDiv = document.createElement("div");
    actionDiv.className = "action-config card mb-3";
    actionDiv.dataset.chainKey = chainKey;
    actionDiv.dataset.actionIndex = index;
    actionDiv.setAttribute("role", "group");
    actionDiv.setAttribute("aria-label", `${index + 1} · ${ACTION_NAMES[action.type]?.() || action.type}`);
    const delayVal = stepDelayMs(action.delay);
    const name = escapeHtmlAttr(ACTION_NAMES[action.type]?.() || action.type);
    const replaceLabel = escapeHtmlAttr(t("actionPicker_replaceTitle", "更换动作"));
    const controls = generateActionSpecificControls(chainKey, index, action, chain.actions[index - 1]?.type);

    actionDiv.innerHTML = `
      <div class="card-body">
        <div class="action-row">
          <div class="step-heading">
            <span aria-hidden="true" class="drag-handle">⋮⋮</span>
            <span class="step-index">${index + 1}</span>
            <button type="button" class="edit-tile-btn"
                    title="${replaceLabel}" aria-label="${replaceLabel} · ${name}" aria-haspopup="dialog">
              ${actionTile(action.type, "edit-tile")}
              <span>${name}</span>
              <i class="bi bi-chevron-down" aria-hidden="true"></i>
            </button>
            <button type="button" class="step-help" data-help-type="${escapeHtmlAttr(action.type)}" aria-haspopup="dialog"
                    title="${escapeHtmlAttr(t("help_title"))}" aria-label="${escapeHtmlAttr(t("help_title"))} · ${name}">
              <i class="bi bi-question-circle" aria-hidden="true"></i>
            </button>
          </div>
          <div class="input-group input-group-sm action-delay-group${delayVal > 0 ? " has-delay" : ""}">
            <label class="input-group-text" for="step-${index}-delay">${t("label_delayBefore", "执行前等")}</label>
            <input type="number" id="step-${index}-delay" class="form-control action-delay-input" ${numberAttributes("delay", action.delay)}>
            <span class="input-group-text">${t("label_ms", "ms")}</span>
          </div>
          <div class="action-row-tools">
            <button type="button" class="btn btn-outline-secondary btn-sm step-util-btn continue-on-error-btn${action.continueOnError ? " active" : ""}" aria-pressed="${action.continueOnError ? "true" : "false"}" title="${t("actions_continueOnError", "出错时继续下一步")}" aria-label="${t("actions_continueOnError", "出错时继续下一步")}">
              <i class="bi bi-shield-check" aria-hidden="true"></i>
            </button>
            <button type="button" class="btn btn-outline-secondary btn-sm step-util-btn move-action-up-btn" ${index === 0 ? "disabled" : ""} title="${t("actions_moveUp", "上移")}" aria-label="${t("actions_moveUp", "上移")}">
              <i class="bi bi-arrow-up" aria-hidden="true"></i>
            </button>
            <button type="button" class="btn btn-outline-secondary btn-sm step-util-btn move-action-down-btn" ${index === chain.actions.length - 1 ? "disabled" : ""} title="${t("actions_moveDown", "下移")}" aria-label="${t("actions_moveDown", "下移")}">
              <i class="bi bi-arrow-down" aria-hidden="true"></i>
            </button>
            <button type="button" class="btn btn-outline-secondary btn-sm step-util-btn duplicate-action-btn" title="${t("actions_duplicateStep", "复制此步")}" aria-label="${t("actions_duplicateStep", "复制此步")}">
              <i class="bi bi-copy" aria-hidden="true"></i>
            </button>
            <button type="button" class="btn btn-outline-danger btn-sm step-util-btn remove-action-btn" title="${t("actions_remove", "删除动作")}" aria-label="${t("actions_remove", "删除动作")}">
              <i class="bi bi-trash" aria-hidden="true"></i>
            </button>
          </div>
        </div>
        ${controls ? `<div class="action-parameters">${controls}</div>` : ""}
      </div>
    `;

    for (const select of actionDiv.querySelectorAll('select[data-param="chainKey"], select[data-param="elseChainKey"]')) {
      fillChainSelect(select, chainKey, action[select.dataset.param]);
    }
    actionDiv.querySelectorAll(".action-parameters label").forEach((label, fieldIndex) => {
      const field = actionLabelField(label);
      if (!field) return;
      field.id = `step-${index}-field-${fieldIndex}`;
      label.htmlFor = field.id;
    });
    actionsList.appendChild(actionDiv);
  });

  void initializeExtensionSelectors(actionsList);
}

function normalizeFileTypesKey(value) {
  return [...new Set(
    String(value || "").toLowerCase().split(/[\s,;，；،]+/)
      .map((type) => type.replace(/^\*?\./, "")).filter(Boolean)
  )].join(",");
}

function normalizePresetText(value) {
  return String(value || "").replace(/\r\n/g, "\n").trim();
}

const ACTION_VALUE_PRESETS = {
  resize_window: {
    groupKey: "viewportPresetGroup",
    groupFallback: "常用尺寸模板",
    normalize: normalizePresetText,
    searchValues: true,
    showValue: true,
    presets: [
      { key: "viewportPreset_mobile", fallback: "手机", value: "375×812" },
      { key: "viewportPreset_tablet", fallback: "平板", value: "768×1024" },
      { key: "viewportPreset_laptop", fallback: "笔记本", value: "1280×800" },
      { key: "viewportPreset_desktop", fallback: "桌面", value: "1440×900" },
    ],
  },
  batch_download: {
    param: "defaultValue",
    groupKey: "filePresetGroup",
    groupFallback: "常用类型模板",
    normalize: normalizeFileTypesKey,
    searchValues: true,
    presets: [
      { key: "filePreset_pdf", fallback: "PDF", value: "pdf" },
      { key: "filePreset_documents", fallback: "文档", value: "pdf, doc, docx, xls, xlsx, ppt, pptx, epub" },
      { key: "filePreset_images", fallback: "图片", value: "jpg, jpeg, png, webp, gif, svg, avif" },
      { key: "filePreset_archives", fallback: "压缩包", value: "zip, rar, 7z, tar.gz" },
      { key: "filePreset_media", fallback: "音视频", value: "mp3, wav, flac, m4a, mp4, webm, mov" },
    ],
  },
  inject_css: {
    param: "css",
    groupKey: "cssPresetGroup",
    groupFallback: "常用样式模板",
    normalize: normalizePresetText,
    presets: [
      { key: "cssPreset_reader", fallback: "极简阅读", value: CSS_PRESET_SNIPPETS.reader },
      { key: "cssPreset_overlay", fallback: "移除遮罩", value: CSS_PRESET_SNIPPETS.overlay },
      { key: "cssPreset_hideSticky", fallback: "隐藏固定顶栏", value: CSS_PRESET_SNIPPETS.hideSticky },
      { key: "cssPreset_grayscale", fallback: "灰度模式", value: CSS_PRESET_SNIPPETS.grayscale },
      { key: "cssPreset_largeText", fallback: "放大正文", value: CSS_PRESET_SNIPPETS.largeText },
    ],
  },
  extract_selector: {
    param: "selector",
    groupKey: "selectorPresetGroup",
    groupFallback: "常用区域模板",
    normalize: normalizePresetText,
    searchValues: true,
    presets: [
      { key: "selectorPreset_article", fallback: "文章正文", value: ARTICLE_SELECTOR },
      { key: "selectorPreset_headings", fallback: "标题大纲", value: "h1, h2, h3" },
      { key: "selectorPreset_code", fallback: "代码块", value: "pre code, pre" },
      { key: "selectorPreset_tables", fallback: "表格", value: "table" },
      { key: "selectorPreset_body", fallback: "整页文字", value: "body" },
    ],
  },
  copy_text: {
    param: "text",
    groupKey: "copyPresetGroup",
    groupFallback: "常用格式模板",
    normalize: normalizePresetText,
    presets: [
      { key: "copyPreset_titleUrl", fallback: "标题 + 网址", value: "{title}\n{url}" },
      { key: "copyPreset_markdown", fallback: "Markdown 链接", value: "[{title}]({url})" },
      { key: "copyPreset_quote", fallback: "摘录引用", value: "> {selection}\n\n— [{title}]({url}) ({date})" },
      { key: "copyPreset_issue", fallback: "问题反馈", value: "{title}\n{url}\n{date} {time}\n\n{selection}" },
      { key: "copyPreset_outputSource", fallback: "结果 + 来源", value: "# {title}\n{url}\n\n{output}" },
    ],
  },
};

function syncActionPresetChips(group, value) {
  if (!group) return;
  const config = ACTION_VALUE_PRESETS[group.dataset.presetType];
  if (!config) return;
  const currentKey = config.normalize(value);
  for (const chip of group.querySelectorAll(".action-preset-chip")) {
    const active = Boolean(currentKey && currentKey === config.normalize(chip.dataset.presetValue));
    chip.classList.toggle("active", active);
    chip.setAttribute("aria-pressed", active ? "true" : "false");
  }
}

function renderActionPresets(actionType, currentValue) {
  const config = ACTION_VALUE_PRESETS[actionType];
  if (!config) return "";
  const currentKey = config.normalize(currentValue);
  const groupLabel = escapeHtmlAttr(t(config.groupKey, config.groupFallback));
  return `<div class="var-chips action-preset-chips" role="group" aria-label="${groupLabel}"><span class="preset-chips-label" aria-hidden="true">${groupLabel}</span>${config.presets.map((preset) => {
    const label = escapeHtmlAttr(t(preset.key, preset.fallback) + (config.showValue ? " " + preset.value : ""));
    const active = Boolean(currentKey && currentKey === config.normalize(preset.value));
    const title = escapeHtmlAttr(`${t(preset.key, preset.fallback)}: ${preset.value.replace(/\s+/g, " ").trim()}`);
    return `<button type="button" class="action-preset-chip${active ? " active" : ""}" data-preset-value="${escapeHtmlAttr(preset.value)}" aria-pressed="${active ? "true" : "false"}" title="${title}">${label}</button>`;
  }).join("")}</div>`;
}

// Render clickable template variable chips for text/URL fields
function renderVarChips() {
  const vars = [
    { token: "{output}", key: "varChip_output", fallback: "上一步结果" },
    { token: "{selection}", key: "varChip_selection", fallback: "选中文字" },
    { token: "{title}", key: "varChip_title", fallback: "网页标题" },
    { token: "{url}", key: "varChip_url", fallback: "网页网址" },
    { token: "{host}", key: "varChip_host", fallback: "网站域名" },
    { token: "{clipboard}", key: "varChip_clipboard", fallback: "剪贴板" },
    { token: "{date}", key: "varChip_date", fallback: "今天日期" },
    { token: "{time}", key: "varChip_time", fallback: "当前时间" },
  ];
  const tip = escapeHtmlAttr(t("hint_templateVars", "点击下方标签可插入动态内容：{output} {selection} {title} {url} {clipboard} {date} {time}"));
  return `<div class="var-chips" title="${tip}">${vars
    .map((v) => {
      const label = escapeHtmlAttr(t(v.key, v.fallback));
      return `<button type="button" class="var-chip" data-var="${v.token}" title="${label} (${v.token})"><i class="bi bi-plus" aria-hidden="true"></i>${label}</button>`;
    })
    .join("")}</div>`;
}

// Render the target-element selector field with its live page picker button
function renderSelectorPickerField(chainKey, index, action, extraInputClass = "") {
  const placeholder = escapeHtmlAttr(t("placeholder_pickElement", "点右侧「去网页点选」即可，或填元素标识"));
  const pickLabel = escapeHtmlAttr(t("btn_pickElement", "去网页点选"));
  return `
    <label class="form-label small">${t("label_cssSelector", "目标网页元素")}:</label>
    <div class="input-group input-group-sm">
      <input type="text" class="form-control dom-selector-input${extraInputClass ? ` ${extraInputClass}` : ""}" data-param="selector" spellcheck="false" autocapitalize="off" placeholder="${placeholder}"
             value="${action.selector ? escapeHtmlAttr(action.selector) : ""}">
      <button type="button" class="btn btn-outline-secondary pick-element-btn" title="${pickLabel}">
        <i class="bi bi-crosshair" aria-hidden="true"></i><span>${pickLabel}</span>
      </button>
    </div>
  `;
}

function actionLabelField(label) {
  return label.control || label.parentNode.querySelector("input, select, textarea");
}

// Generate action-specific controls based on action type
function renderElseChainSelect() {
  return `<div class="col-md-5">
    <label class="form-label small">${t("workflow_elseChain", "备用动作链（可选）")}:</label>
    <select class="form-select form-select-sm condition-else-select" data-param="elseChainKey">
      <option value="">${t("workflow_noElseChain", "（无 - 终止后续动作）")}</option>
    </select>
  </div>`;
}

function renderActionSwitch(action, field, inputClass, label) {
  return `<label class="form-check form-switch mb-1">
    <input class="form-check-input ${inputClass}" data-param="${field}" type="checkbox" ${action[field] ? "checked" : ""}>
    <span class="form-check-label small">${escapeHtmlAttr(label)}</span>
  </label>`;
}

function renderTrackingSwitch(action) {
  return renderActionSwitch(action, "stripTracking", "strip-tracking-check", t("label_stripTracking", "移除追踪参数（utm_*、fbclid 等）"));
}

function renderPreferOutputSwitch(action) {
  const inputClass = action.type === ACTION_TYPES.SEARCH_SELECTION ? "search-prefer-output-check" : "tts-prefer-output-check";
  return renderActionSwitch(action, "preferOutput", inputClass, t("label_preferOutput", "优先使用上一步输出"));
}

function numberAttributes(field, value) {
  const { min, max, step = 1 } = ACTION_NUMBERS[field];
  return `data-param="${field}" min="${min}" max="${max}" step="${step}" value="${actionNumber(field, value)}"`;
}

function renderNoCopySwitch(action) {
  const summary = action.type === ACTION_TYPES.AI_SUMMARIZE;
  const inputClass = summary ? "ai-summary-nocopy-check" : "extract-nocopy-check";
  return `<label class="form-check form-switch${summary ? " mb-2" : ""}">
    <input class="form-check-input ${inputClass}" data-param="noCopy" type="checkbox" ${action.noCopy ? "checked" : ""}>
    <span class="form-check-label small">${escapeHtmlAttr(t("label_noCopy", "不自动复制到剪贴板（结果交给后续动作处理）"))}</span>
  </label>`;
}

function renderAiControls(action, language, style, choices) {
  const selected = action[style.field] || Object.keys(choices)[0];
  return `
    <div class="mt-2">
      <div class="row g-2 mb-2">
        <div class="col-md-6">
          <label class="form-label small">${escapeHtmlAttr(language.label)}:</label>
          <select class="form-select form-select-sm ${language.className}" data-param="${language.field}">
            ${generateLanguageOptions(action[language.field] || "auto")}
          </select>
          <div class="form-text small">${t("hint_actionLangOverrides", "动作里指定了语言时会覆盖全局界面语言；选「自动」则跟随界面语言（可在右上角「设置 → 检测端侧 AI 状态」查看）。")}</div>
        </div>
        <div class="col-md-6">
          <label class="form-label small">${escapeHtmlAttr(style.label)}:</label>
          <select class="form-select form-select-sm ${style.className}" data-param="${style.field}">
            ${Object.entries(choices).map(([value, label]) =>
              `<option value="${value}" ${value === selected ? "selected" : ""}>${escapeHtmlAttr(label)}</option>`).join("")}
          </select>
        </div>
      </div>
      ${renderNoCopySwitch(action)}
      <div class="form-text"><i class="bi bi-cpu me-1" aria-hidden="true"></i>${escapeHtmlAttr(t("hint_aiRequirement"))}</div>
    </div>
  `;
}

function generateActionSpecificControls(chainKey, index, action, previousType) {
  if (action.type === ACTION_TYPES.CALL_EXTENSION) {
    return `
      <div class="mt-2">
        <div class="row g-2 mb-2">
          <div class="col-md-6">
            <label class="form-label small">${t("label_selectExtension", "选择扩展")}:</label>
            <select class="form-select form-select-sm extension-selector" data-chain-key="${chainKey}" data-action-index="${index}">
              <option value="">${t("placeholder_selectInstalledExtension", "-- 选择已安装的扩展 --")}</option>
              <option value="manual" ${!action.extensionId || action.extensionId === "manual" ? "selected" : ""}>${t("option_manualInputExtensionId", "手动输入扩展ID")}</option>
            </select>
          </div>
          <div class="col-md-auto">
            <label class="form-label small">&nbsp;</label>
            <button class="btn btn-outline-secondary btn-sm refresh-extensions-btn d-block" data-chain-key="${chainKey}" data-action-index="${index}">
              <i class="bi bi-arrow-clockwise"></i>
            </button>
          </div>
        </div>
        
        <div class="extension-id-row mb-2" ${action.extensionId && action.extensionId !== "manual" ? 'style="display:none"' : ""}>
          <label class="form-label small">${t("label_extensionId", "扩展ID")}:</label>
          <input type="text" class="form-control form-control-sm extension-id-input" data-param="extensionId" placeholder="${t("placeholder_extensionIdExample", "扩展ID (如: nfgcnddoajoekfpacfkehomkgmpndhob)")}"
                 value="${action.extensionId && action.extensionId !== "manual" ? escapeHtmlAttr(action.extensionId) : ""}">
        </div>
        
        <div class="extension-action-row mb-2" ${!action.extensionId || action.extensionId === "manual" ? 'style="display:none"' : ""}>
          <label class="form-label small">${t("label_presetAction", "预设动作")}:</label>
          <select class="form-select form-select-sm extension-action-selector" data-chain-key="${chainKey}" data-action-index="${index}">
            <option value="">${t("placeholder_selectActionTemplate", "-- 选择动作模板 --")}</option>
            <option value="custom">${t("option_customMessage", "自定义消息")}</option>
          </select>
        </div>
        
        <div class="extension-message-row">
          <label class="form-label small">${t("label_messageContent", "消息内容")}:</label>
          <textarea class="form-control form-control-sm extension-message-input" data-param="message" rows="3" placeholder="${t("placeholder_messageJson", '消息内容 (JSON格式，如: {"action": "toggle"})')}">${action.message ? escapeHtmlAttr(JSON.stringify(action.message, null, 2)) : ""}</textarea>
        </div>
        <div class="form-text small">${t("hint_callExtension", "向另一个扩展发送消息；仅当目标扩展允许外部消息（externally_connectable）时才生效，多数扩展不支持，可能没有反应。")}</div>
      </div>
    `;
  } else if (action.type === ACTION_TYPES.EXECUTE_COMMAND) {
    return `
      <div class="mt-2">
        <div class="row g-2 mb-2">
          <div class="col-md-6">
            <label class="form-label small">${t("label_selectExtension", "选择扩展")}:</label>
            <select class="form-select form-select-sm command-extension-selector" data-chain-key="${chainKey}" data-action-index="${index}">
              <option value="">${t("label_selectExtension", "选择扩展")}</option>
            </select>
          </div>
        </div>
        
        <div class="row g-2">
          <div class="col">
            <label class="form-label small">${t("label_selectCommand", "选择命令")}:</label>
            <div class="input-group input-group-sm">
              <select class="form-select form-select-sm command-selector" data-chain-key="${chainKey}" data-action-index="${index}">
                <option value="">${t("placeholder_selectCommand", "-- 选择命令 --")}</option>
              </select>
              <button class="btn btn-outline-secondary refresh-commands-btn" data-chain-key="${chainKey}" data-action-index="${index}" title="${t("tooltip_refreshCommands", "刷新命令列表")}">
                <i class="bi bi-arrow-clockwise"></i>
              </button>
            </div>
          </div>
        </div>
        <div class="form-text small">${t("hint_executeCommand", "选「本扩展」运行你自己的动作链；选其它扩展则是对它执行管理操作（启用/停用、卸载、打开选项等），不是触发该扩展自己的快捷键。")}</div>
      </div>
    `;
  } else if (action.type === ACTION_TYPES.OPEN_URL) {
    return `
      <div class="mt-2 var-field-group">
        <div class="row g-2">
          <div class="col-md-8">
            <label class="form-label small">${t("label_url", "网址")}:</label>
            <input type="text" inputmode="url" spellcheck="false" autocapitalize="off" class="form-control form-control-sm open-url-input" data-param="url" placeholder="${t("placeholder_urlExample", "网址 (如: https://example.com)")}"
                   value="${action.url ? escapeHtmlAttr(action.url) : ""}">
          </div>
          <div class="col-md-4">
            <label class="form-label small">${t("label_openIn", "打开方式")}:</label>
            <select class="form-select form-select-sm open-url-target" data-param="openIn">
              <option value="new" ${action.openIn !== "current" ? "selected" : ""}>${t("option_openIn_new", "新标签页")}</option>
              <option value="current" ${action.openIn === "current" ? "selected" : ""}>${t("option_openIn_current", "当前标签页")}</option>
            </select>
          </div>
        </div>
        ${renderVarChips()}
      </div>
    `;
  } else if (action.type === ACTION_TYPES.SHOW_NOTIFICATION) {
    return `
      <div class="mt-2 var-field-group">
        <label class="form-label small">${t("label_notifyText", "通知内容")}:</label>
        <input type="text" class="form-control form-control-sm" data-param="text" placeholder="{title}" title="${t("placeholder_notifyText", "要显示的通知文字")}"
               value="${action.text ? escapeHtmlAttr(action.text) : ""}">
        ${renderVarChips()}
      </div>
    `;
  } else if (action.type === ACTION_TYPES.RELOAD_PAGE) {
    return `<div class="mt-2">${renderActionSwitch(action, "bypassCache", "reload-bypass-cache-check", t("label_bypassCache", "强制刷新（忽略缓存）"))}</div>`;
  } else if ([ACTION_TYPES.COPY_URL, ACTION_TYPES.COPY_TEXT_FRAGMENT, ACTION_TYPES.COPY_AS_MARKDOWN].includes(action.type)) {
    return `<div class="mt-2">
      ${renderTrackingSwitch(action)}
      ${renderNoCopySwitch(action)}
    </div>`;
  } else if (action.type === ACTION_TYPES.COPY_TITLE || action.type === ACTION_TYPES.COPY_PAGE_HTML) {
    return `
      <div class="mt-2">
        ${renderNoCopySwitch(action)}
      </div>
    `;
  } else if (action.type === ACTION_TYPES.COPY_TEXT) {
    return `
      <div class="mt-2 var-field-group preset-field-group" data-preset-type="${ACTION_TYPES.COPY_TEXT}">
        <label class="form-label small">${t("label_copyText", "复制内容")}:</label>
        <textarea class="form-control form-control-sm copy-text-input preset-target-input" data-param="text" rows="2" placeholder="${t("placeholder_copyText", "如 {title} — {url}")}">${action.text ? escapeHtmlAttr(action.text) : ""}</textarea>
        ${renderActionPresets(ACTION_TYPES.COPY_TEXT, action.text)}
        ${renderVarChips()}
      </div>
    `;
  } else if (action.type === ACTION_TYPES.SPEAK_TEXT || action.type === ACTION_TYPES.SPEAK_SELECTION) {
    const speakText = action.type === ACTION_TYPES.SPEAK_TEXT;
    return `
      <div class="mt-2">
        ${speakText ? `
        <div class="mb-2 var-field-group">
          <label class="form-label small">${t("label_speakText", "朗读内容")}:</label>
          <textarea class="form-control form-control-sm speak-text-input" data-param="text" rows="2" placeholder="${t("placeholder_speakText", "要朗读的文字，支持变量如: {title} 或 {output}")}">${action.text ? escapeHtmlAttr(action.text) : ""}</textarea>
          ${renderVarChips()}
        </div>` : ""}
        <div class="row g-2 mb-2">
          <div class="col-md-6">
            <label class="form-label small">${t("label_ttsLang", "朗读语言")}:</label>
            <select class="form-select form-select-sm tts-lang-select" data-param="lang">
              ${generateLanguageOptions(action.lang || "auto")}
            </select>
          </div>
          <div class="col-md-6">
            <label class="form-label small">${t("label_ttsSpeed", "语速 (0.5x - 2.0x)")}:</label>
            <input type="number" class="form-control form-control-sm tts-rate-input" ${numberAttributes("rate", action.rate)}>
          </div>
        </div>
        ${speakText ? "" : renderPreferOutputSwitch(action)}
      </div>
    `;
  } else if (action.type === ACTION_TYPES.TRANSLATE_PAGE) {
    return `
      <div class="mt-2">
        <label class="form-label small">${t("label_targetLang", "目标语言")}:</label>
        <select class="form-select form-select-sm translate-page-lang-select" data-param="targetLang">
          ${generateLanguageOptions(action.targetLang || "auto")}
        </select>
      </div>
    `;
  } else if (action.type === ACTION_TYPES.SEARCH_SELECTION) {
    return `<div class="mt-2">${renderPreferOutputSwitch(action)}</div>`;
  } else if (action.type === ACTION_TYPES.CONFIRM) {
    return `
      <div class="mt-2">
        <div class="row g-2 mb-2">
          <div class="col-md-7">
            <label class="form-label small">${t("label_confirmText", "询问文字")}:</label>
            <input type="text" class="form-control form-control-sm confirm-text-input" data-param="text" placeholder="${t("placeholder_confirmText", "如：确定要关闭其他标签页吗？")}"
                   value="${action.text ? escapeHtmlAttr(action.text) : ""}">
          </div>
          ${renderElseChainSelect()}
        </div>
        <div class="form-text small">${t("helpPurpose_confirm")}</div>
      </div>
    `;
  } else if (action.type === ACTION_TYPES.IF_URL_MATCHES || action.type === ACTION_TYPES.IF_OUTPUT_MATCHES) {
    const output = action.type === ACTION_TYPES.IF_OUTPUT_MATCHES;
    const placeholder = output
      ? t("placeholder_outputPattern", "输入关键词（多个用逗号隔开，如：有货, 降价）")
      : t("placeholder_pattern", "如 github.com, bilibili.com（多个用逗号隔开）");
    return `
      <div class="mt-2">
        <div class="row g-2">
          <div class="col-md-7">
            <label class="form-label small">${t("label_pattern", "匹配规则")}:</label>
            <input type="text" class="form-control form-control-sm" data-param="pattern" placeholder="${escapeHtmlAttr(placeholder)}"
                   value="${escapeHtmlAttr(action.pattern || "")}">
          </div>
          ${renderElseChainSelect()}
        </div>
        ${output ? renderActionSwitch(action, "negate", "condition-negate-check", t("label_negateMatch", "反向匹配（不包含时才继续）")) : ""}
      </div>
    `;
  } else if (action.type === ACTION_TYPES.IF_HAS_SELECTION) {
    return `
      <div class="mt-2">
        <div class="row g-2">
          <div class="col-md-7">
            <div class="form-text small mt-2">${t("hint_hasSelection", "若当前页面有选中文字则继续，并把它作为上一步结果 {output} 传给后续步骤。")}</div>
          </div>
          ${renderElseChainSelect()}
        </div>
      </div>
    `;
  } else if (action.type === ACTION_TYPES.RUN_CHAIN) {
    return `
      <div class="mt-2">
        <div class="row g-2 mb-2">
          <div class="col">
            <label class="form-label small">${t("label_runChain", "选择动作链")}:</label>
            <select class="form-select form-select-sm run-chain-select" data-param="chainKey">
              <option value="">${t("placeholder_selectChain", "-- 选择动作链 --")}</option>
            </select>
          </div>
        </div>
        ${renderActionSwitch({ ...action, passOutput: action.passOutput !== false }, "passOutput", "run-chain-pass-check", t("workflow_passOutput", "把本链的结果传给下一条链（可用 {output} 引用）"))}
      </div>
    `;
  } else if ([ACTION_TYPES.EXTRACT_ALL_LINKS, ACTION_TYPES.EXTRACT_ALL_IMAGES, ACTION_TYPES.EXTRACT_EMAILS].includes(action.type)) {
    return `
      <div class="mt-2">
        ${renderNoCopySwitch(action)}
        <div class="form-text small">${t("hint_extractNoCopy", "模板里把多个提取结果合并后再复制时勾选，避免中间结果先占一次剪贴板并弹出误导的「已复制」。")}</div>
      </div>
    `;
  } else if (action.type === ACTION_TYPES.COPY_ALL_TABS) {
    return `
      <div class="mt-2">
        <div class="row g-2 align-items-center mb-2">
          <div class="col-md-6">
            <label class="form-label small">${t("label_copyTabsFormat", "输出格式")}:</label>
            <select class="form-select form-select-sm copy-tabs-format-select" data-param="format">
              <option value="markdown" ${(action.format || "markdown") === "markdown" ? "selected" : ""}>Markdown (- [title](url))</option>
              <option value="urls" ${action.format === "urls" ? "selected" : ""}>URLs</option>
              <option value="titles" ${action.format === "titles" ? "selected" : ""}>Title - URL</option>
            </select>
          </div>
        </div>
        ${renderActionSwitch(action, "deduplicate", "copy-tabs-dedup-check", t("label_deduplicateTabs", "去除重复网址"))}
        ${renderNoCopySwitch(action)}
      </div>
    `;
  } else if (action.type === ACTION_TYPES.BATCH_DOWNLOAD) {
    const hasLinkSource = previousType === ACTION_TYPES.EXTRACT_FILE_LINKS || previousType === ACTION_TYPES.EXTRACT_ALL_IMAGES;
    const hint = hasLinkSource ? t("helpPurpose_batch_download") : t("fileSourceHint");
    return `<div class="preset-field-group" data-preset-type="${ACTION_TYPES.BATCH_DOWNLOAD}">
      <label class="form-label">${escapeHtmlAttr(t("fileTypes"))}</label>
      <input type="text" dir="ltr" class="form-control form-control-sm file-types-input preset-target-input" data-param="defaultValue" required
             spellcheck="false" autocapitalize="none" aria-describedby="step-${index}-file-hint"
             placeholder="${FILE_EXTENSION_EXAMPLE}" value="${escapeHtmlAttr(action.defaultValue || "")}">
      ${renderActionPresets(ACTION_TYPES.BATCH_DOWNLOAD, action.defaultValue)}
      <div id="step-${index}-file-hint" class="form-text">${escapeHtmlAttr(hint)}</div>
    </div>`;
  } else if (action.type === ACTION_TYPES.PROMPT_INPUT) {
    return `
      <div class="mt-2">
        <div class="row g-2 mb-2">
          <div class="col-md-7 var-field-group">
            <label class="form-label small">${t("label_promptText", "弹窗提示语")}:</label>
            <input type="text" class="form-control form-control-sm prompt-text-input" data-param="text" placeholder="${t("placeholder_promptText", "如：请输入搜索关键词")}"
                   value="${action.text ? escapeHtmlAttr(action.text) : ""}">
          </div>
          <div class="col-md-5">
            <label class="form-label small">${t("label_promptDefault", "默认填入值 (可选)")}:</label>
            <input type="text" class="form-control form-control-sm prompt-default-input" data-param="defaultValue" placeholder="{selection}"
                   value="${action.defaultValue ? escapeHtmlAttr(action.defaultValue) : ""}">
          </div>
        </div>
        <div class="row g-2">
          <div class="col-md-7">
            <div class="form-text small">${t("hint_promptInput", "运行时弹窗让你输入文字，输入的内容会作为上一步结果 {output} 传给后续步骤。")}</div>
          </div>
          ${renderElseChainSelect()}
        </div>
      </div>
    `;
  } else if (action.type === ACTION_TYPES.CLICK_ELEMENT) {
    return `
      <div class="mt-2">
        <div class="row g-2">
          <div class="col-md-7">
            ${renderSelectorPickerField(chainKey, index, action)}
          </div>
          <div class="col-md-5">
            <label class="form-label small">${t("label_buttonTextFallback", "按钮文字备选 (可选)")}:</label>
            <input type="text" class="form-control form-control-sm dom-textmatch-input" data-param="textMatch" placeholder="${t("placeholder_buttonText", "如：展开全文 / Next")}"
                   value="${action.textMatch ? escapeHtmlAttr(action.textMatch) : ""}">
          </div>
        </div>
      </div>
    `;
  } else if (action.type === ACTION_TYPES.FILL_INPUT) {
    return `
      <div class="mt-2">
        <div class="mb-2">
          ${renderSelectorPickerField(chainKey, index, action)}
        </div>
        <div class="var-field-group">
          <label class="form-label small">${t("label_fillValue", "填入内容")}:</label>
          <textarea class="form-control form-control-sm dom-fill-text-input" data-param="text" rows="2" placeholder="${t("placeholder_fillValue", "支持模板变量，如 {clipboard} 或 {output}")}">${action.text ? escapeHtmlAttr(action.text) : ""}</textarea>
          ${renderVarChips()}
        </div>
      </div>
    `;
  } else if (action.type === ACTION_TYPES.EXTRACT_SELECTOR) {
    return `
      <div class="mt-2">
        <div class="mb-2 preset-field-group" data-preset-type="${ACTION_TYPES.EXTRACT_SELECTOR}">
          ${renderSelectorPickerField(chainKey, index, action, "preset-target-input")}
          ${renderActionPresets(ACTION_TYPES.EXTRACT_SELECTOR, action.selector)}
        </div>
        <div class="row g-2 align-items-center mb-2">
          <div class="col-md-6">
            <label class="form-label small">${t("label_extractFormat", "输出格式")}:</label>
            <select class="form-select form-select-sm extract-format-select" data-param="format">
              <option value="text" ${action.format !== "markdown" ? "selected" : ""}>${t("option_extractFormat_text", "纯文本")}</option>
              <option value="markdown" ${action.format === "markdown" ? "selected" : ""}>${t("option_extractFormat_markdown", "Markdown（保留标题、链接、代码块与表格）")}</option>
            </select>
          </div>
        </div>
        ${renderNoCopySwitch(action)}
      </div>
    `;
  } else if (action.type === ACTION_TYPES.CAPTURE_SCREENSHOT) {
    return `
      <div class="mt-2">
        <label class="form-check form-switch">
          <input class="form-check-input" data-param="fullPage" type="checkbox" ${action.fullPage ? "checked" : ""}>
          <span class="form-check-label small">${t("label_fullPageScreenshot", "滚动拼接整页长截图")}</span>
        </label>
      </div>
    `;
  } else if (action.type === ACTION_TYPES.TILE_WINDOW) {
    const pos = tilePosition(action.position);
    return `
      <div class="mt-2">
        <div class="row g-2">
          <div class="col-md-6">
            <label class="form-label small">${t("label_tilePosition", "贴靠位置")}:</label>
            <select class="form-select form-select-sm tile-position-select" data-param="position">
              <option value="left" ${pos === "left" ? "selected" : ""}>${t("option_tile_left", "左半屏")}</option>
              <option value="right" ${pos === "right" ? "selected" : ""}>${t("option_tile_right", "右半屏")}</option>
              <option value="top" ${pos === "top" ? "selected" : ""}>${t("option_tile_top", "上半屏")}</option>
              <option value="bottom" ${pos === "bottom" ? "selected" : ""}>${t("option_tile_bottom", "下半屏")}</option>
            </select>
          </div>
        </div>
      </div>
    `;
  } else if (action.type === ACTION_TYPES.HIGHLIGHT_TEXT) {
    return `
      <div class="mt-2 var-field-group">
        <label class="form-label small">${t("label_highlightKeywords", "高亮关键词（多个用逗号隔开，留空则清除高亮）")}:</label>
        <textarea class="form-control form-control-sm highlight-keywords-input" data-param="text" rows="2" placeholder="${escapeHtmlAttr(t("placeholder_highlightKeywords", "如：免费, 折扣 或 {output}"))}">${escapeHtmlAttr(action.text || "")}</textarea>
        ${renderVarChips()}
      </div>
    `;
  } else if (action.type === ACTION_TYPES.SHOW_QRCODE) {
    return `
      <div class="mt-2 var-field-group">
        <label class="form-label small">${t("label_qrText", "二维码内容（留空则编码当前网页网址）")}:</label>
        <input type="text" class="form-control form-control-sm qr-text-input" data-param="text" placeholder="{url}"
               value="${action.text ? escapeHtmlAttr(action.text) : ""}">
        ${renderVarChips()}
        ${renderTrackingSwitch(action)}
      </div>
    `;
  } else if (action.type === ACTION_TYPES.OPEN_MULTIPLE_URLS) {
    return `
      <div class="mt-2">
        <div class="mb-2 var-field-group">
          <label class="form-label small">${t("label_multiUrlsText", "网址来源文本（每行或文本中的链接）")}:</label>
          <textarea class="form-control form-control-sm multi-urls-input" data-param="text" rows="2" placeholder="{clipboard}">${escapeHtmlAttr(action.text ?? "{clipboard}")}</textarea>
          ${renderVarChips()}
        </div>
        <div class="row g-2">
          <div class="col-md-5">
            <label class="form-label small">${t("label_maxTabs", "单次最多打开标签数")}:</label>
            <input type="number" class="form-control form-control-sm" ${numberAttributes("maxTabs", action.maxTabs)}>
          </div>
        </div>
      </div>
    `;
  } else if (action.type === ACTION_TYPES.TOGGLE_AUTO_SCROLL) {
    const speed = autoScrollSpeed(action.speed);
    return `
      <div class="mt-2">
        <div class="row g-2">
          <div class="col-md-6">
            <label class="form-label small">${t("label_scrollSpeed", "滚动速度")}:</label>
            <select class="form-select form-select-sm auto-scroll-speed-select" data-param="speed">
              <option value="slow" ${speed === "slow" ? "selected" : ""}>${t("option_scrollSpeed_slow", "慢速（精读）")}</option>
              <option value="medium" ${speed === "medium" ? "selected" : ""}>${t("option_scrollSpeed_medium", "中速（常规）")}</option>
              <option value="fast" ${speed === "fast" ? "selected" : ""}>${t("option_scrollSpeed_fast", "快速（速览）")}</option>
            </select>
          </div>
        </div>
      </div>
    `;
  } else if (action.type === ACTION_TYPES.RESIZE_WINDOW) {
    const { width: w, height: h } = windowSize(action);
    return `
      <div class="mt-2 preset-field-group" data-preset-type="${ACTION_TYPES.RESIZE_WINDOW}">
        <div class="row g-2 mb-2">
          <div class="col-md-5">
            <label class="form-label small">${t("label_windowWidth", "宽度 (px)")}:</label>
            <input type="number" class="form-control form-control-sm" ${numberAttributes("width", action.width)}>
          </div>
          <div class="col-md-5">
            <label class="form-label small">${t("label_windowHeight", "高度 (px)")}:</label>
            <input type="number" class="form-control form-control-sm" ${numberAttributes("height", action.height)}>
          </div>
        </div>
        ${renderActionPresets(action.type, w + "×" + h)}
      </div>
    `;
  } else if (action.type === ACTION_TYPES.MEDIA_TRANSFORM) {
    const mode = ["mirror", "rotate90", "reset"].includes(action.mode) ? action.mode : "mirror";
    return `
      <div class="mt-2">
        <div class="row g-2">
          <div class="col-md-6">
            <label class="form-label small">${t("label_videoTransform", "画面变换")}:</label>
            <select class="form-select form-select-sm media-transform-select" data-param="mode">
              <option value="mirror" ${mode === "mirror" ? "selected" : ""}>${t("option_transform_mirror", "水平镜像翻转")}</option>
              <option value="rotate90" ${mode === "rotate90" ? "selected" : ""}>${t("option_transform_rotate90", "顺时针旋转 90°")}</option>
              <option value="reset" ${mode === "reset" ? "selected" : ""}>${t("option_transform_reset", "恢复正常")}</option>
            </select>
          </div>
        </div>
      </div>
    `;
  } else if (action.type === ACTION_TYPES.SPEED_READ_RSVP) {
    return `
      <div class="mt-2">
        <div class="row g-2">
          <div class="col-md-5">
            <label class="form-label small">${t("label_rsvpWpm", "阅读速度 (WPM)")}:</label>
            <input type="number" class="form-control form-control-sm" ${numberAttributes("wpm", action.wpm)}>
          </div>
        </div>
      </div>
    `;
  } else if ([
    ACTION_TYPES.PICK_COLOR, ACTION_TYPES.PICK_IMAGE_URL, ACTION_TYPES.INSPECT_FONT, ACTION_TYPES.MEASURE_ELEMENT,
    ACTION_TYPES.EXTRACT_PAGE_SEO, ACTION_TYPES.DETECT_TECH_STACK,
  ].includes(action.type)) {
    return `
      <div class="mt-2">
        ${renderNoCopySwitch(action)}
      </div>
    `;
  } else if (action.type === ACTION_TYPES.INJECT_CSS) {
    return `
      <div class="mt-2 preset-field-group" data-preset-type="${ACTION_TYPES.INJECT_CSS}">
        <label class="form-label small">${t("label_customCss", "自定义 CSS 样式（再次运行可切换移除）")}:</label>
        <textarea class="form-control form-control-sm dom-css-input preset-target-input" data-param="css" spellcheck="false" autocapitalize="off" rows="3" placeholder="aside, .ads { display: none !important; }">${action.css ? escapeHtmlAttr(action.css) : ""}</textarea>
        ${renderActionPresets(ACTION_TYPES.INJECT_CSS, action.css)}
      </div>
    `;
  } else if (action.type === ACTION_TYPES.OPEN_INCOGNITO_WINDOW) {
    return `
      <div class="mt-2">
        ${renderActionSwitch(action, "openCurrentUrl", "incognito-current-check", t("label_incognitoCurrent", "在新窗口中打开当前网页"))}
        <div class="form-text small">${t("hint_incognitoCurrent", "不勾选时打开空白窗口。如需继续执行后续动作，请允许扩展在无痕模式下运行。")}</div>
      </div>
    `;
  } else if (action.type === ACTION_TYPES.OPEN_BROWSER_PAGE) {
    return `
      <div class="mt-2">
        <label class="form-label small">${t("label_browserPage", "浏览器页面")}:</label>
        <select class="form-select form-select-sm browser-page-select" data-param="page">
          ${BROWSER_PAGE_OPTIONS.map((page) => `<option value="${page}" ${browserPageKey(action.page) === page ? "selected" : ""}>${escapeHtmlAttr(browserPageLabel(page))}</option>`).join("")}
        </select>
      </div>
    `;
  } else if (action.type === ACTION_TYPES.OPEN_TOP_SITES) {
    return `
      <div class="mt-2">
        <label class="form-label small">${t("actionName_open_top_sites", "打开最常访问的网站")}:</label>
        <input type="number" class="form-control form-control-sm top-sites-count-input" ${numberAttributes("count", action.count)}>
      </div>
    `;
  } else if (action.type === ACTION_TYPES.WAIT_FOR_NAVIGATION) {
    return `
      <div class="mt-2">
        <label class="form-label small">${t("label_navigationTimeout", "最长等待时间")}</label>
        <div class="input-group input-group-sm">
          <input type="number" class="form-control form-control-sm wait-nav-timeout-input" ${numberAttributes("timeoutMs", action.timeoutMs)}>
          <span class="input-group-text">${t("label_ms", "毫秒")}</span>
        </div>
      </div>
    `;
  } else if (action.type === ACTION_TYPES.AI_SUMMARIZE) {
    return renderAiControls(action,
      { field: "summaryLang", className: "ai-summary-lang-select", label: t("label_summaryLang", "总结语言") },
      { field: "format", className: "ai-summary-format-select", label: t("label_summaryFormat", "总结形式") },
      {
        concise: t("opt_format_concise", "简明扼要"),
        bullets: t("opt_format_bullets", "要点列表 (Bullets)"),
        detailed: t("opt_format_detailed", "详细内容"),
        one_sentence: t("opt_format_oneSentence", "一句话概括"),
      });
  } else if (action.type === ACTION_TYPES.AI_EXPLAIN) {
    return renderAiControls(action,
      { field: "explainLang", className: "ai-explain-lang-select", label: t("label_explainLang", "解释语言") },
      { field: "style", className: "ai-explain-style-select", label: t("label_explainStyle", "解释风格") },
      {
        concise: t("opt_style_concise", "简明扼要"),
        simple: t("opt_style_simple", "通俗浅显 (适合初学者)"),
        technical: t("opt_style_technical", "深入原理 (技术细节)"),
        analogy: t("opt_style_analogy", "生动类比"),
      });
  } else if (action.type === ACTION_TYPES.AI_TRANSLATE) {
    return renderAiControls(action,
      { field: "targetLang", className: "ai-target-lang-select", label: t("label_targetLang", "目标语言") },
      { field: "style", className: "ai-translate-style-select", label: t("label_translateStyle", "翻译风格") },
      {
        natural: t("opt_trans_natural", "自然流畅"),
        formal: t("opt_trans_formal", "正式书面"),
        literal: t("opt_trans_literal", "直译严谨"),
      });
  }
  return ""; // For other action types, no additional controls
}

// Escape a string for safe use inside an HTML attribute value
function escapeHtmlAttr(value) {
  return String(value).replace(/&/g, "&amp;").replace(/"/g, "&quot;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
}

function buildOwnCommands() {
  return shortcutCommands().filter(cmd => commandShortcuts.has(cmd.id)).map(cmd => ({
    command: cmd.id,
    name: cmd.target ? cmd.name : cmd.label,
    description: cmd.n ? t(`cmd_execute_chain_${cmd.n}`, cmd.label) : t("menu_executeDefault", cmd.label),
    shortcut: cmd.shortcut,
  }));
}

function buildManagementCommands(targetExt) {
  return managementCommandIds(targetExt).map(command => {
    switch (command) {
      case "toggle_enabled": return { command, name: t("cmd_toggle_extension_name", "Toggle extension"),
        description: t("cmd_toggle_extension_desc", `Toggle ${targetExt.name} enabled state`, [targetExt.name]) };
      case "uninstall_extension": return { command, name: t("cmd_uninstall_extension_name", "Uninstall extension"),
        description: t("cmd_uninstall_extension_desc", `Uninstall ${targetExt.name} (confirmation required)`, [targetExt.name]) };
      case "open_options": return { command, name: t("cmd_open_options_name", "Open options"),
        description: t("cmd_open_options_desc", `Open ${targetExt.name} options page`, [targetExt.name]) };
      case "open_details": return { command, name: t("cmd_open_details_name", "Open details"),
        description: t("cmd_open_details_desc", `View ${targetExt.name} in extensions page`, [targetExt.name]) };
      case "open_homepage": return { command, name: t("cmd_open_homepage_name", "Open homepage"),
        description: t("cmd_open_homepage_desc", `Visit ${targetExt.name} website`, [targetExt.name]) };
      case "reload_dev_extension": return { command, name: t("cmd_reload_dev_name", "Reload dev extension"),
        description: t("cmd_reload_dev_desc", `Reload dev extension ${targetExt.name}`, [targetExt.name]) };
      case "launch_app": return { command, name: t("cmd_launch_app_name", "Launch app"),
        description: t("cmd_launch_app_desc", `Launch Chrome app ${targetExt.name}`, [targetExt.name]) };
      case "open_store_page": return { command, name: t("cmd_open_store_name", "Open store page"),
        description: t("cmd_open_store_desc", `View ${targetExt.name} in Chrome Web Store`, [targetExt.name]) };
    }
  });
}

function populateCommandSelector(selector, commands, selected) {
  selector.length = 1;
  for (const cmd of commands) {
    let label = cmd.name;
    if (cmd.description && cmd.description !== label) label += " - " + cmd.description;
    if (cmd.shortcut) label += " (" + cmd.shortcut + ")";
    selector.add(new Option(label, cmd.command));
  }
  if (selected === "show_extension_info") selected = "open_details";
  if (selected === "_execute_action") selected = "execute_default_chain";
  if (selected && !commands.some(cmd => cmd.command === selected)) {
    const unavailable = new Option(t("error_unknown_command", "Unknown command: " + selected, [selected]), selected);
    unavailable.disabled = true;
    selector.add(unavailable);
  }
  selector.value = selected || "";
}

async function initializeExtensionSelectors(root, refresh = false) {
  const selectors = root.querySelectorAll(".extension-selector, .command-extension-selector");
  if (!selectors.length) return;
  const withCommands = !!root.querySelector(".command-extension-selector");
  try {
    if (refresh && withCommands) await refreshCommandShortcuts();
    const installed = await chrome.management.getAll();
    const extensions = installed.filter(ext => ext.id !== chrome.runtime.id && (ext.type === "extension" || ext.isApp))
      .sort((a, b) => a.name.localeCompare(b.name));
    const enabled = extensions.filter(ext => ext.enabled);
    for (const selector of selectors) {
      if (!selector.isConnected) continue;
      const { chainKey, actionIndex } = selector.dataset;
      const action = currentConfig.chains[chainKey].actions[actionIndex];
      const row = selector.closest(".action-config");
      const manage = selector.matches(".command-extension-selector");
      const previous = selector.value;
      selector.length = manage ? 1 : 2;
      const available = manage ? extensions : enabled;
      for (const ext of available) {
        const status = ext.enabled ? "" : " · " + t("trigger_off", "Off");
        selector.add(new Option(ext.name + " (" + ext.version + ")" + status, ext.id));
      }
      if (!manage) {
        const known = enabled.some(ext => ext.id === action.extensionId);
        selector.value = known ? action.extensionId : "manual";
        if (!refresh || previous !== selector.value) showExtensionTarget(row, known ? action.extensionId : "");
        continue;
      }
      selector.add(new Option(t("appName", "Hotkey Chain") + " (" + t("thisExtension", "This extension") + ")", chrome.runtime.id));
      const command = row.querySelector(".command-selector");
      if (refresh && action.extensionId === "" && !action.command) {
        showMessage(t("toast_selectExtensionFirst", "Select an extension first"), true);
        return;
      }
      const render = id => {
        const ext = extensions.find(item => item.id === id);
        const commands = id === chrome.runtime.id ? buildOwnCommands() : ext ? buildManagementCommands(ext) : [];
        populateCommandSelector(command, commands, action.command);
      };
      const id = action.extensionId === "" && !action.command ? "" : action.extensionId || chrome.runtime.id;
      if (id && id !== chrome.runtime.id && !extensions.some(ext => ext.id === id)) {
        const missing = new Option(id, id);
        missing.disabled = true;
        selector.add(missing);
      }
      selector.value = id;
      render(id);
      selector.onchange = () => {
        action.extensionId = selector.value;
        action.command = "";
        render(selector.value);
        saveConfig();
      };
    }
    if (refresh) showMessage(withCommands ? t("toast_commandsRefreshed", "Commands refreshed")
      : t("toast_extensionsRefreshed", "Extensions refreshed", enabled.length));
  } catch (error) {
    console.error("Failed to load extensions:", error);
    showMessage(withCommands ? t("toast_refreshCommandsFailed", "Failed to refresh commands")
      : t("toast_refreshExtensionsFailed", "Failed to refresh extensions"), true);
  }
}

// 版本号从 manifest 读，不硬编码 —— 否则又多一处发版时会忘记改的数字
function renderFooterVersion() {
  const el = document.getElementById("footerVersion");
  if (!el) return;
  try {
    el.textContent = chrome.runtime.getManifest().version;
  } catch (e) {
    el.parentElement.style.display = "none"; // 读不到就别显示占位符
  }
}

function showRunNotice(notice, history) {
  let action = null;
  if (notice.canManageDownloads) action = { label: browserPageLabel("downloads"), onClick: openChromeDownloads };
  else if (history) action = { label: t("history_title", "Run History"), onClick: openRunHistoryModal };
  showMessage(notice.text, notice.failed, action, notice.warning);
}

// Execute chain
async function executeChain(chainKey) {
  return runFromOptions({ action: "executeChain", chainKey });
}

const runningPreviews = new Set();
async function runFromOptions(request) {
  const template = request.action === "executeTemplate";
  const id = template ? "template:" + request.templateKey : "chain:" + request.chainKey;
  if (runningPreviews.has(id)) return;
  runningPreviews.add(id);
  try {
    if (!template && !await flushSaveConfig()) return;
    const meta = template && findTemplateMeta(request.templateKey);
    const name = template ? (meta ? t(meta.nameKey, meta.fallback) : request.templateKey) : displayNameOf(request.chainKey);
    const me = await chrome.tabs.getCurrent();
    const res = await chrome.runtime.sendMessage({ ...request, windowId: me?.windowId, expectWebTab: true });
    const notice = runNotice(res, name);
    if (notice) return showRunNotice(notice, res?.errorCount != null);
    showMessage(template ? t("toast_templateSuccess", "模板已成功执行") : t("toast_chainExecuted", "已运行：$1", name));
  } catch (error) {
    console.error("Failed to execute chain:", error);
    showMessage(t("toast_executeFailed", "运行失败"), true);
  } finally {
    runningPreviews.delete(id);
  }
}

// Set default chain
async function setDefaultChain(chainKey) {
  currentConfig.defaultChain = chainKey;
  syncDefaultCheckboxState();
  await saveConfig({ full: true, immediate: true });
  renderMainView();
  if (!document.getElementById("preferencesDialog").open) showMessage(t("toast_defaultSet", "默认链已设置"));
}

// Add new chain
async function addNewChain(chain = { name: t("newChain_defaultName", "新动作链"), actions: [] }) {
  const chainKey = await addToLibrary({ action: "addChain", chain });
  if (!chainKey) return;
  showMessage(t("toast_newChainAdded", "新链已添加"));
  editChain(chainKey);
  document.getElementById("chainNameInput").select();
}

async function addToLibrary(request) {
  try {
    const result = await requestChainAddition(request);
    if (!result) return;
    const { chainKey, entries } = result;
    // Chrome may deliver the storage change before or after the message response.
    if (!Object.hasOwn(currentConfig.chains, chainKey)) {
      prependChainEntries(currentConfig, entries);
      for (const [key] of entries) knownChainKeys.add(key);
      renderMainView();
    }
    if (libraryFiltered() && !libraryResults().includes(chainKey)) clearLibraryFilters();
    return chainKey;
  } catch (error) {
    showMessage(t("toast_saveFailed", "保存失败: $1", error.message), true);
  }
}

// State for template gallery modal
let currentTemplateCategory = "all";
let templateSearchQuery = "";

function renderTemplateCategories(matches) {
  const filters = document.getElementById("templateCategoryFilters");
  const select = document.getElementById("templateCategorySelect");
  select.replaceChildren();
  filters.innerHTML = Object.entries(TEMPLATE_CATEGORIES)
    .map(([key, category]) => {
      const label = t(category.nameKey, category.fallback);
      const active = currentTemplateCategory === key;
      const count = key === "all" ? matches.length : matches.filter((tpl) => tpl.category === key).length;
      select.add(new Option(`${label} (${count})`, key, false, active));
      return `
        <button type="button" class="category-filter-btn ${active ? "active" : ""}" data-category="${key}" aria-pressed="${active}">
          <i class="bi ${category.icon}" aria-hidden="true"></i>
          <span>${escapeHtmlAttr(label)}</span>
          <span class="category-count">${count}</span>
        </button>
      `;
    })
    .join("");
}

function renderTemplateGallery() {
  const container = document.getElementById("templateCardsContainer");
  const emptyState = document.getElementById("templateEmptyState");
  const matches = searchTemplates(CHAIN_TEMPLATES, templateSearchQuery, t);
  renderTemplateCategories(matches);
  const filtered = currentTemplateCategory === "all"
    ? matches
    : matches.filter((tpl) => tpl.category === currentTemplateCategory);

  document.getElementById("templateResultCount").textContent = `${filtered.length} / ${CHAIN_TEMPLATES.length}`;
  container.parentElement.scrollTop = 0;
  if (filtered.length === 0) {
    container.innerHTML = "";
    if (emptyState) emptyState.classList.remove("d-none");
    return;
  }

  if (emptyState) emptyState.classList.add("d-none");

  container.innerHTML = filtered
    .map((tpl) => {
      const name = t(tpl.nameKey, tpl.fallback);
      const desc = t(tpl.descKey, tpl.descFallback);
      const catInfo = TEMPLATE_CATEGORIES[tpl.category];
      const catLabel = catInfo ? t(catInfo.nameKey, catInfo.fallback) : tpl.category;
      const actions = tpl.build(t);

      const actionFlowHtml = actions
        .map((act, idx) => {
          const actName = (ACTION_NAMES[act.type] && ACTION_NAMES[act.type]()) || act.type;
          const arrowHtml =
            idx < actions.length - 1
              ? `<i class="bi bi-chevron-right template-flow-arrow" aria-hidden="true"></i>`
              : "";
          return `
            <span class="template-flow-pill" title="${escapeHtmlAttr(actName)}">
              ${actionTile(act.type, "tiny")}
              <span>${escapeHtmlAttr(actName)}</span>
            </span>
            ${arrowHtml}
          `;
        })
        .join("");

      const companion = tpl.companion;
      const countText = t("tmpl_gallery_actions_count", "$1 个动作", actions.length + (companion?.build(t).length || 0));
      const linkedName = companion && t(companion.nameKey, companion.fallback);
      const runText = escapeHtmlAttr(t("tmpl_gallery_run_now", "试跑"));

      return `
        <article class="template-card" data-cat="${tpl.category}" data-template-key="${tpl.key}">
          <div class="template-card-top">
            <div class="template-card-icon"><i class="bi ${tpl.icon}" aria-hidden="true"></i></div>
            <h5 class="template-card-title">${escapeHtmlAttr(name)}</h5>
          </div>
          <div class="template-card-meta">
            <span class="template-badge-cat">${escapeHtmlAttr(catLabel)}</span>
            <span class="template-card-count">${escapeHtmlAttr(countText)}</span>
            ${(tpl.requiresAi || tpl.category === "ai") ? `<span class="badge ai-chip"><i class="bi bi-cpu me-1" aria-hidden="true"></i>${escapeHtmlAttr(t("badge_requiresAi", "需浏览器内置 AI"))}</span>` : ""}
          </div>
          <p class="template-card-desc">${escapeHtmlAttr(desc)}</p>
          <div class="template-actions-flow">${actionFlowHtml}
            ${companion ? `<span class="template-flow-pill" title="${escapeHtmlAttr(t(companion.descKey, companion.descFallback))}">
              <i class="bi bi-diagram-2" aria-hidden="true"></i> ${escapeHtmlAttr(linkedName)}</span>` : ""}
          </div>
          <div class="template-card-actions">
            <button type="button" class="btn btn-sm template-run-btn" data-template-key="${tpl.key}">
              <i class="bi bi-play-fill me-1" aria-hidden="true"></i>${runText}
            </button>
            <button type="button" class="btn btn-outline-primary btn-sm template-customize-btn" data-template-key="${tpl.key}" title="${escapeHtmlAttr(t("tmpl_gallery_add_and_edit", "添加并改参数"))}">
              <i class="bi bi-pencil me-1" aria-hidden="true"></i>${escapeHtmlAttr(t("tmpl_gallery_add_and_edit", "添加并改参数"))}
            </button>
            <button type="button" class="btn btn-primary btn-sm template-add-btn template-use-btn" data-template-key="${tpl.key}" title="${escapeHtmlAttr(t("tmpl_gallery_add_direct", "直接添加"))}">
              <i class="bi bi-plus-lg me-1" aria-hidden="true"></i>${escapeHtmlAttr(t("tmpl_gallery_add_direct", "直接添加"))}
            </button>
          </div>
        </article>
      `;
    })
    .join("");
}

function runTemplateFromGallery(templateKey) {
  return runFromOptions({ action: "executeTemplate", templateKey });
}

// Create a new chain from a built-in template
async function addChainFromTemplate(templateKey, openEditor = false) {
  const chainKey = await addToLibrary({ action: "addTemplateToChains", templateKey });
  if (!chainKey) return;
  const gallery = document.getElementById("templateGalleryModal");
  const modal = gallery?.classList.contains("show") && bootstrap.Modal.getInstance(gallery);
  if (openEditor && modal) {
    gallery.addEventListener("hidden.bs.modal", () => editChain(chainKey), { once: true });
  }
  if (modal) modal.hide();
  if (openEditor) {
    showMessage(t("toast_newChainAdded", "新链已添加"));
    if (!modal) editChain(chainKey);
  } else {
    showMessage(t("toast_newChainAdded", "新链已添加"), false, {
      label: t("toast_chainAdded_actionRun", "立即运行"),
      onClick: () => executeChain(chainKey),
    });
  }
}

// Restore the built-in default action chains (replaces the entire config)
async function restoreDefaults() {
  const confirmed = confirm(t("confirm_restoreDefaults", "恢复默认动作链将替换当前全部动作链，确定继续？"));
  if (!confirmed) return;
  document.getElementById("preferencesDialog").close();
  try {
    const response = await chrome.runtime.sendMessage({ action: "resetToDefaults" });
    if (!response || response.success === false) {
      throw new Error((response && response.error) || "unknown error");
    }
    currentConfig = response.config;
    if (!currentConfig.chainOrder) currentConfig.chainOrder = Object.keys(currentConfig.chains);
    // The background already replaced storage; drop any pending local save so
    // its timer cannot overwrite the restored defaults with the old config.
    clearTimeout(saveConfigTimer);
    saveConfigDirty = false;
    pendingFullSave = false;
    pendingChainSaves.clear();
    knownChainKeys = new Set(Object.keys(currentConfig.chains || {}));
    showMainView();
    showMessage(t("toast_defaultsRestored", "已恢复默认动作链"));
  } catch (error) {
    console.error("Failed to restore defaults:", error);
    showMessage(t("toast_restoreDefaultsFailed", "恢复默认失败"), true);
  }
}

// Update chain name
function updateEditTitle(key) {
  const name = currentConfig.chains[key].name?.trim() || displayNameOf(key);
  document.getElementById("editChainTitle").textContent = t("edit_title", "编辑动作链") + ": " + name;
}

function updateChainName(chainKey, newName) {
  const chain = currentConfig.chains[chainKey];
  const name = newName.trim();
  if (chain.name === name) return;
  chain.name = name;
  updateEditTitle(chainKey);
  renderWorkflowMiniPipeline(chainKey);
  saveConfig();
}

// Update chain description
async function updateChainDescription(chainKey, newDescription) {
  currentConfig.chains[chainKey].description = newDescription;
  await saveConfig();
}

// Open Action Picker Modal (replaceIndex !== null switches to Replace Step mode)
function openActionPicker(chainKey, replaceIndex = null) {
  actionPickerTargetChainKey = chainKey;
  actionPickerReplaceIndex = Number.isInteger(replaceIndex) ? replaceIndex : null;
  resetActionPicker();
  document.getElementById("actionPickerModal").showModal();
}

function resetActionPicker() {
  document.getElementById("actionPickerCategorySelect").value = "all";
  document.getElementById("actionPickerSearchInput").value = "";
  renderPickerContents();
}

function renderPickerContents() {
  const replacing = actionPickerReplaceIndex !== null;
  const current = replacing ? currentConfig.chains[actionPickerTargetChainKey].actions[actionPickerReplaceIndex] : null;
  document.getElementById("actionPickerModalLabel").textContent = replacing
    ? t("actionPicker_replaceTitle", "更换动作")
    : t("actionPicker_title", "添加动作");
  const subtitle = document.getElementById("actionPickerSubtitle");
  subtitle.classList.toggle("d-block", replacing);
  subtitle.textContent = current
    ? ACTION_NAMES[current.type]?.() || current.type
    : t("actionPicker_subtitle", "搜索或按分类挑选，点击即可直接添加到动作序列末尾");

  const select = document.getElementById("actionPickerCategorySelect");
  const category = select.value || "all";
  loadActionCategories(select);
  select.value = category;
  renderActionPickerList();
}

function loadActionCategories(select) {
  select.replaceChildren(new Option(t("actionPicker_allCategories"), "all"));
  for (const key of Object.keys(ACTION_CATEGORIES)) select.add(new Option(ACTION_CATEGORY_LABELS[key](), key));
}

function normalizeActionSearch(text) {
  return normalizeSearchText(text).replaceAll("ı", "i").replace(/[ـً-ْ]/g, "")
    .replace(/(\d)\s*[x×]\s*(?=\d)/g, "$1×").trim().replace(/\s+/g, " ");
}

const FILE_EXTENSION_EXAMPLE = "pdf, zip, tar.gz";
const actionCatalog = new Map();
document.addEventListener("localechange", () => actionCatalog.clear());

function actionInfo(type) {
  if (actionCatalog.has(type)) return actionCatalog.get(type);
  const group = ACTION_CATEGORY_OF[type];
  const category = ACTION_CATEGORY_LABELS[group]();
  const name = ACTION_NAMES[type]();
  const purpose = t(`helpPurpose_${type}`);
  const example = t(`helpExample_${type}`);
  const label = normalizeActionSearch(name);
  const identity = `${label} ${type}`;
  const presetConfig = ACTION_VALUE_PRESETS[type];
  const presetTerms = presetConfig
    ? `${t(presetConfig.groupKey, presetConfig.groupFallback)} ${presetConfig.presets.map((preset) =>
      presetConfig.searchValues ? `${t(preset.key, preset.fallback)} ${preset.value}` : t(preset.key, preset.fallback)
    ).join(" ")}`
    : "";
  const parameters = type === ACTION_TYPES.OPEN_BROWSER_PAGE ? BROWSER_PAGE_OPTIONS.map(browserPageLabel).join(" ")
    : type === ACTION_TYPES.BATCH_DOWNLOAD ? `${t("fileTypes")} ${FILE_EXTENSION_EXAMPLE} ${presetTerms}`
    : presetTerms;
  const text = normalizeActionSearch(`${identity} ${category} ${purpose} ${example} ${parameters}`);
  const info = { type, category, name, purpose, example, label, identity, text };
  actionCatalog.set(type, info);
  return info;
}

function findActions(search, categoryFilter) {
  const query = normalizeActionSearch(search);
  const terms = query.split(/\s+/).map((term) => /^[a-z]{1,2}$/.test(term)
    ? new RegExp(`(?:^|[^a-z])${term}`)
    : term);
  const matchesTerms = fields => terms.every(term => typeof term === "string" ? fields.includes(term) : term.test(fields));
  const matches = [];
  const actions = categoryFilter === "all" ? Object.values(ACTION_CATEGORIES).flat() : ACTION_CATEGORIES[categoryFilter] || [];
  for (const type of actions) {
    const info = actionInfo(type);
    const { label, identity, text } = info;
    if (query && !matchesTerms(text)) continue;
    const rank = label === query || type === query || type.replaceAll("_", " ") === query ? 0
      : label.startsWith(query) ? 1
      : label.includes(query) ? 2
      : matchesTerms(identity) ? 3 : 4;
    matches.push({ ...info, rank });
  }
  return { matches: matches.sort((a, b) => a.rank - b.rank), total: actions.length };
}

function renderActionPickerList() {
  const select = document.getElementById("actionPickerCategorySelect");
  const { matches, total } = findActions(document.getElementById("actionPickerSearchInput").value, select.value);
  const container = document.getElementById("actionPickerListContainer");
  document.getElementById("actionPickerResultCount").textContent = `${matches.length} / ${total}`;
  document.getElementById("actionPickerEmptyState").classList.toggle("d-none", matches.length > 0);
  container.dataset.exact = String(matches[0]?.rank === 0 && matches[1]?.rank !== 0);
  container.parentElement.scrollTop = 0;
  container.innerHTML = matches
    .map(({ type, name, category, purpose }) => {
      const aiBadge = requiresAi(type)
        ? `<span class="badge ai-chip ms-1"><i class="bi bi-cpu me-1" aria-hidden="true"></i>${escapeHtmlAttr(t("badge_requiresAi", "需浏览器内置 AI"))}</span>`
        : "";
      return `
        <button type="button" class="action-picker-item" data-action-type="${escapeHtmlAttr(type)}">
          ${actionTile(type)}
          <span>
            <span class="action-picker-name">${escapeHtmlAttr(name)}</span>
            <span class="action-picker-cat">${escapeHtmlAttr(category)}</span>${aiBadge}
            <span class="picker-purpose">${escapeHtmlAttr(purpose)}</span>
          </span>
        </button>
      `;
    })
    .join("");
}

function createAction(actionType, index = 0) {
  const newAction = {
    type: actionType,
    delay: 200,
  };

  if (actionType === ACTION_TYPES.CALL_EXTENSION) {
    newAction.extensionId = "";
    newAction.message = {};
  } else if (actionType === ACTION_TYPES.EXECUTE_COMMAND) {
    newAction.command = "";
    newAction.extensionId = chrome?.runtime?.id || "";
  } else if (actionType === ACTION_TYPES.OPEN_URL) {
    newAction.url = "";
  } else if (actionType === ACTION_TYPES.SHOW_NOTIFICATION) {
    newAction.text = "";
  } else if (actionType === ACTION_TYPES.COPY_TEXT) {
    newAction.text = "{title}\n{url}";
  } else if (actionType === ACTION_TYPES.CONFIRM) {
    newAction.text = t("confirm_defaultText", "确定要继续吗？");
  } else if (actionType === ACTION_TYPES.OPEN_BROWSER_PAGE) {
    newAction.page = browserPageKey();
  } else if (actionType === ACTION_TYPES.IF_URL_MATCHES) {
    newAction.pattern = "";
  } else if (actionType === ACTION_TYPES.RUN_CHAIN) {
    newAction.chainKey = "";
  } else if (actionType === ACTION_TYPES.AI_TRANSLATE) {
    newAction.targetLang = "auto";
    newAction.style = "natural";
  } else if (actionType === ACTION_TYPES.AI_SUMMARIZE) {
    newAction.summaryLang = "auto";
    newAction.format = "concise";
  } else if (actionType === ACTION_TYPES.AI_EXPLAIN) {
    newAction.explainLang = "auto";
    newAction.style = "concise";
  } else if (actionType === ACTION_TYPES.SPEAK_TEXT || actionType === ACTION_TYPES.SPEAK_SELECTION) {
    newAction.lang = "auto";
    newAction.rate = actionNumber("rate");
    if (actionType === ACTION_TYPES.SPEAK_TEXT) newAction.text = index ? "{output}" : "{title}";
    else newAction.preferOutput = true;
  } else if (actionType === ACTION_TYPES.TRANSLATE_PAGE) {
    newAction.targetLang = "auto";
  } else if (actionType === ACTION_TYPES.SEARCH_SELECTION) {
    newAction.preferOutput = false;
  } else if (actionType === ACTION_TYPES.COPY_ALL_TABS) {
    newAction.format = "markdown";
  } else if (actionType === ACTION_TYPES.PROMPT_INPUT) {
    newAction.text = t("prompt_defaultText", "Enter value");
    newAction.defaultValue = "";
  } else if (actionType === ACTION_TYPES.IF_OUTPUT_MATCHES) {
    newAction.pattern = "";
  } else if (actionType === ACTION_TYPES.CLICK_ELEMENT) {
    newAction.selector = "";
    newAction.textMatch = "";
  } else if (actionType === ACTION_TYPES.FILL_INPUT) {
    newAction.selector = "";
    newAction.text = "";
  } else if (actionType === ACTION_TYPES.EXTRACT_SELECTOR) {
    newAction.selector = "";
  } else if (actionType === ACTION_TYPES.INJECT_CSS) {
    newAction.css = "";
    newAction.cssStepId = crypto.randomUUID();
  } else if (actionType === ACTION_TYPES.TILE_WINDOW) {
    newAction.position = tilePosition();
  } else if (actionType === ACTION_TYPES.HIGHLIGHT_TEXT) {
    newAction.text = "";
  } else if (actionType === ACTION_TYPES.SHOW_QRCODE) {
    newAction.text = "";
  } else if (actionType === ACTION_TYPES.OPEN_MULTIPLE_URLS) {
    newAction.text = "{clipboard}";
    newAction.maxTabs = actionNumber("maxTabs");
  } else if (actionType === ACTION_TYPES.TOGGLE_AUTO_SCROLL) {
    newAction.speed = autoScrollSpeed();
  } else if (actionType === ACTION_TYPES.RESIZE_WINDOW) {
    Object.assign(newAction, windowSize());
  } else if (actionType === ACTION_TYPES.MEDIA_TRANSFORM) {
    newAction.mode = "mirror";
  } else if (actionType === ACTION_TYPES.SPEED_READ_RSVP) {
    newAction.wpm = actionNumber("wpm");
  }

  return newAction;
}

function commitStepEdit(chainKey, index, selector = ".edit-tile-btn", immediate = false) {
  if (editingChainId === chainKey) {
    renderChainEdit(chainKey);
    if (currentConfig.chains[chainKey].actions.length) focusActionStep(index, selector);
    else document.getElementById("addActionBtn").focus();
  } else if (!editingChainId) {
    renderMainView();
  }
  return saveConfig({ chainKey, immediate });
}

async function addActionToChain(chainKey, actionType, replaceIndex = null) {
  const actions = currentConfig.chains[chainKey]?.actions;
  if (!actions || editingChainId !== chainKey) return;
  const index = replaceIndex ?? actions.length;
  const previous = actions[index];
  if (replaceIndex !== null && !previous) return;
  if (previous?.type === actionType) return focusActionStep(index);
  const action = createAction(actionType, index);
  if (previous) {
    action.delay = stepDelayMs(previous.delay);
    if (previous.continueOnError) action.continueOnError = true;
    if (previous.outputVar) action.outputVar = previous.outputVar;
    if (previous.elseChainKey && [ACTION_TYPES.CONFIRM, ACTION_TYPES.PROMPT_INPUT,
      ACTION_TYPES.IF_HAS_SELECTION, ACTION_TYPES.IF_URL_MATCHES, ACTION_TYPES.IF_OUTPUT_MATCHES].includes(actionType)) {
      action.elseChainKey = previous.elseChainKey;
    }
  }
  actions[index] = action;
  return commitStepEdit(chainKey, index, null);
}

function focusActionStep(index, selector) {
  const card = document.getElementById("chainEditConfig").children[index];
  if (!card) return;
  const field = card.querySelector(selector || ".action-parameters :is(input:not([type=hidden]), select, textarea):enabled")
    || card.querySelector(".action-delay-input");
  card.scrollIntoView({ block: "nearest" });
  field.focus();
  card.classList.add("action-highlight");
}

function removeAction(chainKey, index) {
  const actions = currentConfig.chains[chainKey]?.actions;
  if (!actions?.[index]) return;
  const [taken] = actions.splice(index, 1);
  commitStepEdit(chainKey, Math.min(index, actions.length - 1));
  const name = ACTION_NAMES[taken.type]?.() || taken.type;
  showMessage(t("toast_removedAction", "已移除动作「$1」", name), false, {
    label: t("toast_undo", "撤销"),
    onClick: () => {
      const latest = currentConfig.chains[chainKey]?.actions;
      if (!latest) return showMessage(t("launcher_notFound", "Action chain not found"), true);
      const position = Math.min(index, latest.length);
      latest.splice(position, 0, taken);
      commitStepEdit(chainKey, position, ".edit-tile-btn", true);
    },
  });
}

async function moveAction(chainKey, index, delta) {
  const actions = currentConfig.chains[chainKey]?.actions;
  const target = index + delta;
  if (!delta || !actions?.[index] || !actions[target]) return;
  const [item] = actions.splice(index, 1);
  actions.splice(target, 0, item);
  const move = delta < 0 ? ".move-action-up-btn" : ".move-action-down-btn";
  const boundary = target === 0 || target === actions.length - 1;
  return commitStepEdit(chainKey, target, boundary || Math.abs(delta) > 1 ? ".edit-tile-btn" : move, true);
}

async function duplicateAction(chainKey, index) {
  const actions = currentConfig.chains[chainKey]?.actions;
  if (!actions?.[index]) return;
  const clone = structuredClone(actions[index]);
  if (clone.type === ACTION_TYPES.INJECT_CSS) clone.cssStepId = crypto.randomUUID();
  actions.splice(index + 1, 0, clone);
  return commitStepEdit(chainKey, index + 1);
}

async function pickElementForAction(chainKey, index, triggerBtn) {
  const action = currentConfig.chains?.[chainKey]?.actions?.[index];
  if (!action) return;
  if (triggerBtn) triggerBtn.disabled = true;
  try {
    const win = await chrome.windows.getCurrent();
    const res = await chrome.runtime.sendMessage({
      action: "startElementPicker",
      pickerType: action.type,
      windowId: win && win.id,
    });
    if (res && res.reason === "noWebTab") {
      showMessage(t("toast_noWebTarget", "没有可作用的网页：请先打开一个网页标签页再运行"), true);
      return;
    }
    if (res && !res.cancelled && res.selector) {
      if (currentConfig.chains?.[chainKey]?.actions?.[index] !== action) return;
      const field = triggerBtn?.closest(".input-group")?.querySelector(".dom-selector-input");
      if (field?.isConnected) {
        field.value = res.selector;
        field.dispatchEvent(new Event("input", { bubbles: true }));
        field.focus({ preventScroll: true });
      } else {
        action.selector = res.selector;
        await saveConfig();
        if (editingChainId === chainKey) renderChainEdit(chainKey);
      }
      showMessage(t("toast_selectorPicked", "已填入选择器：$1", res.selector));
    }
  } catch (e) {
    showMessage(t("label_error", "错误"), true);
  } finally {
    if (triggerBtn) triggerBtn.disabled = false;
  }
}

async function openRunHistoryModal() {
  try {
    renderRunHistory(await readRunHistory());
    bootstrap.Modal.getOrCreateInstance(document.getElementById("runHistoryModal")).show();
  } catch {
    showMessage(t("transfer_failed", "Please try again."), true);
  }
}

function historyStatus(entry) {
  if (entry.status === "success" && (entry.issue || entry.steps?.some(step => step.status === "continued"))) return "continued";
  return entry.status || "success";
}

function syncHistoryTargets(chains) {
  for (const button of document.querySelectorAll("#runHistoryList .history-rerun-btn[data-chain-key]")) {
    button.hidden = !Object.hasOwn(chains, button.dataset.chainKey);
  }
}

function renderRunHistory(history, filter = "all") {
  const list = document.getElementById("runHistoryList");
  const filters = document.getElementById("historyFilters");
  const entries = Array.isArray(history) ? history.filter(Boolean) : [];
  const focused = document.activeElement;
  const focusedRow = focused.closest(".run-history-item")?.dataset.entry;
  const focusedFilter = filters.contains(focused) && focused.dataset.filter;
  document.getElementById("runHistoryEmpty").classList.toggle("d-none", !!entries.length);
  document.getElementById("clearRunHistoryBtn").classList.toggle("d-none", !entries.length);
  const labels = {
    all: t("sidepanel_filterAll", "All"),
    error: t("history_status_error", "Failed"),
    continued: t("history_status_continued", "Continued after error"),
    success: t("history_status_success", "Done"),
    cancelled: t("history_status_cancelled", "Stopped"),
    stopped: t("history_status_stopped", "Ended early"),
  };
  const matches = (entry, key) => key === "all" || historyStatus(entry) === key;
  if (!entries.some(entry => matches(entry, filter))) filter = "all";
  filters.replaceChildren();
  for (const [key, label] of Object.entries(labels)) {
    const count = entries.filter(entry => matches(entry, key)).length;
    if (!count) continue;
    const button = document.createElement("button");
    button.type = "button";
    button.dataset.filter = key;
    button.setAttribute("aria-pressed", String(filter === key));
    button.innerHTML = `${escapeHtmlAttr(label)} <span>${count}</span>`;
    button.onclick = () => {
      for (const item of filters.children) item.setAttribute("aria-pressed", String(item === button));
      for (const row of list.children) row.hidden = key !== "all" && row.dataset.status !== key;
      list.parentElement.scrollTop = 0;
    };
    filters.append(button);
  }

  const icons = { success: "check-circle-fill", error: "x-circle-fill", continued: "exclamation-circle-fill", cancelled: "stop-circle-fill", stopped: "skip-end-circle-fill" };
  const badge = status => {
    const key = Object.hasOwn(icons, status) ? status : "success";
    return `<span class="run-status-pill is-${key}"><i class="bi bi-${icons[key]}" aria-hidden="true"></i>${escapeHtmlAttr(labels[key])}</span>`;
  };
  const locale = document.documentElement.lang || undefined;
  const seconds = new Intl.NumberFormat(locale, { style: "unit", unit: "second", maximumFractionDigits: 2 });
  const duration = ms => escapeHtmlAttr(ms >= 1000 ? seconds.format(ms / 1000) : t("label_msValue", "$1ms", String(ms || 0)));
  const actionName = step => Object.hasOwn(ACTION_NAMES, step.type) ? ACTION_NAMES[step.type]() : step.name || step.type || "";
  const dates = new Intl.DateTimeFormat(locale, { dateStyle: "short", timeStyle: "medium" });
  const expanded = new Set([...list.querySelectorAll("details[open]")].map(el => el.closest("article").dataset.entry));
  list.innerHTML = entries.map(entry => {
    const steps = Array.isArray(entry.steps) ? entry.steps : [];
    const status = historyStatus(entry);
    const failure = steps.find(step => step.status === "error");
    const issue = entry.issue || failure || (entry.lastError || entry.failedStep
      ? { index: entry.failedStep, type: entry.failedAction, error: entry.lastError }
      : steps.find(step => step.status === "continued"));
    const reason = issue && runIssueText({ ...issue, name: actionName(issue) });
    const time = entry.ts ? dates.format(entry.ts) : "";
    const id = [entry.ts, entry.templateKey, entry.chainKey].join(":");
    const template = entry.templateKey && findTemplateMeta(entry.templateKey);
    const target = template ? `data-template-key="${escapeHtmlAttr(entry.templateKey)}"`
      : entry.chainKey ? `data-chain-key="${escapeHtmlAttr(entry.chainKey)}"` : "";
    return `<article class="run-history-item" data-entry="${escapeHtmlAttr(id)}" data-status="${escapeHtmlAttr(status)}" ${matches(entry, filter) ? "" : "hidden"}>
      <div class="run-history-title-row">
        <div class="run-history-info">
          <div class="run-history-heading">
            <strong dir="auto">${escapeHtmlAttr(entry.chainName || t("label_unknownChain", "Unknown chain"))}</strong>
            ${badge(status)}
          </div>
          <div class="run-history-meta">
            <span><i class="bi bi-list-ol" aria-hidden="true"></i><bdi dir="ltr">${escapeHtmlAttr(entry.stepsDone ?? 0)} / ${escapeHtmlAttr(entry.totalSteps ?? 0)}</bdi></span>
            <span><i class="bi bi-stopwatch" aria-hidden="true"></i>${duration(entry.durationMs)}</span>
            <span><i class="bi bi-clock" aria-hidden="true"></i>${escapeHtmlAttr(time)}</span>
            ${entry.downloads ? `<button type="button" class="btn btn-link p-0 history-downloads" title="${escapeHtmlAttr(browserPageLabel("downloads"))}">${escapeHtmlAttr(downloadSummary(entry.downloads))}</button>` : ""}
          </div>
        </div>
        ${target ? `<button type="button" class="btn btn-outline-primary btn-sm history-rerun-btn" ${target}>
          <i class="bi bi-play-fill" aria-hidden="true"></i> ${escapeHtmlAttr(t("card_exec", "Run"))}</button>` : ""}
      </div>
      ${reason ? `<div class="run-history-err ${status === "continued" ? "is-continued" : ""}" dir="auto">${escapeHtmlAttr(reason)}</div>` : ""}
      ${steps.length ? `<details class="run-history-trace" ${expanded.has(id) ? "open" : ""}>
        <summary>${escapeHtmlAttr(t("history_stepDetails", "Step details"))} (${steps.length})</summary>
        <div class="run-trace-list">
          ${steps.map(step => `<div class="run-trace-row">
            <span class="run-trace-index">${escapeHtmlAttr(step.index ?? "")}</span>
            <bdi>${escapeHtmlAttr(actionName(step))}</bdi>
            ${badge(step.status)}
            <span class="run-trace-dur">${duration(step.durationMs)}</span>
            ${step.error || step.nestedIssue ? `<div class="run-trace-err" dir="auto">${escapeHtmlAttr(step.nestedIssue ? runIssueText(step.nestedIssue) : runErrorText(step.error))}</div>` : ""}
          </div>`).join("")}
        </div>
      </details>` : ""}
    </article>`;
  }).join("");
  syncHistoryTargets(currentConfig.chains);
  if (!entries.length) {
    if (focusedRow || focusedFilter || focused.id === "clearRunHistoryBtn") {
      document.querySelector("#runHistoryModal .btn-close").focus();
    }
  } else if (focusedFilter) {
    filters.querySelector(`[data-filter="${focusedFilter}"]`)?.focus({ preventScroll: true });
  } else if (focusedRow) {
    const row = list.querySelector(`[data-entry="${CSS.escape(focusedRow)}"]`);
    const selector = focused.matches("summary") ? "summary" : focused.matches(".history-downloads") ? ".history-downloads" : ".history-rerun-btn";
    row?.querySelector(selector)?.focus({ preventScroll: true });
  }
}


// Handle extension selection
function showExtensionTarget(row, id) {
  row.querySelector(".extension-id-row").style.display = id ? "none" : "";
  row.querySelector(".extension-action-row").style.display = id ? "" : "none";
  if (id) populateActionSelector(row.querySelector(".extension-action-selector"), id);
}

function handleExtensionSelection(chainKey, actionIndex, selector) {
  const action = currentConfig.chains[chainKey].actions[actionIndex];
  const row = selector.closest(".action-config");
  const id = selector.value === "manual" ? "" : selector.value;
  action.extensionId = id;
  row.querySelector(".extension-id-input").value = id;
  showExtensionTarget(row, id);
  saveConfig();
}

// Handle extension action selection
async function handleExtensionActionSelection(chainKey, actionIndex, selectedValue) {
  const action = currentConfig.chains[chainKey].actions[actionIndex];
  // Mirror populateActionSelector's fallback: extensions without a bespoke
  // template show the generic presets, so resolve them the same way here —
  // otherwise selecting a generic preset would silently set no message.
  const template = EXTENSION_TEMPLATES[action.extensionId] || EXTENSION_TEMPLATES["generic"];

  if (selectedValue === "custom") {
    // User wants to customize, don't auto-fill
    return;
  }

  if (template && template.actions) {
    const selectedAction = template.actions.find((a) => a.nameKey === selectedValue);
    if (selectedAction) {
      action.message = selectedAction.message;
      // Update the message textarea
      const container = document.querySelector(`[data-chain-key="${chainKey}"][data-action-index="${actionIndex}"]`).closest(".action-config");
      const messageInput = container.querySelector(".extension-message-input");
      if (messageInput) {
        messageInput.value = JSON.stringify(selectedAction.message, null, 2);
      }
    }
  }

  await saveConfig();
}

// Handle command selection
async function handleCommandSelection(chainKey, actionIndex, selectedCommand) {
  const action = currentConfig.chains[chainKey].actions[actionIndex];
  action.command = selectedCommand;
  await saveConfig();
}

// Populate action selector with extension templates
function populateActionSelector(selector, extensionId) {
  const template = EXTENSION_TEMPLATES[extensionId] || EXTENSION_TEMPLATES["generic"];

  // Clear existing options except first two
  while (selector.children.length > 2) {
    selector.removeChild(selector.lastChild);
  }

  // Add template actions (stable nameKey as value, localized label as text)
  template.actions.forEach((action) => {
    const option = document.createElement("option");
    option.value = action.nameKey;
    option.textContent = t(action.nameKey, action.nameKey);
    selector.appendChild(option);
  });
}

// Show message using Bootstrap Toast
function showMessage(text, isError = false, action = null, warning = false) {
  // Create toast container if it doesn't exist
  let toastContainer = document.querySelector(".toast-container");
  if (!toastContainer) {
    toastContainer = document.createElement("div");
    // Bottom-right: top-right is where the primary buttons live, and the toast
    // used to swallow them for its whole 3s.
    toastContainer.className = "toast-container position-fixed bottom-0 end-0 p-3";
    toastContainer.style.zIndex = "1055";
    document.body.appendChild(toastContainer);
  }

  // Create toast
  const toastId = "toast-" + Date.now();
  const actionBtnHtml =
    action && action.label
      ? `<button type="button" class="btn btn-sm toast-action-btn ms-2 px-2 py-1">${escapeHtmlAttr(action.label)}</button>`
      : "";

  const toastHtml = `
    <div id="${toastId}" class="toast align-items-center ${isError ? "text-bg-danger" : warning ? "run-warning" : "text-bg-success"} border-0" role="alert">
      <div class="d-flex align-items-center">
        <div class="toast-body d-flex align-items-center flex-grow-1">
          <i class="bi ${isError || warning ? "bi-exclamation-triangle" : "bi-check-circle"} me-2"></i>
          <span>${escapeHtmlAttr(text)}</span>
          ${actionBtnHtml}
        </div>
        <button type="button" class="btn-close btn-close-white me-2 m-auto" data-bs-dismiss="toast"></button>
      </div>
    </div>
  `;

  toastContainer.insertAdjacentHTML("beforeend", toastHtml);

  // Initialize and show toast
  const toastElement = document.getElementById(toastId);
  const toast = new bootstrap.Toast(toastElement, {
    delay: action?.delay ?? (action ? 4500 : 3000),
  });

  if (action && typeof action.onClick === "function") {
    const actionBtn = toastElement.querySelector(".toast-action-btn");
    if (actionBtn) {
      actionBtn.addEventListener("click", () => {
        actionBtn.disabled = true;
        try {
          action.onClick();
        } catch (e) {
          console.error("Toast action callback failed:", e);
        }
        toast.hide();
      });
    }
  }

  toast.show();

  // Remove toast element after it's hidden
  toastElement.addEventListener("hidden.bs.toast", () => {
    toastElement.remove();
  });
}

// 使用 Sortable.js 实现拖拽排序
const SORTABLE_OPTIONS = {
  animation: matchMedia("(prefers-reduced-motion: reduce)").matches ? 0 : 150,
  ghostClass: "sortable-ghost",
  chosenClass: "sortable-chosen",
  dragClass: "sortable-drag",
  handle: ".drag-handle",
  setData(data) { data.effectAllowed = "move"; },
};
