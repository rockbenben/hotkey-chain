# 新增、编辑和组合原子动作

先用一句话写清每一步读取什么、返回什么、会改变什么。按下表选择改动范围。

| 需求 | 做法 |
| --- | --- |
| 已有动作可以完成每一步 | 在编辑器里组链。需要内置示例时再改模板 |
| 已有动作只缺一个选项 | 给原动作加可选参数，缺省时保留旧行为 |
| 缺少可以独立使用的能力 | 新增一个动作，把后续处理交给下一步 |

在 [API 文档](API.md) 查动作 ID 和变量，在扩展的**可用动作说明**查参数和示例。要确认输出、失败条件或副作用，用动作 ID 和常量名追踪实现。例如在仓库根目录运行以下命令。

```sh
rg -n 'extract_selector|EXTRACT_SELECTOR' extension -g '*.js' -g '!assets/**' test.mjs
```

## 组合已有动作

每条链的 `actions` 是有序数组。每步用 `type` 指定动作，`delay` 表示执行该步前等待的毫秒数，动作参数与它们同级。下面是 [shortcuts.js](../extension/shortcuts.js) 中 `extractMedia` 模板的步骤数组，不能单独作为备份导入。

```json
[
	{ "type": "extract_all_images", "delay": 0, "outputVar": "images", "noCopy": true },
	{ "type": "extract_all_links", "delay": 300, "outputVar": "links", "noCopy": true },
	{ "type": "copy_text", "delay": 200, "text": "## Images\n{images}\n\n## Links\n{links}" }
]
```

前两步分别保存图片和链接清单。最后一步把两份清单合并，只写一次剪贴板。

- **传值**。在调用 `expandTemplate` 的字段里用 `{output}` 或 `{prev.output}` 读取最近一次输出。网址编码、UTC 日期及命名变量规则见 [API 文档](API.md#-模板变量)。没有返回 `output` 的步骤保留原值，返回空字符串会覆盖原值。要保留多份结果，用不同的 `outputVar`，避开 `title`、`url`、`output` 等内置名。
- **控制副作用**。只给支持 `noCopy` 的动作设置该字段。内容脚本负责返回提取结果，后台根据该字段决定是否写入剪贴板。新动作需要返回数据时，避免让下一步从剪贴板读回结果。
- **等待和分支**。需要等页面导航完成时用 `wait_for_navigation`。需要按结果分支时用 `if_output_matches`，在条件步骤上设置 `elseChainKey`。链成功后的后续链用链级 `nextChainKey`。
- **复用子链**。`run_chain` 用 `chainKey` 指向子链。默认传入变量副本和最近输出，`passOutput: false` 可关闭传入。子链的输出不会自动回写父链。父链还要消费结果时，把产出和消费步骤放在同一条链中。

要发布内置模板，在 `CHAIN_TEMPLATES_METAS` 中按相邻条目填写唯一的 `key`、分类、名称和描述、图标、`actionCount` 和 `build`。只为多步编排或带预设参数/样式/URL 的方案建模板，避免为无参单步原子动作建 1:1 镜像模板。同步各语言文案和 [API 模板表](API.md#-动作链模板库)。有伴侣链时用 `companion` 和 `@companion` 引用，由模板实例化时重映射为实际链 ID；不要把模板内部占位符直接写入导入文件。

## 编辑已有动作

1. 沿用原来的 `type` 和已保存的字段名。先查模板、已保存链和导入数据对旧字段的依赖。涉及链引用时，检查 [transfer-data.js](../extension/transfer-data.js) 的引用重映射。
2. 在 [options.js](../extension/options.js) 的 `createAction` 设置新建步骤的默认值。在 `generateActionSpecificControls` 添加带标签的控件，用 `data-param` 对应字段名。检查 `target.dataset.param` 的保存逻辑能否处理该值的类型。数字参数在 [shortcuts.js](../extension/shortcuts.js) 的 `ACTION_NUMBERS` 声明范围及默认值，执行侧共用 `actionNumber`，避免控件、帮助和执行各维护一套。
3. 在 [background.js](../extension/background.js) 的 `executeAction` 处理缺省值。旧链和导入链可能绕过 `createAction`。页面动作还需核对 [content.js](../extension/content.js) 收到的字段。
4. 用不含新字段的旧步骤和显式设置新字段的步骤各跑一次。检查保存、重新打开和导入后，参数与执行结果是否符合预期。

## 新增原子动作

以 `extract_selector` 为例。它接收 `selector`，返回匹配文本，用 `noCopy` 控制复制。若需求是朗读提取结果，接上 `speak_text` 即可。

1. 选一个稳定的 `snake_case` ID。在 `background.js` 和 `options.js` 的 `ACTION_TYPES` 中加入相同的常量和值。
2. 在 `background.js` 核对 `DEFAULT_ACTION_SPEC`。用 `registerActionSpec` 声明与默认值不同的作用范围、执行边界、幂等性、目标标签变化和菜单上下文。涉及选区或媒体时，同步检查 `shortcuts.js` 的上下文集合；检查 `getActionSpec`、`actionNeedsWebTab` 是否正确区分网页、窗口、全标签及无标签动作。
3. 给 `executeAction` 增加分支。优先直接调用 Chrome API；页面操作用 `pageInteraction` 或 `sendToContent` 传递参数，沿用取消信号和超时，在 `content.js` 处理对应消息。若切换目标标签，参照 `NEXT_TAB` 更新 `ctx.setCurrentTabId`；后台或固定目标运行不得擅自切换用户焦点。
4. 有结果时返回 `{ output }`，失败时返回 `{ error }`，需要提前结束时返回 `{ stop: true }`（或错误与 stop 一并返回）。明确空结果与错误的区别。让执行器处理 `outputVar`、运行记录和错误策略。需要插值的参数显式调用 `expandTemplate`。
5. 在 `options.js` 补齐 `ACTION_NAMES`、`ACTION_CATEGORIES` 和 `ACTION_ICON_KEYS`。按上节接入参数。检查 [sidepanel.js](../extension/sidepanel.js) 的分类和 [action-help.js](../extension/action-help.js) 从控件生成的参数说明。
6. 在每个 `extension/_locales/<语言>/messages.json` 添加 `actionName_<id>`、`helpPurpose_<id>`、`helpExample_<id>` 和新增控件文案。更新 [API 文档](API.md) 中的参数、输出和副作用。需要新权限时，核对 [manifest.json](../extension/manifest.json) 和 [权限说明](../store-permissions.md)。

## 验证改动

动作数量变化时，先运行 `node scripts/sync-action-count.mjs`，再检查生成的差异。按 [贡献指南](../CONTRIBUTING.zh.md) 在仓库根目录运行以下检查。

```sh
node scripts/sync-action-count.mjs --check
npm test
```

- 在 [test.mjs](../test.mjs) 覆盖改动的可观察结果。涉及导入导出时，补充 [传输测试](../scripts/test-transfer.mjs)。
- 在独立测试配置中加载 `extension/`，刷新目标网页。检查动作能被搜索、添加、编辑和保存，再单独运行它；涉及关闭标签、下载、清理数据等副作用使用测试页和测试数据，不直接操作日常浏览器。
- 把动作接入一条链，检查下一步收到的值、目标标签页和运行记录。再测空输入或失败路径。以上面的模板为例，在同时含图片和链接的网页运行，剪贴板应同时包含两份清单。
