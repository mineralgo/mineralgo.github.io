# MineralGo 修改记录

## 2026-12-15

- 开始：按用户授权发布 PR #5 候选修复；先记录日期，再修改文件。
- 范围：欧洲珍珠多条件过滤、纠错上下文、任务反馈及失败原因、任务状态、移动端紧凑对话面板、脱敏工具日志、管理员只读收据接口。
- 文件：src/agent/catalog.js、src/components/AgentDock.jsx、src/agent/taskState.js、src/index.css、src/analytics/、src/components/AnalyticsDashboard.jsx、src/components/BillingDashboard.jsx、supabase/functions/migo-agent/、supabase/functions/migo-billing/server.mjs。
- 基线：2026-12-14 候选 bc07ae8e2a494ed9af46fe3df9d240ed7bd5d5b2；此前测试155项、浏览器20项通过，均不等于真实模型验收。
- 发布：执行结果另记 docs/real-loop/2026-12-15-deployment.md；不修改数据库，不开启模型，不调整额度、不调用OpenRouter推理。

## 2026-12-14（追溯记录）

候选修复与测试见 docs/real-loop/2026-12-14-test-report.md；不是当天已上线声明。
