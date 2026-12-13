# 本地测试报告

2026-12-13：npm test **115通过、0失败、0跳过**。原90项+P0专项11项+隔离SQL14项（含父测试）。
scripts/check-p0-browser.mjs：**19项断言通过、0页面JS错误、0模型调用**。
npm run build通过，存在大chunk提示，不阻断构建。
原始证据：D:/CodexProjects/MineralGo/outputs/migo-p0-20261204/ 下all-tests.txt、browser-results.json、build.txt、integrity.json。

## 覆盖

- p0.test.mjs：地区无匹配/未知地区/跟进不串区；二轮tools+reasoning；429与未知费用；非JSON400；health状态；模型无关诊断；脱敏/确认/身份；代理权限；指标。
- p0-support-sql.test.mjs：实际执行待审SQL，模拟anon/authenticated/service_role，伪造actor、匿名JWT、普通用户管理员越权拒绝，字段校验、幂等、日限额、trace链路、过滤、保留期及未决保护。
- 浏览器：真实React和Edge，桌面1440×980/移动375×812，实际本地proxy→隔离PGlite保存，测试入口/详细报告/预览确认/导出、数据库保存、管理员trace关联、Badcase回归持久化、空筛选、移动滚动/无横向溢出、匿名权限。
- 已人工查看diagnostics-desktop.png、diagnostics-mobile.png、admin-support-linked.png。截图中账户/假凭证均为隔离fixture。
- 浏览器所有外部请求拦截；认证、模型、地图瓦片为fixture，无在线读写、无真实推理或费用。
- 测试工具曾出现SQL引号、重复登录初始化和懒加载等待错误，已修正重跑，没有将失败结果算通过。
- 正式来源文件完整性见integrity.json；地图渲染/详情/矿物数据/收藏逻辑保持原样。样式修改只用于诊断/帮助入口，未重设计页面。

## 未验证

没有新增真实模型工具选择准确率、参数准确率、任务完成率、响应延迟或单次成本数据。19项浏览器断言不是19个真实用户样本。
115项通过不代表线上模型恢复；线上Supabase兼容/真实管理员/部署环境及账单仍需审批后验收。
