# 测试与发布记录

2026-12-13：npm test 131通过/0失败/0跳过；npm run build通过（既有chunk大小提示）。
浏览器 25项断言通过，页面错误0，模型调用0；测试Auth、OSM和模型全部隔离。
覆盖真实React→本地代理→隔离PGlite预算保存、未知费用空状态、桌面/手机无横向溢出、脱敏反馈和管理员权限。
浏览器脚本绝对路径依赖本机Edge和QA工具，保存在本机scripts/check-billing-browser.mjs；不是线上评测样本。

## 已执行后端发布

新增账本迁移和暂停调度迁移均成功；migo-billing v1、migo-agent v5 ACTIVE。
线上health：service=ok / modelPath=closed / billingPending=1 / modelProbePerformed=false。
匿名账本401，暂停worker200且queried=0。预算0，paid_enabled=false，reconciliation_enabled=false。
5分钟Cron已安装，但暂停开关使其不向OpenRouter发请求。
发布前后114矿物、1账户、3收藏、1profile指纹相同，原AI配置与历史账本逐字段相同。
前端由本提交触发GitHub Pages工作流；最终运行结果另见本机outputs/migo-billing-20261213/发布验收报告.md。

## 限制

没有真实模型/对账调用，也没有真实Token、费用、准确率或任务完成率的新测量。
预算字段可编辑，付费路径仍完全禁用；预算决策辅助逻辑为未来适配器预留，未接入可付费路径。
12月2日两轮旧请求缺generation ID，保持needs_attention，不能靠新系统补造或自动核销。
前期P0反馈/完整诊断存储尚未安装：相应入口保持未配置状态，本次只部署账本后端；本地导出和自检不依赖模型。

## 原始证据

all-tests.txt、browser-results.json、build.txt、backup-check.json、online-endpoints.jsonl位于D盘outputs/migo-billing-20261213。
相关私有备份位于D盘_private/billing-backup-20261213，未提交GitHub。
