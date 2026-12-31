# Hotkey Chain API 文档

> 版本以 `extension/manifest.json` 的 `version` 为准（发版 tag 与它必须一致，CI 会拦）· Manifest V3 · 适用 Chrome 120+（部分 API 有版本门槛，见下）

## 📦 概览

- **动作链**：把多个浏览器动作编排成一条「链」，按顺序执行，每步可设延迟（毫秒）。
- **触发方式**：快捷键、工具栏图标、图标右键菜单、页面右键菜单、地址栏（omnibox）、定时、网址自动运行。
- **配置存储**：动作链配置、偏好和运行记录保存在 `chrome.storage.local`（10 MB 配额；不提供扩展自己的跨设备同步）。旧版 sync 配置仅在本地配置缺失时迁移；用导入/导出手动迁移。
- **兼容性门槛**：`read_later` 需 Chrome 120+（缺失时自动降级提示）；`save_page_mhtml` 需 Chrome 116+（`pageCapture` 返回 Promise）。

> 动作及参数以当前源码为准：动作清单与执行逻辑在 [background.js](../extension/background.js)，参数编辑在 [options.js](../extension/options.js)，共享规则与模板在 [shortcuts.js](../extension/shortcuts.js)。实际浏览器能力还取决于版本和已授予的权限。

## 🎯 扩展控制功能

命令选择器使用本扩展的快捷键绑定和动作链名称。选择其他扩展时，只列出 Chrome 允许的管理操作，无法调用对方的私有快捷键命令。若对方提供外部消息接口，可使用 `call_extension`。

### 管理操作 (4个)

- **启用/禁用扩展** (`toggle_enabled`)
- **卸载扩展** (`uninstall_extension`)
- **重新加载开发扩展** (`reload_dev_extension`) 仅对已启用且允许停用的开发扩展执行一次停用和启用。若重新启用失败，请在 Chrome 扩展管理页检查状态。
- **启动Chrome应用** (`launch_app`)

### 信息查看

- **打开扩展详情** (`open_details`) 在 Chrome 扩展管理页显示详情。旧命令 `show_extension_info` 打开同一页面。

### 快速访问 (3个)

- **打开扩展选项** (`open_options`)
- **打开扩展主页** (`open_homepage`)
- **打开商店页面** (`open_store_page`)

## ⚡ 触发方式

| 触发器 | 说明 |
| --- | --- |
| 快捷键 | `Ctrl+Shift+H` 默认链；链 1–9 有命令槽位（4–9 自行绑键） |
| 点击图标 | 默认打开快捷启动弹窗，可改为切换侧边栏、打开设置或运行默认链 |
| 快捷启动弹窗与侧边栏 | 仅对本窗口的活动标签页执行。需要网页的动作在浏览器内置页会提示先打开网页。弹窗在启动后关闭，侧边栏保留执行反馈。 |
| 图标右键菜单 | 显示默认链和固定到菜单的链，超过 6 项时其余收进「更多」子菜单 |
| 页面右键菜单 | 按页面、链接、选区或媒体场景显示固定的链。在右键所在标签页运行，优先使用 Chrome 提供的选中文字，切换标签或网址后重新读取。 |
| 地址栏 | 输入 `hc` + 空格搜索动作链和模板。直接回车优先匹配完整链名，再按列表顺序匹配部分名称。重名时可按编号和分组选择建议，空查询不执行。 |
| 定时 | 使用 `chrome.alarms` 按分钟重复执行，最小 1 分钟。填 0 关闭。启动时保留现有周期任务，缺失时按配置重新安排。 |
| 倒计时（一次性） | 以秒设置，填 0 关闭。Chrome 到点后先清零再执行，编辑名称或其他步骤不会重新计时。截止时间仅保存在本机，启动时若 Chrome 闹钟丢失则按原截止时间恢复。浏览器休眠时可能延迟。 |
| 网址与 SPA 自动运行 | 使用 `chrome.webNavigation` 监听 HTTP(S) 主页面加载完成及单页应用历史记录变化。匹配逗号或换行分隔的规则，同一标签页的同一链共用 10 秒冷却。动作链新建的标签页首次加载跳过，避免循环。 |
| 网页悬浮快捷栏 | 将链固定到悬浮栏（`pinToDock`），启用后在 HTTP(S) 页显示快捷图标，可限于匹配网址规则（`dockMatchOnly`），支持位置、尺寸、收起及隐藏站点。 |
| 书签栏入口 | 可为单条链创建书签，指向扩展的 `run.html?chain=<key>`；由扩展启动页运行，不是普通网页脚本。 |

## 新建、复制与删除

- 新建和复制时，若自动生成的名称已存在，扩展会在末尾加上序号。手动重命名允许重名，留空时按列表顺序显示「未命名动作链 N」。
- 单条副本放在原链之后。批量复制时，选中链之间的引用指向对应副本。副本保留分组，清除定时、倒计时、网址自动触发和固定状态。
- 删除前会请你确认。删除后可在提示里撤销，恢复动作链和未被重新分配的关联。至少保留一条动作链。

## 编辑动作步骤

### 配置与导入结构

完整备份包含 `chains`（按 ID 索引的对象）、`chainOrder`（有序 ID 列表）、`defaultChain`、`actionClickBehavior`，以及设置过的快捷键槽位映射 `shortcutTargets` 等。链对象包含 `name`、`actions`，可选 `icon`、`pinToMenu`、`pinToDock`、`dockMatchOnly`、`scheduleMinutes`、`countdownSeconds`、`autoRunPatterns`、`nextChainKey`、`fallbackChainKey`、`passOutput` 等。示例（可作为完整备份导入）：

```json
{
  "defaultChain": "chain_1",
  "chainOrder": ["chain_1"],
  "chains": {
    "chain_1": {
      "name": "Copy title",
      "actions": [{ "type": "copy_title", "delay": 0 }]
    }
  }
}
```

每步通用字段为 `type`、`delay`（执行前等待，0–30000 ms，默认 0）、可选 `continueOnError` 和 `outputVar`；专属参数与这些字段同级。常量名（如 `COPY_TITLE`）不是保存的动作 ID（`copy_title`）。

分享单链可为 `{ "type": "hotkey-chain", "version": 1, "chain": {...} }`；含关联链时采用版本 2，包含 `chains`、`chainOrder`、`defaultChain`。导入默认添加副本、重映射关联 ID，未导入的引用清空；只有完整备份支持替换。自动触发仅在选择启用时导入。Chrome 实际组合键与运行记录不包含在配置备份中。

### 动作编辑行为

- 动作选择器和帮助页共用搜索与分类。可组合输入动作名称、标识、用途、示例或预设值。比如输入 `375 x 812` 可找到调整窗口尺寸的动作。
- 选择分类后，结果数按该分类统计。只有一个结果或只有一个完全匹配的名称或标识时，回车可直接选取。其他情况可用方向键选中后再按回车。
- 数字参数清空后使用默认值，超出范围时按上下限保存。手动修改窗口宽高后，预设按钮会跟随当前尺寸更新。

