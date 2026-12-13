# 实际实现与使用说明

## 通俗解释

诊断像设备体检，不请大模型回答。浏览器检查联网提示、本地图鉴和只读工具，再读取health。后端看配置/额度/未决账单，不请求模型，因此服务正常不等于模型回答成功。

~~~mermaid
flowchart LR
 U[异常消息或帮助菜单] --> D[DiagnosticCenter]
 D --> L[本地检索和只读工具]
 D --> H[Agent health]
 H --> S[只读快照RPC]
 D --> P[脱敏报告预览]
 P --> E[本地导出]
 P --> C[登录及勾选确认]
 C --> B[认证support代理]
 B --> R[用户JWT受控RPC]
 R --> F[私有反馈表]
 A[管理员后台] --> B
 M[Agent分轮元数据] --> T[私有trace表]
 T --> R
~~~

## 文件与函数

| 文件 | 实际实现 |
|---|---|
| src/agent/catalog.js | retrieve及显式地区约束；产地仅匹配region/region_en |
| supabase/functions/migo-agent/server.mjs | createHandler：两轮协议、阶段日志、health、可选持久化 |
| 同目录diagnostics.mjs | metadata字段白名单；assistantToolMessage瞬时reasoning回传 |
| 同目录health.mjs | healthResult区分关闭/保护/额度/近期失败/尚未验证 |
| src/diagnostics/schema.mjs | cleanReport/redact/aggregateTraces：脱敏、未知值、可信指标 |
| src/diagnostics/client.mjs | runDiagnostics/createSupportClient：六项检查、确认提交、账户校验 |
| src/components/DiagnosticCenter.jsx | 异常/菜单入口、报告展开、预览、确认、导出 |
| src/components/SupportDashboard.jsx | 筛选、反馈转Badcase、归因、回归、完整已记录链路 |
| supabase/functions/migo-support/server.mjs | createSupportHandler：认证、Origin、限体积、用户JWT RPC |

## 用户与管理员操作

异常下方或帮助菜单可检测/反馈/导出。不登录可检测导出；上传反馈需登录、预览脱敏内容并勾选同意。账户切换清空旧草稿，传输前再次确认账户。
默认无聊天、搜索原文、图片、Cookie或凭证字段。备注二次脱敏，但无法保证识别任意形态人为粘贴的秘密；请勿填写敏感信息。
后台计划路由/#/admin/support。前端门禁加数据库is_atlas_admin双重校验；日期按UTC日边界，最多90天。版本/模型/错误/Trace筛选，结果过大拒绝，不能悄悄截断链路。
用户报告为线索，仅同账户trace才标已关联；可转Badcase记录归因/修复/回归。历史没记录的链路不能补造。
指标当前为可读JSON，不是完整趋势统计产品；任务完成率保持null。

## 状态与依赖

service=ok只证明只读依赖可读；modelPath区分closed、blocked、quota_exhausted、upstream_unavailable、ready_unverified。最后一项也没有进行推理。最近错误仅反映五分钟窗口。
浏览器联网提示不证明端到端网络正常；只读自检不证明前次任务完成。
前端VITE_MIGO_SUPPORT_ENABLED及服务端MIGO_SUPPORT_ENABLED默认关闭；新表settings.enabled默认false。新SQL、部署和支持采集需批准；支持开关不启用AI。
日志写失败退回结构化运行日志，受平台保留期影响，不保证无限历史。没有新付费依赖。
