# 2026-12-15 响应格式故障与石小广异常体验修复

修改开始日期：2026-12-15（北京时间）。本轮仅只读线上排查、本地开发/测试、候选PR准备。没有部署、没有使用模型Key、没有发起真实推理、没有修改数据库/权限/额度/开关。线上AI仍为本人限额免费试用。

## 真实证据与根因边界

| 请求 | 已核实结果 | Token与费用 |
|---|---|---|
| dfc0eacc-7956-4352-a8c9-32ed178fb224，17:34 | 两轮上游200，模型自主选择get_mineral_record(magatama_jade)及search_minerals，工具都返回magatama_jade，第二轮完成并通过校验；Trace 74b9ec30-9c67-4679-b2de-0e6da89fe439 | 输入13513、输出728；请求表耗时15086ms；响应报告cost=0，独立generation收据未核对 |
| 4a891038-2de3-4a2b-b768-38ee44bca122，17:36 | 身份、预留额度、模型目录、知识库读取成功；首轮上游200后INVALID_MODEL_RESPONSE，未进入工具执行或第二轮；Trace d3e3624c-27e0-493c-b807-19d06d0ca1f5 | 输入6183、输出367；请求表耗时10063ms；上游报告cost=0，账本actual_cost=NULL、billing_status=pending |

因此，本次失败已定位到“收到模型响应后的协议处理”，并非AI关闭、身份拒绝、额度耗尽或OpenRouter HTTP失败。旧代码在第一轮tool_choice=auto且没有response_format：模型直接回答时立即JSON.parse，无结构化收尾分支。该缺口可在隔离测试中稳定复现并已修复。

重要边界：未保存聊天/完整响应/finish_reason；历史INVALID_MODEL_RESPONSE还可能来自消息缺失或截断，故不能断言那一次具体是普通文字、Markdown围栏或何种格式。修复覆盖直接非JSON回答，新增脱敏responseIssue以区分invalid_json/invalid_shape/truncated/missing_message等。不宣称历史原文已恢复。

17:49只读健康HTTP200，enabled=true、runtimeReady=true、modelPath=ready_unverified；公开目录中的Nvidia免费模型价格0，声明tools、tool_choice、structured_outputs及图像输入。这不是新增真实推理验收。当天记录2次请求，未扩大原个人/全站5次上限。旧uncertain及全部pending保持原样。

## 实际代码变化

- supabase/functions/migo-agent/server.mjs / createHandler：首轮直接非JSON草稿进入一次结构化最终回答；工具链仍最多2轮，不在上游错误后重试，不放宽记录/动作校验。格式错误使用502而非误记为用户400。
- diagnostics.mjs / metadata：仅记录预设responseIssue枚举，不记录原始响应/聊天/图片。错误响应保留已知Token及响应费用；无法确认的轮次继续NULL。
- 为兼容现有反馈SQL，responseIssue仅用于脱敏控制台/请求错误元数据，不加入原有反馈报告持久化结构；无需迁移。
- src/agent/errorExperience.js：纯本地中英文文案，区分格式、限流、登录、权限、额度、模型不可用、费用保护等。未知原因明确未知；不额外调模型。
- AgentDock.jsx：异常在聊天滚动区显示，石小广“稍作休息”；可手动重试、浏览图鉴、反馈。技术错误码/Trace及检测导出默认折叠。重试复用正常流程并产生新请求ID，提示可能消耗额度，无自动重试。
- App.jsx / SearchBar.jsx：浏览图鉴复用现有真实记录列表，可收起、不自动弹软键盘；未重新设计地图。
- DiagnosticCenter.jsx：通俗说明优先，检查结果与技术报告折叠，保留脱敏预览及明确确认后提交。在线support服务此前未部署，本轮不冒称可提交；提示可导出保存。
- diagnostics/client.mjs：即使在线反馈开关关闭，只读健康检测仍可运行；提交反馈权限不放宽。
- src/index.css：沿用现有配色/紧凑布局；手机视口改变后错误说明定位到可见滚动区域。

## 验证

- 165项本地回归全部通过，0失败/跳过；新增10项围绕格式收尾、上游429不重试、截断、未知费用、记录防伪、通俗文案及反馈关闭时只读健康可用。
- 34项隔离浏览器断言全部通过，0JavaScript异常、0真实模型调用。使用真实React/Leaflet、隔离PGlite；错误/恢复/权限场景使用明确fixture。未作为真实模型验收。
- 构建通过；既有大chunk警告保留，不影响构建。
- 检查桌面/375×812/短视口、错误可见性、折叠技术细节、明确点击后反馈/重试、额度错误无立即重试、图鉴实际可浏览、地图至少半幅可见。

## 实际运行流程

用户输入→既有本地确定查询或登录后代理→身份/白名单/次数/零价格门禁→模型第一轮自主选工具；若有工具，执行并第二轮结构化回答；若直接返回有效JSON，一轮结束；若直接非JSON草稿，用第二轮结构化收尾→严格校验→地图/详情/待确认收藏。

失败→记账和脱敏日志→本地按错误码挑选石小广文案→用户选择重试、图鉴或反馈；只有用户展开时展示技术报告。不会把失败转换成Mock成功。

## 待批准的发布与真实验收

1. 合并本候选PR，发布GitHub Pages及migo-agent后端；不部署其他函数，不迁移数据库、不修改额度/预算/管理员。先备份当前Agent v7与前端96d1884。
2. 如明确批准使用现有服务端Key与本人正常登录态，最多2次用户请求/4轮模型调用（受当天剩余额度约束，不提高5次），验证直接知识回答和自主工具闭环。固定公开问题，不用私人图片，不写收藏。Nvidia :free、每轮max_tokens900、所有max_price=0、禁止付费回退。
3. 若同时批准，可对本次已有及验收新generation做最多14次只读收据GET（每轮至多2次）；不修改账本、不清理旧未决、不启用自动对账。报告区分响应cost与核对后的收据。
4. AI当前已开启，无需临时开启或扩大权限；若前置状态改变，暂停相关操作并报告。观察到收费、金额未知无法按计划核对、权限或协议异常时停止后续测试，不自动切换付费。
5. 回滚：前端恢复96d1884，Agent恢复v7源码；保留所有请求/账本，不删除业务数据。模型开关调整若有需要另按批准范围处理。

真实修复效果、Nvidia当前任务质量、图片识别与管理员反馈服务上线仍未验收。反馈服务数据库迁移不在本候选范围。

## 本地证据

D:/CodexProjects/MineralGo/outputs/migo-errors-20261215/tests.txt；browser-results.json；build.txt；public-model-preflight.json；production-health.json；care-mobile.png；care-catalog.png。修改前备份位于同目录backup。