- 拖动步骤左侧的手柄，或用上移、下移按钮调整顺序。试运行会等待最新编辑保存成功。
- 重新选择同一动作会保留原参数。替换为其他动作时保留执行前延迟、出错后继续和输出变量。新动作支持条件分支时保留原分支目标，其他专属参数按新动作初始化。
- 复制的步骤插在原步骤下方，可单独修改。删除后可在提示里撤销，切换编辑器后撤销仍会恢复到原动作链。

## 动作链模板库

- 可组合搜索名称、描述、分类和动作名，包括关联链的动作。例如 `ai_summarize speak_text` 能找到摘要朗读模板。
- 试跑会执行真实动作，包括条件分支和后续步骤。试跑不会把模板加入列表。
- 直接添加或添加后编辑都会将主链和关联链一起保存到列表顶部。重复添加会创建独立副本，原有动作链保持不变。

## 🧪 模板变量

`打开网址`、`显示系统通知`、`按格式复制文字` 等动作支持以下占位符（URL 中自动进行安全编码）：

- `{url}` - 当前页面完整网址
- `{host}` - 当前页面 URL 的 host（如 `github.com`，非默认端口会保留），适合站内搜索等
- `{title}` - 当前页面标题
- `{selection}` - 当前网页划选文本
- `{clipboard}` - 从目标页读取剪贴板文本并去除首尾空白；不可读时为空
- `{date}` / `{time}` - 当前 UTC 日期（YYYY-MM-DD）与本地时间（HH:mm:ss）
- `{output}` / `{{output}}` / `{prev.output}` / `{last_output}` - 最近一次返回的产物。文本字段不转义；拼接到网址时单大括号变量经 URL 编码（`{url}` 例外），双大括号保留原值。网址模板仅含一个单大括号变量时不编码，以便直接打开完整网址。
- 自定义变量支持英文字母、数字、下划线、点和冒号。例如，设置 `outputVar: "images"` 后可用 `{images}` 或 `{var:images}` 引用图片列表。与内置变量同名时，`{title}` 仍取网页标题，`{var:title}` 取另存的值。未定义的占位符保留原文。

示例：
- 提取链接后直接由 AI 总结：`EXTRACT_ALL_LINKS` ➔ `AI_SUMMARIZE` ➔ `COPY_TEXT`（内容设为 `### Summary\n{output}`）。
- 用 `https://www.bing.com/search?q={selection}` 实现自定义引擎搜索选中文字。

## ⏱️ 执行进度反馈

- 前台动作链运行时，Chrome 工具栏徽章显示当前步数和总步数，悬停可查看动作名或等待原因。自动触发和嵌套动作链沿用各自的执行上下文，不覆盖前台进度。
- 设置页、快捷启动和侧边栏通过 `runProgress` 接收进度。运行中重新打开时，`getRunProgress` 返回当前步骤。手动运行并发时，先显示最早启动且尚未结束的一条，子链沿用同一 `runId`。点击停止时，`cancelChainRun` 必须携带当前进度的 `runId`，过期请求会返回 `success: false` 和最新进度。
- 运行记录保存在 `chrome.storage.local`，记录已完成的步数、耗时和出错步骤。保留最近 20 次运行，每次最多展示 50 步详情。重新运行使用当前动作链或内置模板，不回放旧参数。设置页和侧边栏直接读取，确认清空会删除所有筛选下的记录，与后台写入按顺序处理。

### 反馈原则：不要重复通知

`show_notification` 是**系统级（OS）弹窗**，比页内提示重得多。所以：

- **模板末尾不再挂完成通知**。动作链已有统一的进度和结果反馈。添加书签、加入阅读清单和清理浏览数据直接使用 Chrome API，不再逐项弹出成功提示。
- 有明确通知用途的模板例外：`askAiSelection` 的伴侣链在无选区时提示先划词；`pomodoroTimer` 到点发出休息提醒。
- 要判断某个动作是否自带提示，看它是否调用 `showSystemNotification(`（后台）或
  `showNotification(`（内容脚本，经 `send_to_content` 委托）。注意有些动作
  只在**错误路径**才提示（如 `media_play` 找不到媒体时），那不算重复。

### 反馈原则：中间结果不要抢剪贴板

一个链里如果先提取、再合并复制，中间那几次提取会各自写一次剪贴板并弹「已复制」，
而最终内容会被后面覆盖 —— 用户看到的两条提示是误导的。

后台通过扩展自己的剪贴板页面写入结果。复制网址、标题和 Markdown 链接时直接读取标签页信息。以下动作支持 `noCopy`。

| 动作 | `noCopy` 的效果 |
| --- | --- |
| `ai_summarize` / `ai_explain` / `ai_translate` | 不写剪贴板、不弹「Copied」通知，只返回 `{output}` |
| `copy_url` / `copy_title` / `copy_as_markdown` / `copy_page_html` / `copy_text_fragment` / `copy_all_tabs` | 不写剪贴板、不弹「已复制」，只返回 `{output}` |
| `extract_all_links` / `extract_all_images` / `extract_selector` / `extract_page_seo` / `extract_emails` / `detect_tech_stack` / `pick_color` / `inspect_font` / `measure_element` / `pick_image_url` | 不写剪贴板、不弹「已复制」，只返回 `{output}` |

**错误路径的提示不受影响**（例如「页面上没有链接」仍会提示）。
选项页对应位置有开关（`.ai-summary-nocopy-check` / `.extract-nocopy-check`），
模板里默认给「先提取再合并」的链打开。

## 🔀 流程控制与流水线 (Workflow Pipeline)

