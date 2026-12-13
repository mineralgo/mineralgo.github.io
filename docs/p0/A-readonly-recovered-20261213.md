# A阶段恢复连接后的只读复核

复核时间：2026-12-13T10:50:49.558463+00:00（UTC，北京时间2026-12-13 18:50后）。
此记录补充之前的连接失败报告。用户网页SELECT 1成功后，插件重试也成功，具体恢复原因未确定。

## 当前线上事实

- AI enabled=false；free_only=true；daily_budget_usd=0。
- 白名单1人，通过Auth与配置只读匹配确认包含moru6430@gmail.com；未导出用户UUID或完整Auth记录。
- 个人/全站每日上限均5；允许ERNIE与Nemotron两款既有:free模型，未验证实时可用性。
- 账本共1条，未决1条；atlas_support schema尚不存在。
- 两张AI私表RLS+FORCE，anon/authenticated无SELECT权限。
- migo_reserve/migo_finish均为invoker、固定空search_path，仅service_role可执行；定义中仍有未决拦截和关闭保护。没有调用这些写函数。

## 未决调用

请求ID：e049b673-5b62-424f-901a-1f5e08e671d7。
创建于2026-12-02T08:31:29.886087+00:00（北京时间2026-12-02 16:31:29），模型baidu/ernie-5.5-flash-preview:free。
status=uncertain，provider_calls=2，latency_ms=12512。
prompt_tokens、completion_tokens、actual_cost_usd全部NULL，明确为未知，不是0。
今日只读结果与历史故障一致，仍缺上游generation ID和第二轮确切状态码。

## 仍缺的证据

已搜索OpenRouter集成，未找到可用插件。未读取本地密钥或浏览器凭证，未调用真实模型。
此前历史日志查询为空，不能证明没有请求或零费用。
需要OpenRouter Activity在2026-12-02 08:25–08:40 UTC（北京时间16:25–16:40）的脱敏记录：
时间、模型、generation/request ID、状态、prompt/completion Token及cost，两轮都需唯一匹配。
缺证据前保持uncertain、AI关闭，不清账或填零。

## 操作边界

仅SELECT/元数据读取；无线上数据、权限或配置修改，无部署，无真实推理。
原始结构化证据：D:/CodexProjects/MineralGo/outputs/migo-p0-20261204/A-readonly-recovered-20261213.json。
下一步仍为A账单核对；B数据库/部署及C真实模型验收未获授权。
