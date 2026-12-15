# MineralGo 修改记录

## 2026-12-15

- 开始：按用户授权发布 PR #5 候选修复；先记录日期，再修改文件。
- 范围：欧洲珍珠多条件过滤、纠错上下文、任务反馈及失败原因、任务状态、移动端紧凑对话面板、脱敏工具日志、管理员只读收据接口。
- 文件：src/agent/catalog.js、src/components/AgentDock.jsx、src/agent/taskState.js、src/index.css、src/analytics/、src/components/AnalyticsDashboard.jsx、src/components/BillingDashboard.jsx、supabase/functions/migo-agent/、supabase/functions/migo-billing/server.mjs。
- 基线：2026-12-14 候选 bc07ae8e2a494ed9af46fe3df9d240ed7bd5d5b2；此前测试155项、浏览器20项通过，均不等于真实模型验收。
- 发布：执行结果另记 docs/real-loop/2026-12-15-deployment.md；不修改数据库，不开启模型，不调整额度、不调用OpenRouter推理。

## 2026-12-14（追溯记录）

候选修复与测试见 docs/real-loop/2026-12-14-test-report.md；不是当天已上线声明。

## 2026-12-15 本人免费模型试用开启

- 开始：用户明确要求在网站使用大模型；只开启本人账户现有免费试用。
- 范围：atlas_ai.configuration.enabled；不修改模型名单、预算、次数、账本或业务数据。
- 保留：每天个人/全站5次、预算0、付费关闭与费用保护；不运行自动推理占用用户额度。
- 执行结果另记 docs/real-loop/2026-12-15-owner-trial.md。

## 2026-12-15 真实响应格式故障与分层异常反馈

- 开始：只读核查真实请求及日志后，修复非工具首轮回答未结构化时的收尾分支；增加脱敏格式诊断、石小广通俗提示与二级详情。
- 范围：本地代码与隔离测试；生产部署、Key使用、真实调用须另行批准；不修改数据库、额度或模型开关。
- 证据：17:34请求真实两轮工具成功；17:36请求上游200后INVALID_MODEL_RESPONSE；完整原文未采集，具体错误格式未知。