- `if_url_matches` - 网址匹配 `pattern`（支持 `*` 通配/子串，逗号或换行分隔多规则）则继续，否则停止或跳转至 `elseChainKey` 备用链
- `if_has_selection` - 页面有选中文字则继续，并将选中文本作为 `{{output}}` 传递给下游；否则停止或跳转至 `elseChainKey` 备用链
- `if_output_matches` - 匹配上一步 `{{output}}`。规则留空检查非空，否则支持关键词、通配符或 `/regex/flags`。可用 `negate` 取反，条件不成立则停止或跳转至 `elseChainKey`。无效正则记为错误，不参与取反
- `prompt_input` - 在扩展窗口输入文本，提示语和默认值均支持模板变量。提交空文本会清空 `{{output}}`。取消时停止或跳转 `elseChainKey`，超过 5 分钟未答复则停止，不执行取消分支
- `confirm` - 前台网页使用浏览器原生确认框。确认后继续，取消时停止本链或执行 `elseChainKey`。`text` 支持模板变量。设置 `privateConfirm: true` 时，以及后台运行和非活动标签页，使用扩展窗口。打开失败记为错误，超时中断不执行取消分支。
- `run_chain` - 按 `chainKey` 调用子链。默认向子链传入上一步结果和命名变量的副本，`passOutput: false` 则从空值开始。子链不会覆盖父链变量。子链正常结束后父链继续，子链提前停止时父链也停止。目标缺失、循环引用或超过 20 层会报告错误。
- `wait` - 使用步骤的执行前延迟（`delay`，0–30000 毫秒），只等待一次，可随时停止
- `wait_for_navigation` - 使用 Chrome 标签页事件等待当前页面加载完成。已完成且无待导航地址时立即继续，达到 `timeoutMs`（默认 10000 毫秒，范围 500–60000）也会继续。等待时目标标签页关闭则停止本链。
- **流水线自动流转 (Chain Pipeline)**：
  - `nextChainKey` - 当前链全部动作执行成功后，自动无缝串联启动下一条链，实现流水线编排
  - `fallbackChainKey` - 当前链有未忽略的错误时运行，接收已有输出、命名变量和 `{errorCount}`。手动停止不会触发此分支。成功分支出错时由该分支自己的错误处理接手。
  - `passOutput` - 控制成功分支是否接收本链的结果和命名变量，默认开启。一次运行共用同一份动作链配置，后续编辑在下次运行生效。

## 🔧 基础动作类型

### 执行命令

- `execute_command` - 执行本扩展的动作链命令，或通过 Chrome 管理其他扩展（`extensionId`、`command`）。可用操作取决于目标当前状态及管理权限，卸载由 Chrome 确认。切换目标后需重新选择命令。

### 页面操作

- `scroll_to_top` - 滚动到顶部
- `scroll_to_bottom` - 滚动到底部
- `scroll_page_up` - 向上滚动约九成可视高度，保留少量上下文
- `scroll_page_down` - 向下滚动约九成可视高度，保留少量上下文
- `reload_page` - 重新加载页面（可选 `bypassCache: true` 绕过缓存强制硬刷新）
- `toggle_dark_mode` - 深色模式切换（CSS 反色滤镜，再次执行恢复）
- `toggle_design_mode` - 开启/关闭网页原地自由编辑模式（Design Mode）
- `toggle_site_javascript` - 当前站点 JavaScript 启用/禁用状态切换（`chrome.contentSettings.javascript`）
- `toggle_site_images` - 当前站点图片加载启用/禁用状态切换（`chrome.contentSettings.images`）
- `toggle_site_popups` - 当前站点弹窗拦截/允许状态切换（`chrome.contentSettings.popups`）
- `translate_page` - 在原窗口用 Google 翻译打开当前 HTTP(S) 网页，网页地址会发送给 Google。目标语言 `targetLang` 默认跟随扩展界面语言，其次使用浏览器语言。
- `go_back` - 后退
- `go_forward` - 前进
- `print_page` - 打印页面
- `open_url` - 在来源窗口打开网址（`openIn` 可选 `new`/`current`，默认新标签页）。支持 HTTP(S)、file 和省略协议的域名。`url` 单独填 `{output}` 可直接打开上一步返回的完整网址，填 `https://example.org/?q={output}` 则会编码搜索词。无效网址会停止动作链。
- `click_element` - 按 CSS 选择器（`selector`）滚动并点击元素。选择器未命中时可用 `textMatch` 按文字查找可见且可点击的控件，点选按钮内的图标或文字会定位到按钮
- `fill_input` - 用 `selector` 定位输入框、多行文本框或可编辑区域，填写 `text`，也可按选项值填写原生单选下拉框。文本支持模板变量，触发 `input` 和 `change` 后回读结果。只读、禁用或拒绝写入的字段会报告失败
- `inject_css` - 向当前网页注入 `css` 或再次运行移除自定义 CSS 样式（在每个页面按动作步骤切换；编辑器内置极简阅读、移除遮罩、隐藏固定顶栏、灰度模式、放大正文 5 组常用预设）
- `unlock_copy` - 通过 Chrome 用户样式和隔离环境中的事件处理，恢复网页正文的选择、复制与右键菜单。保留网页原有事件处理器，跳过输入框和可编辑区，不拦截剪切和拖拽。刷新页面恢复默认
- `pick_color` - 启动浏览器原生取色滴管（`EyeDropper`）点选屏幕任意像素颜色，复制十六进制色值并输出 `{output}`（支持 `noCopy`）
- `highlight_text` - 使用浏览器原生 CSS 高亮，按逗号或换行分隔关键词，分色标记前 2000 处匹配，不改写网页正文（`text` 支持模板变量；相同内容或留空再次运行可清除高亮，输出匹配数量）
- `show_qrcode` - 本地离线生成并弹出当前网址或自定义文本的二维码浮层（`text` 留空默认编码当前网址，可选 `stripTracking: true` 净化追踪参数；再次运行关闭，不向外部服务器发请求）
- `toggle_bionic_reading` - 离线加粗正文英文单词前半段辅助快速扫读，再次运行还原页面
- `toggle_auto_scroll` - 预设速度（`speed`: `slow`/`medium`/`fast`）分别为每秒向下滚动 40、90 或 180 个 CSS 像素。到达页底、再次运行、手动翻页、滚轮、触摸或按 `Esc` 时停止
- `format_json_page` - 在原页格式化裸 JSON，保留大整数、重复键和字段顺序，格式化结果传给 `{output}`，再次运行还原原文
- `inspect_font` - 悬停网页文字实时查看字体家族、字号、字重、行高与颜色，点击复制并输出 `{output}`（支持 `noCopy`，按 `Esc` 退出）
- `measure_element` - 悬停网页元素实时显示 CSS 像素宽高与相对视口的坐标，点击复制并输出 `{output}`（支持 `noCopy`，按 `Esc` 退出）
- `speed_read_rsvp` - 在原生对话框中离线逐词闪读（读取选区或正文，`wpm`: 150–1000，默认 350，空格暂停或继续、上下方向键调速、Esc 关闭并恢复焦点）
- `toggle_reading_ruler` - 叠加跟随鼠标的阅读聚焦横条并压暗上下区域，按 `+/-` 调高度，`Esc` 或再运行关闭
- `toggle_page_draw` - 在透明画布上用画笔或荧光笔标注，调整窗口大小时保留笔迹，支持 Ctrl/Cmd+Z 撤销和一键清空，按 `Esc` 或再运行关闭
- `zap_element` - 点击临时隐藏页面元素。操作期间可用撤销按钮或 Ctrl/Cmd+Z 恢复上一项，按 Esc 完成并输出剩余隐藏数量。刷新后恢复页面
- `toggle_password_visibility` - 临时将页面密码框切换为明文核对，再次运行恢复掩码
- `enable_table_sort` - 为静态 HTML 表格表头启用点击升/降序排序（自动识别数字与文本）

### 标签管理

