# 石小广自动账本与成本监控

本轮日期：2026-12-13。用户授权普通开发、修复及不涉及真实付费调用的功能部署；真实付费测试仍需单独批准。OpenRouter锁定期间不查询账户、不执行推理，账本对账双开关关闭。

## 使用方式

网站管理员登录后，进入 /#/admin/billing，点击“读取真实账本”。
查看调用量、已知Token、不完整记录数、已核实费用小计、费用未知数、供应商响应成功率和请求成功率。任务完成率没有独立标注，保持未知。
可按日期筛选（UTC，最多90天）。逐轮明细最多显示500行，但统计按完整日期范围聚合。
预算可手动保存，使用版本校验避免覆盖他人的修改。修改预算不会启用AI或付费。
管理员提醒在后台显示；没有发送邮件、短信或第三方消息，不新增付费告警服务。

## 数据流

~~~mermaid
flowchart LR
 U[已认证白名单用户] --> Q[原次数限制和新免费预留]
 Q --> S[模型调用前持久化逐轮记录]
 S --> M[固定免费模型与max_price=0]
 M --> R[记录响应Token/费用/耗时/状态]
 R --> P[待核对队列]
 C[每5分钟Cron] --> G{对账双开关允许?}
 G -->|否| N[不访问OpenRouter]
 G -->|是| L[短期一次性nonce及租约]
 L --> P
 P --> O[仅GET generation元数据]
 O --> V[校验相同ID及模型]
 V --> B[核实费用/冲突/重试]
 B --> A[后台统计与告警]
~~~

## 重要区别

- status：单轮供应商HTTP响应状态，不等于完整任务结果。
- request_outcome：整个已校验请求是否成功；费用未知仍能是请求成功。
- observed_cost：供应商响应自报费用。
- actual_cost：按generation元数据独立核对的费用；未查到保持NULL。
- billing_status：pending / confirmed / conflict / needs_attention，与调用成败分开。
- round=0：历史汇总导入，不伪造成一次模型调用；历史供应商轮次见旧账本，不推测generation ID。
- 请求成功率不等于任务完成率，后者仍未实现独立验证。

## 现有付费边界

本次依旧只接受 :free 模型、零价目录校验、provider.max_price四项为0、无付费回退。数据库paid_enabled有强制false约束，后台不能打开。
单次/单用户/全站预算字段及变更审计已实现；实际付费入口统一拒绝，范围比阈值限制更严格。
core.mjs/budgetDecision包含未来付费适配器的额度与未知敞口判断，已做模拟测试，**尚未接入任何可付费推理路径**。不把它描述为已通过真实付费验收。
免费通路出现非零费用会形成告警、锁定对应模型，其他模型与本地地图/检索不因此全局停机。实际账单未知不会自动清0。

## 依赖与文件

- supabase/review/billing.sql：3张私有表及2个受控RPC，不修改旧AI函数或旧配置；复制未决旧记录进新表。
- supabase/review/billing-scheduler.sql：pg_cron、pg_net、新tick函数及5分钟任务。
- supabase/functions/migo-billing/core.mjs：收据白名单、ID/模型校验、GET对账、退避。
- 同目录server.mjs/index.ts：管理员认证代理及nonce后台任务。
- supabase/functions/migo-agent/server.mjs：调用前start、逐轮receipt、独立finish。
- src/components/BillingDashboard.jsx：真实数据图表、预算设置、明细与提醒。
- tests/billing.test.mjs：核心、SQL权限、真实Agent钩子、定时器隔离测试。
- scripts/check-billing-browser.mjs：桌面与移动端真实组件/代理/隔离SQL测试。
