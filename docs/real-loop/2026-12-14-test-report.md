# 2026-12-14 本地测试与真实验收状态

- 本地回归：155通过、0失败、0跳过。
- 浏览器：20项断言通过，0 JavaScript错误。真实React/Leaflet→本地统计代理→隔离PGlite，验证失败原因落库、失败重试、手机布局。
- 该浏览器测试有1次故意错误的模型响应fixture，真实模型调用0；不得把它记为实模测试。
- 既有7条本地Mock评测另存，不与实模指标混用。
- 生产构建通过，仍有既有chunk大小提示。
- 真实照片：下载现有图鉴使用的公开CC BY 3.0实拍图，文件/尺寸校验通过；尚未发送给模型。
- 公开模型目录：旧ERNIE未出现在本次目录，现有Nvidia免费模型声明支持所需参数；尚未做推理。
- 真实模型、真实图片输出、真实工具自主选择和费用收据验收：全部待授权，当前不能提供成功证据。

证据目录：D:/CodexProjects/MineralGo/outputs/migo-real-loop-20261214。
all-tests.txt、browser-results.json、build.txt、public-model-catalog.json、configured-model-availability.json、acceptance-assets/source.json、real-acceptance-dry-plan.json。
真实执行后才会生成real-acceptance/result.json；目前不存在“真实成功率”“真实费用0”等结论。

线上仍为main ca927ca、Agent v6、analytics v3、billing v1；PR #5尚未合并；本轮尚未部署。

旧测试曾允许巴西问题检索希腊记录，本轮将其改为符合用户目标的正例，新增跨区结果拒绝反例；模型非法参数归类为502/INVALID_TOOL，用户输入非法仍为400。