- `new_tab` - 新建标签
- `close_tab` - 关闭标签
- `close_other_tabs` - 关闭其他标签（保留固定标签）
- `close_tabs_right` - 关闭右侧标签（保留固定标签）
- `close_left_tabs` - 关闭左侧标签（保留固定标签）
- `close_duplicate_tabs` - 关闭重复标签（保留活动页、动作链目标页和固定页，跳过正在跳转的标签，完成后通知数量）
- `sort_tabs_by_url` - 按域名和网址批量排序未固定、未分组的标签，重排时将它们放到窗口末尾，保留已有标签组
- `group_tabs_by_domain` - 同域名至少两个未固定、未分组的 HTTP(S) 标签自动分组，组名为域名
- `ungroup_all_tabs` - 取消当前窗口所有标签分组
- `collapse_all_groups` - 折叠当前窗口所有标签分组
- `expand_all_groups` - 展开当前窗口所有标签分组
- `duplicate_tab` - 复制标签
- `pin_tab` - 固定/取消固定标签
- `mute_tab` - 静音/取消静音标签
- `mute_all_tabs` / `unmute_all_tabs` - 静音/恢复当前窗口所有标签
- `mute_other_tabs` - 只静音当前窗口里除「正在发声」以外的标签（保留背景音乐）。注意与 `mute_all_tabs` 的区别：后者是窗口级全静音，会连正在出声的一起静掉，之后再用 `goto_audible_tab` 也找不到它了
- `reload_all_tabs` - 刷新当前窗口所有标签
- `move_tab_left` - 标签左移
- `move_tab_right` - 标签右移
- `move_tab_first` / `move_tab_last` - 标签移到最左/最右
- `prev_tab` - 切换到上一个标签（循环）
- `next_tab` - 切换到下一个标签（循环）
- `reopen_closed_tab` - 恢复最近关闭的标签页或窗口（需要 `sessions` 权限）；后续步骤跟随 Chrome 返回的标签页
- `discard_current_tab` - 休眠当前标签页释放内存（`tabs.discard`；手动执行时若为活动标签，先切换到同窗已有的可用标签，不自动创建临时页；后台执行不会切换活动标签）
- `discard_other_tabs` - 休眠其他未固定标签释放内存（`tabs.discard`，激活时自动重载）
- `goto_audible_tab` - 跳转到正在发声的标签页
- `bookmark_all_tabs` - 把窗口内所有 http(s) 标签收藏到带时间戳的新书签夹
- `open_top_sites` - 通过 `chrome.topSites.get` 读取常访站点，`count` 为 1–20（默认 5），依次在后台标签打开去重后的网址，并逐行返回网址。无记录时报告错误。
- `open_multiple_urls` - 从 `text`（默认 `{clipboard}`）提取去重后的 HTTP(S) 链接并批量在后台标签打开（`maxTabs` 上限 1–50，默认 20）

### 窗口管理

- `new_window` - 新建窗口
- `close_window` - 关闭当前窗口
- `close_other_windows` - 关闭除当前窗口外的其他窗口
- `minimize_window` / `maximize_window` - 最小化/最大化当前窗口
- `toggle_fullscreen` - 切换当前 Chrome 窗口的全屏状态
- `tile_window` - 将当前窗口贴靠到屏幕左半屏、右半屏、上半屏或下半屏（`position`: `left`/`right`/`top`/`bottom`，默认 `right`）
- `resize_window` - 按指定像素宽高调整当前浏览器窗口外部尺寸（非网页视口；`width`: 320–3840、默认 1280；`height`: 240–2160、默认 800；编辑器内置手机/平板/笔记本/桌面 4 组常用视口预设）
- `merge_all_windows` - 将无痕状态相同的其他普通窗口合并到当前窗口，保留固定标签和已有标签组
- `open_incognito_window` - 打开空白无痕窗口，勾选 `openCurrentUrl` 可带入当前 HTTP(S) 网页。若 Chrome 未返回无痕标签页，单独开窗仍可使用，但后续步骤会停止。要继续执行，请在扩展详情页允许无痕访问。
- `open_side_panel` - 在触发窗口打开 Chrome 侧边栏，需要用户手势，建议放在快捷键触发的第一步。工具栏选择侧边栏模式后由 Chrome 直接切换开关
- `move_tab_to_new_window` - 当前标签移到新窗口
- `duplicate_tab_to_new_window` - 在新窗口复制当前标签页，保留前进和后退记录。后续动作在副本中执行

### 媒体控制

- `media_play_pause` - 播放/暂停页面中的音视频（**切换**语义：有在播的就暂停）
- `media_play` - 只播放、不暂停。用于「播放 + 画中画」等组合动作，避免切换语义把正在播的视频暂停
- `media_pip` - 将页面当前视频切入悬浮画中画小窗（Picture-in-Picture），已开启时再次运行退出
- `media_speed_up` / `media_speed_down` - 按每个音视频各自的当前速度增减 0.25 倍，范围为 0.25–4 倍。提示优先显示正在播放的媒体速度。
- `media_speed_reset` - 重置为 1x
- `media_toggle_loop` - 切换当前网页主音视频的循环播放状态（`loop`）
- `capture_video_frame` - 抓取当前视频原画分辨率的无控件纯净画面为 PNG 保存到下载目录 `hotkey-chain/`（受 DRM 或跨域保护的视频会提示改用网页截图）
- `toggle_cinema_dim` - 影院关灯模式：将视频周围压暗成黑幕并保持播放器正常可点击，点击黑幕或按 `Esc` 恢复
- `media_transform` - 变换当前网页视频画面（`mode`: `mirror` 水平镜像 / `rotate90` 顺时针旋转 90° / `reset` 恢复正常）
- `speak_selection` - 朗读选中文字或流水线输出（支持配置 `lang` 朗读语言、`rate` 语速 0.5x~2.0x、`preferOutput` 优先朗读上一步输出）
- `speak_text` - 朗读自定义文本（`text` 字段支持 `{output}`、`{title}` 等模板变量，支持配置 `lang` 朗读语言、`rate` 语速 0.5x~2.0x）
- `stop_speaking` - 停止朗读

两种朗读动作都使用 Chrome 语音接口，实际朗读最多 10000 个 UTF-16 代码单元。语言设为自动时，优先使用扩展界面语言，其次使用浏览器语言。Chrome 接受请求后，动作链就会继续执行。新朗读会打断正在进行的朗读。

### 缩放控制

- `zoom_in` - 放大至 Chrome 原生下一档缩放比例
- `zoom_out` - 缩小至 Chrome 原生上一档缩放比例
- `zoom_reset` - 恢复 Chrome 设置的默认网页缩放比例

### 内容操作与端侧 AI

- `copy_url` - 复制网址（可选 `stripTracking: true` 自动移除 `utm_*`、`fbclid`、`gclid`、`spm`、`vd_source` 等追踪参数；支持 `noCopy` 仅传给下游）
- `copy_title` - 复制标题（支持 `noCopy` 仅传给下游）
- `copy_as_markdown` - 生成 Markdown 链接（`[标题](网址)`），可用 `stripTracking` 清理追踪参数，或用 `noCopy` 仅返回结果
- `copy_page_html` - 复制当前页面的完整 HTML 源码（支持 `noCopy`）
- `copy_text` - 按自定义格式复制文字（`text` 字段支持模板变量，编辑器内置标题+网址、Markdown 链接、摘录引用、问题反馈、结果+来源 5 组常用预设；留空则复制 `{title}` 换行 `{url}`）
- `copy_selected_text` - 复制选中文字
- `copy_text_fragment` - 将当前选中文字编码为原生 `#:~:text=` 高亮定位链接并复制（支持 `stripTracking` 与 `noCopy`）
- `count_words` - 优先统计选区，其次读取文章或主内容区。浏览器在本地分词，中日韩文字按字计数，非空白字符按字素计数，每分钟按 250 词估算阅读时长。沿用页内提示并输出 `{output}`
- `copy_all_tabs` - 将当前窗口有网址且非扩展页面的标签页按 `format`（`markdown` 默认、`urls` 纯网址、`titles` 标题 - 网址）复制并输出（支持 `deduplicate` 去重与 `noCopy`）
- `extract_all_links` - 按网址去重并逐行输出网页链接，优先保留非空标签文字，支持图片链接和图像地图（支持 `noCopy`）
- `extract_file_links` 扫描当前主文档的 HTML，包括相对路径、懒加载图片、响应式图片及内联样式中的文件地址。返回路径带扩展名的 HTTP(S) 地址，保留查询参数、移除片段并去重，每行一个。提取步骤本身不发送网络请求。
- `batch_download` 按 `defaultValue` 指定的扩展名（如 `pdf, tar.gz`）筛选上一步逐行输出的 HTTP(S) 链接，去重后直接调用 `chrome.downloads.download`。编辑器内置 5 组常用类型预设（PDF、文档、图片、压缩包、音视频），点击即可快速填入扩展名；扩展名留空时不下载。输出为 Chrome 已接受的地址。“停止提交”会停止当前动作链，未发出的请求不再提交。已发出的请求仍由 Chrome 处理，最后一项若尚未确认，请在 Chrome 下载记录中核对。暂停、恢复和取消下载也在该页操作。
- `extract_all_images` - 逐行输出去重的 HTTP(S) 图片地址，优先使用浏览器加载的图片，兼容 `data-src` 懒加载（支持 `noCopy`）
- `extract_selector` - 按 CSS 选择器提取可见元素，嵌套命中只保留最外层（`format` 可选 `text` 纯文本或 `markdown` 离线转为含标题、链接、代码块与表格的 Markdown；支持 `noCopy` 仅传给下游；编辑器内置文章正文、标题大纲、代码块、表格、整页文字 5 组常用区域预设）
- `extract_page_seo` - 离线提取当前页面的标题、描述、Canonical、Robots、Open Graph、H1–H3 数量、缺失 `alt` 图片数与内外链统计，输出 Markdown 报告（支持 `noCopy`）
- `pick_image_url` - 点选网页图片或背景图，优先使用浏览器实际加载的 HTTP(S) 图片地址，复制并输出 `{output}`（支持 `noCopy`）
- `extract_emails` - 离线扫描可见正文与 `mailto:` 收件人地址，解码后去重并复制（支持 `noCopy`）
- `detect_tech_stack` - 根据页面特征、脚本与样式表地址离线推断框架、CMS、CDN 与分析工具并复制（支持 `noCopy`）
- `extract_page_svgs` - 在浏览器原生对话框中预览最多 60 个去重的顶层内联 SVG，返回预览数量。可逐个复制代码或下载 `.svg`，按 Esc 或再次运行关闭
- `search_selection` - 用浏览器**默认搜索引擎**在新标签页搜索选中文字，`preferOutput` 可优先使用上一步输出。搜索词最多取 500 个字符，无内容时停止。前台动作链后续步骤使用结果页，后台运行保留原标签页作为目标。
- `bookmark_page` - 添加书签（自动跳过已收藏的页面，避免重复）
- `read_later` - 将 HTTP(S) 网页加入 Chrome 阅读清单；先按 URL 查询，已存在则跳过（需 Chrome 120+，API 不可用时报告错误）
- `ai_summarize` - 使用端侧 AI（Chrome Prompt API / Gemini Nano）智能总结（支持配置 `summaryLang` 语言、`format` 形式: concise/bullets/detailed/one_sentence、`noCopy`）
- `ai_explain` - 使用端侧 AI 对划选内容深度解析（支持配置 `explainLang` 语言、`style` 风格: concise/simple/technical/analogy、`noCopy`）
- `ai_translate` - 使用端侧 AI 将划选文本翻译为目标语言（支持配置 `targetLang` 语言、`style` 风格: natural/formal/literal、`noCopy`）

#### 输入、输出与语言

- 优先使用网页选区，其次使用上一步的输出。摘要在两者都为空时读取网页正文。摘要最多取前 4,000 个字符，解释和翻译最多取前 3,000 个字符。
- 输出语言依次采用动作设置、扩展界面语言、浏览器界面语言和英语。`resolveAiOutputLanguageDetailed()` 会返回语言名称及来源，界面语言列表之外的语言用 `Intl.DisplayNames` 解析。模型实际支持的语言取决于 Chrome。
- 默认复制结果并通知。开启 `noCopy` 后只传递 `{output}`，也可通过 `outputVar` 保存结果。剪贴板写入失败时，运行记录会报告错误，后续步骤仍可使用生成的文本。

#### Chrome 端侧模型

三个动作共用 [Chrome Prompt API](https://developer.chrome.com/docs/ai/prompt-api)。扩展优先调用后台的 `LanguageModel`，兼容旧版 `ai.languageModel`。仅当当前环境没有接口时，才依次尝试目标网页的隔离环境（`ISOLATED`）和主环境（`MAIN`）。主环境与网页脚本共享，处理敏感内容时需注意这一点。

- `runPromptSession()` 通过 `initialPrompts` 的 `system` 消息指定输出语言，要求模型只处理 `wrapAiContent()` 包裹的材料。会话在 `finally` 中销毁。后台调用会把取消信号交给 Chrome 创建会话和生成文本的接口。
- 在偏好设置中检测端侧 AI 状态，可查看后台、网页两个环境和扩展页面的原始状态，以及输出语言来源。标题按执行顺序判断可用性。扩展页面只提供诊断信息。
- `availability()` 返回 `available` 时才开始处理。旧版 `capabilities()` 的 `readily`、`after-download` 和 `no` 分别对应已就绪、可下载和不可用。`downloadable` 表示尚未安装，`downloading` 表示正在下载。检测和执行都不会主动下载模型。
- 无输入和无结果分别返回 `ai-no-text` 和 `ai-unavailable`，运行记录显示具体原因。遇到 `QuotaExceededError` 时可缩短选区重试。默认停止当前链并按配置触发备用链，避免后面的动作误用旧结果。

### 高级功能

- `capture_screenshot` - 截取网页可见区域或整页为 PNG 并保存到下载目录 `hotkey-chain/`（可选 `fullPage: true` 在 HTTP(S) 网页上自动滚动拼接并恢复原位置，其他页面仅截可见区域）。截图时请保持目标标签页活动，不要滚动。整页超过 24 屏、24000 CSS 像素或输出高度超过 32767 像素时停止，可改用打印保存 PDF。
- `save_page_mhtml` - 整页存档为 MHTML 文件（`pageCapture`；由 Chrome 下载到 `hotkey-chain/`。临时文件丢失或不可读时，仅在原文档未变的情况下重新归档一次。只提交一次下载，特大页面仍可能受 data URL 体积限制）
- `show_notification` - 通过 Chrome 发送系统通知。`text` 支持模板变量，留空使用网页标题。纯文字或仅引用上一步输出时无需网页。Chrome 拒绝创建通知时记录失败
- `open_browser_page` - 打开浏览器内置页面，同一窗口已有相同页面时切换到该标签页，后续动作在目标页执行（`page` 字段：`downloads`/`history`/`bookmarks`/`extensions`/`settings`/`shortcuts`/`clear_browsing_data`/`site_settings`；`site_settings` 在普通窗口的 `http(s)` 标签页直接打开当前站点的 Chrome 网站详情页，无痕窗口及其他页面打开 `chrome://settings/content`）
- `open_options_page` - 打开 Hotkey Chain 选项设置页
- `reload_extension` - 重新加载本扩展自身
- `open_action_popup` - 弹出扩展工具栏弹窗界面
- `show_downloads_folder` - 打开系统下载文件夹
- `clear_browsing_cache` - 清除整个浏览器 HTTP 缓存（`browsingData`）
- `clear_site_data` - 在普通窗口清除当前来源的缓存、本地存储等。Chrome 会同时清除整个可注册域及其子域的 Cookie，相关网站可能需要重新登录。
- `clear_cookies` - 清除浏览器全部 Cookie 数据
- `clear_downloads_history` - 清除浏览器下载历史记录
- `delete_url_from_history` - 在普通窗口删除当前网址的访问记录
- `toggle_keep_awake` - 通过 `chrome.power` 切换保持屏幕常亮，关闭后释放本扩展的请求。浏览器启动或扩展更新时恢复已开启的状态

### 扩展调用

- `call_extension` - 通过 `chrome.runtime.sendMessage` 向支持外部消息的扩展发送一次 `message`，需填写目标 `extensionId`，消息格式由目标扩展定义。失败时记录错误，不向网页注入重试。

## 🎮 快捷键配置

### 默认快捷键

- `Ctrl+Shift+H` - 执行默认动作链（命令 `execute_default_chain`，独立于点击图标的行为；旧工作流里的 `_execute_action` 仍可运行）
- `Ctrl+Shift+1` - 执行动作链 1
- `Ctrl+Shift+2` - 执行动作链 2  
- `Ctrl+Shift+3` - 执行动作链 3
- 动作链 4–9 提供了命令槽位，可在快捷键设置页自行绑定按键

> Chrome 限制：最多 4 个命令可带建议快捷键（本扩展正好用满：默认 + 链 1/2/3）；链 4–9 无默认键，需手动绑定。

### 快捷键与动作链的对应规则

`执行动作链 N` 首先读取 `shortcutTargets.execute_chain_N` 的显式分配：ID 对应目标链，`null` 表示解除分配。只有未设置（「自动」）时才优先匹配 `chain_N`，再回退到列表第 N 条链。若没有可用目标则不运行。默认命令使用 `defaultChain`（缺失时取第一条）。Chrome 实际键绑定另行管理。

### 自定义快捷键

在 `chrome://extensions/shortcuts` 修改快捷键（选项页工具栏的键盘按钮可直达）

## 🎨 右键菜单

工具栏图标右键菜单固定显示默认链，其余仅显示 `pinToMenu` 的链，按列表顺序排列。超过 Chrome 顶级菜单上限（通常 6 项）时，使用「更多」子菜单，不截断链。页面菜单按选区、媒体、链接和普通页面分组；同组超过 10 项时也收进「更多」。

## 🧰 动作链模板库

选项页「从模板新建」与侧边栏「精选模板」提供 58 个开箱即用的自动化动作链，聚焦多步编排与带预设参数/样式/URL 的实用方案（单步无参原子动作可直接在「可用动作说明」或动作选择器中添加，避免重复），支持按分类筛选（AI 智能、标签与内存、阅读与视听、网页与开发、隐私与清理、日常工作流）与关键词即时检索。所有模板均支持免添加一键「试跑」，并可通过地址栏（omnibox `hc`）直接搜寻执行。其中四款以双链成对下发，用来演示流水线编排（`nextChainKey`）与条件分支（`elseChainKey`）：

| 模板 | 分类 | 动作序列 | 说明 |
| --- | --- | --- | --- |
| **内存暴降与标签整理** | 标签与内存 | `close_duplicate_tabs` → `discard_other_tabs` → `group_tabs_by_domain` → `collapse_all_groups` | 去重、休眠冻结释放 RAM、按域名折叠 |
| **调研清场与批量书签归档** | 标签与内存 | `bookmark_all_tabs` → `confirm` → `close_other_tabs` | 网页去重存入书签夹，确认后仅关闭已归档的其他标签页 |
| **复制全部标签页为 Markdown** | 标签与内存 | `copy_all_tabs`（`deduplicate`） | 将当前窗口的标签网址去重后导出为 Markdown 列表 |
| **只保留正在发声** | 标签与内存 | `mute_other_tabs` → `goto_audible_tab` | 静音其它标签，让背景音乐独占输出并自动切到该标签 |
| **关闭其他标签页（先确认）** | 标签与内存 | `confirm` → `close_other_tabs` | 弹窗二次确认，防止误触关闭其他所有标签页 |
| **左右分屏对照浏览** | 标签与内存 | `tile_window` → `move_tab_to_new_window` → `tile_window` | 原窗口贴靠左半屏，当前标签拆入新窗口并贴靠右半屏 |
| **视频画中画** | 阅读与视听 | `media_play` → `media_pip` | 确保视频开始播放并切入悬浮画中画小窗，再次运行退出 |
| **视频 1.5x 速看** | 阅读与视听 | `media_play` → `media_speed_up` → `media_speed_up` | 确保视频播放并加速 +0.5x，不改动原页面配色 |
| **极简正文阅读样式（CSS 注入）** | 阅读与视听 | `inject_css` | 注入极简阅读样式（隐藏侧栏页脚），再次运行还原 |
| **移除遮罩与解除滚动锁** | 阅读与视听 | `inject_css` | 恢复页面滚动并隐藏常见全屏弹窗遮罩，再次运行还原 |
| **省流无图模式** | 阅读与视听 | `toggle_site_images` → `reload_page` | 切换当前网站图片加载权限并立即刷新，再次运行恢复图片 |
| **复制网页大纲** | 阅读与视听 | `extract_selector` → `copy_text` | 提取一至三级标题，连同页名和链接复制 |
| **朗读文章正文** | 阅读与视听 | `extract_selector` → `speak_text` | 提取文章或主内容区文字并朗读，最多一万字 |
| **划词或整页谷歌翻译（双模）** | 阅读与视听 | `if_has_selection`（`elseChainKey`） → `open_url` ⇢ 伴侣链 `translate_page` | 有选区译选区，未选区自动翻译整页（无需端侧 AI） |
| **纯净网页打印与导出 PDF** | 阅读与视听 | `inject_css` → `wait` → `print_page` | 隐藏侧栏、导航与页脚后直接唤起打印 / 另存为 PDF 对话框 |
| **灰度降噪防沉迷** | 阅读与视听 | `inject_css` | 将网页转为黑白灰度降低视觉刺激，再次运行恢复彩色 |
| **移除吸顶导航与悬浮栏** | 阅读与视听 | `inject_css` | 解除顶部固定或吸顶悬浮栏遮挡，再次运行还原 |
| **网页关键词多色高亮** | 阅读与视听 | `prompt_input` → `highlight_text` | 弹窗输入多个逗号分隔关键词并在页内分色高亮，留空清除 |
| **暖色护眼防蓝光滤镜** | 阅读与视听 | `inject_css` | 叠加柔和暖琥珀色护眼滤镜，不反色不破坏图片配色，再次运行关闭 |
| **YouTube 极简专注（隐藏推荐）** | 阅读与视听 | `inject_css` | 隐藏 YouTube 首页信息流、右侧相关推荐、Shorts 与评论区，再次运行还原 |
| **划词查权威词典** | 阅读与视听 | `if_has_selection` → `open_url` | 有选区时在新标签打开剑桥词典查释义、音标与例句 |
| **批量下载网页文件** | 日常工作流 | `extract_file_links` → `batch_download` | 默认用 Chrome 直接下载 PDF，内置常用类型预设（PDF/文档/图片/压缩包/音视频）或自定义扩展名 |
| **净化追踪参数并复制链接** | 日常工作流 | `copy_as_markdown`（`stripTracking`） | 移除 `utm_*`、`fbclid`、`spm` 等追踪参数后复制干净的 Markdown 链接 |
| **查看网页历史快照** | 日常工作流 | `open_url` | 在新标签页打开当前网址的 Wayback Machine 历史存档 |
| **划词一键问 AI（条件分支）** | 日常工作流 | `if_has_selection`（`elseChainKey`） → `open_url` ⇢ 伴侣链 `show_notification` | 有选中就打开 Perplexity 追问（无需本地模型）；未选中则提示先划词 |
| **双链笔记摘录卡片** | 日常工作流 | `if_has_selection` → `copy_text` → `read_later` | 确认有选中文字后，将摘录与来源排版写入剪贴板并加入阅读清单 |
| **开会静音救急（老板键）** | 日常工作流 | `mute_all_tabs` → `minimize_window` | 静音当前窗口全部标签并最小化窗口 |
| **整页存档并打开下载目录** | 日常工作流 | `save_page_mhtml` → `show_downloads_folder` | 整页打包成单个 .mhtml 存档 ➔ 立刻打开下载目录 |
| **弹窗输入多站并行搜索** | 日常工作流 | `prompt_input` → `open_url` → `open_url` | 弹窗输入关键词，同时打开 Google 与 GitHub 搜索 |
| **独占任务专注沙盒** | 日常工作流 | `discard_other_tabs` → `move_tab_to_new_window` → `maximize_window` | 先冻结原窗口其余标签释放内存 ➔ 当前标签移入新窗口并最大化 |
| **文章转 Markdown 离线剪藏** | 日常工作流 | `extract_selector`（`format: markdown`、`noCopy`） → `copy_text` | 离线把文章正文（含标题、链接、代码块、表格）转为 Markdown 并附来源复制 |
| **网页二维码传手机** | 日常工作流 | `show_qrcode`（`stripTracking`） | 净化追踪参数后本地离线生成当前页二维码，扫码直达手机 |
| **摸鱼网站拦路虎** | 日常工作流 | `confirm`（`elseChainKey`） ⇢ 伴侣链 `close_tab` | 配网址自动运行绑定分心站点，打开时弹窗确认，点取消立即关闭标签 |
| **番茄钟倒计时语音提醒** | 日常工作流 | `show_notification` → `speak_text` | 配合 1500 秒一次性倒计时或每 20 分钟定时循环，到点弹窗并语音提醒休息 |
| **一键看 HN 与 Reddit 讨论** | 日常工作流 | `copy_title`（`noCopy`、`outputVar: pageTitle`） → `open_url` → `open_url` | 按当前页标题并行打开 Hacker News 与 Reddit 社区讨论搜索 |
| **复制划选高亮定位链接** | 日常工作流 | `copy_text_fragment`（`stripTracking`） | 净化参数并复制带 `#:~:text=` 锚点的链接，打开直达高亮句段 |
| **划词查 Google 学术论文** | 日常工作流 | `if_has_selection` → `open_url` | 确认有选区后在新标签打开 Google Scholar 检索论文与引用 |
| **当前网站精准站内搜索** | 日常工作流 | `prompt_input` → `open_url` | 弹窗输入关键词，用 Google `site:{host}` 在当前域名内精准搜索 |
| **点选网页图片以图搜图** | 日常工作流 | `pick_image_url`（`noCopy`） → `open_url` | 点选页面任意图片提取原图链接并直接打开 Google Lens 识图 |
| **前端开发极速重置流水线** | 网页与开发 | `clear_site_data` → `reload_page`（`bypassCache`） | 清除当前站点缓存、Cookie 与存储 ➔ 强制页面硬刷新（不影响其他网站缓存） |
| **截图并复制问题信息** | 网页与开发 | `capture_screenshot` → `copy_text` | 保存可见区域截图，复制页名、网址、时间和选中文字 |
| **页面链接与图片提取** | 网页与开发 | `extract_all_images`（`noCopy`、`outputVar: images`） → `extract_all_links`（`noCopy`、`outputVar: links`） → `copy_text`（多行格式化模板） | 两份清单各存一个变量 ➔ 合并成一份写入剪贴板（避免后者覆盖前者） |
| **页面状态刷新盯盘播报** | 网页与开发 | `reload_page` → `wait_for_navigation` → `extract_selector` → `if_output_matches` → `speak_text` | 刷新提取指定区域，命中关键词后语音播报 |
| **整页长截图** | 网页与开发 | `capture_screenshot`（`fullPage`） | 自动滚动隐藏吸顶栏并拼接整页 PNG 长图保存 |
| **网页定时自动刷新** | 网页与开发 | `if_url_matches` → `reload_page` | 先校验目标网址再刷新，配合定时触发防止误刷其他标签 |
| **提取网页表格为 Markdown** | 网页与开发 | `extract_selector`（`format: markdown`、`noCopy`） → `copy_text` | 提取页面中的 HTML 表格并转为标准 Markdown 表格复制 |
| **开发测试表单一键填充** | 网页与开发 | `if_url_matches` → `fill_input` → `fill_input` | 仅在本地开发环境填入带日期时间的测试邮箱与姓名 |
| **一键测速网页性能（PageSpeed）** | 网页与开发 | `open_url` | 在新标签打开当前网址的 Google PageSpeed Insights 性能报告 |
| **CSS 盒模型轮廓调试** | 网页与开发 | `inject_css` | 为页面元素绘制浅蓝/红色布局轮廓线排查错位与溢出，再次运行关闭 |
| **切换手机响应式视口（375×812）** | 网页与开发 | `resize_window` | 将浏览器外部窗口调整为 375×812；不模拟手机 UA 或实际网页视口。编辑器内置 4 组尺寸预设 |
| **一键查域名 WHOIS 信息** | 网页与开发 | `open_url` | 在新标签打开当前域名 `{host}` 的 WHOIS 注册与 DNS 信息 |
| **当前站点脚本防护** | 隐私与清理 | `toggle_site_javascript` → `reload_page` | 一键关闭当前站点的 JavaScript 并刷新页面，再次运行恢复 |
| **无痕隐身交接与痕迹抹除** | 隐私与清理 | `open_incognito_window`（`openCurrentUrl`） → `delete_url_from_history` → `close_tab` | 成功打开无痕页后，仅对原普通窗口、原网址删历史并关标签；原页变化或无痕目标未确认则停止，不清除网站或网络侧记录 |
| **离席隐私清理（先确认）** | 隐私与清理 | `confirm` → `clear_downloads_history` → `clear_browsing_cache` → `close_other_tabs` | 二次确认后清除下载记录与浏览器缓存并关闭其他标签页 |
| **VirusTotal 网址安全查毒** | 隐私与清理 | `copy_url`（`stripTracking`、`noCopy`） → `open_url` | 净化追踪参数后在 VirusTotal 检查当前网址的钓鱼与恶意报告 |
| **AI 知识卡片速记** | AI 智能 | `ai_summarize`（`noCopy`） → `copy_text`（多行格式化模板） | 端侧 AI 提炼要点 ➔ Markdown 引用卡片写入剪贴板；摘要不重复抢剪贴板 |
| **AI 选区翻译与朗读** | AI 智能 | `ai_translate` → `speak_text` | 端侧 AI 选区翻译并调用系统语音引擎朗读 |
| **长文提炼与朗读流水线** | AI 智能 | `ai_summarize`（`noCopy`、`outputVar: summary`） → `copy_text`（多行格式化模板） ⇢ 伴侣链 `speak_text`（`{summary}`） | 端侧 AI 提炼摘要并格式化复制 ➔ 自动流转到第二条链朗读纯净摘要（`nextChainKey` + `passOutput` 流水线示例） |

## 🌍 国际化

- **18 种界面语言**：English（`en`）、简体中文（`zh_CN`）、繁體中文（`zh_TW`）、日本語（`ja`）、한국어（`ko`）、Español（`es`）、Français（`fr`）、Deutsch（`de`）、Português (Brasil)（`pt_BR`）、Русский（`ru`）、Italiano（`it`）、العربية（`ar`）、हिन्दी（`hi`）、Bahasa Indonesia（`id`）、Türkçe（`tr`）、Tiếng Việt（`vi`）、ไทย（`th`）、Polski（`pl`）。
- **默认跟随浏览器**界面语言（manifest `default_locale: "en"`，无匹配时回退英语）。
- **整套覆盖**：选项页的语言选择器把后台、右键菜单、系统通知、命令与内容脚本提示一并切换；选择保存在 `chrome.storage.local` 的 `localeOverride`，后台与内容脚本据此本地化，与浏览器 UI 语言解耦。
- **从右到左（RTL）**：阿拉伯语自动对选项页应用 `dir="rtl"`。
- **语言文件**：`extension/_locales/<code>/messages.json`，每种语言键集一致（由 `npm test` 守住）；动作/触发/界面文案全覆盖。占位符 `$1` 与模板变量 `{url}` 等在各语言中保持原样不译。
- **复数**：Chrome i18n 无复数规则，随数量变化的文案用一对 key（`actions_count_one` 单数 / `actions_count` 其余）；中日韩泰越印尼等无复数变化的语言两条写成同一串。
- **校验**：`npm test` 检查每个语言相对 `en` 的键集齐平（缺 key 时用户看到的是源码里的硬编码回退文案）。

## 🔒 权限要求

- `storage` - 存储配置
- `activeTab` - 当前标签操作
- `scripting` - 注入脚本
- `contextMenus` - 右键菜单
- `bookmarks` - 书签管理
- `management` - 扩展管理
- `clipboardWrite` - 剪贴板写入
- `offscreen` - 在扩展文档内写入动作输出到剪贴板，不把内容交给网页
- `sessions` - 恢复最近关闭的标签页
- `tabs` - 读取标签网址（去重/排序/分组/自动触发需要）
- `tabGroups` - 标签分组
- `downloads` - 保存截图/MHTML、提交批量下载、打开下载文件夹
- `notifications` - 系统通知
- `tts` - 文字朗读
- `alarms` - 定时与倒计时运行动作链
- `browsingData` - 清除缓存/站点数据
- `history` - 从历史记录删除页面
- `power` - 保持系统唤醒
- `readingList` - 加入阅读清单（Chrome 120+）
- `search` - 用默认搜索引擎搜索
- `pageCapture` - 保存页面为 MHTML
- `sidePanel` - 侧边栏伴侣面板（Chrome 114+）
- `webNavigation` - HTTP(S) 主页面加载完成及 SPA 路由变化触发网址自动运行
- `contentSettings` - 当前站点 JavaScript、图片、弹窗的权限切换
- `topSites` - 获取常访站点供 `open_top_sites` 使用
- `clipboardRead` - `{clipboard}` 模板变量
- `<all_urls>`（host） - 访问用户配置的页面、截图和选区；按需加载页面动作脚本，启用且固定链时另行注册悬浮栏脚本。浏览器受限页面仍不能注入。

另有 manifest 配置项 `omnibox.keyword: "hc"`（非权限）。
