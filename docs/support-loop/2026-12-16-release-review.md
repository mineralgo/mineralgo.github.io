# 2026-12-16 诊断与反馈：合并授权审查

状态：**未获本轮生产授权，未执行**。本文件将生产部署、完整新增SQL和开启反馈集中列明；本轮不申请真实模型调用，不产生模型付费测试。

## 完整SQL与影响

- [完整安装SQL](../../supabase/review/p0-support.sql)：事务内新增 atlas_support schema，3张表、5个函数、5个显式辅助索引（另有主键索引）；默认 enabled=false。
- [单独开启反馈SQL](../../supabase/review/enable-support-20261216.sql)：检查原免费/预算/人数与每日次数保护仍在，只更新新 settings 的 enabled。**不打开AI、不改额度、不改白名单、不改模型、不处理未决账单。**
- 安装不是幂等脚本：schema或同名函数已存在则中止，不覆盖未知线上对象。执行前核对名称、SQL SHA256和版本。

| 对象 | 用途与授权 |
|---|---|
| atlas_support.settings | 只存一个反馈开关，默认false；原业务设置不改 |
| atlas_support.feedback | 报告UUID、内部归属、时间、脱敏report、可选说明、处理/Badcase/归因/回归信息 |
| atlas_support.traces | 服务端脱敏事件，trace+sequence幂等主键；无聊天、照片或任意工具参数原文 |
| public.migo_support(uuid,text,jsonb) | authenticated执行；auth.uid必须等于p_actor，拒绝匿名JWT。管理员读写处理记录再次调用既有is_atlas_admin。SECURITY DEFINER固定空search_path，不授予私有表读取 |
| public.migo_diagnostic_write(uuid,uuid,jsonb) | 仅service_role执行和insert/select traces，限定模型试用白名单用户、固定字段及大小；前端不可调用 |
| public.migo_health_snapshot(uuid) | 仅service_role窄读配置、额度和近期错误 |
| public.migo_support_snapshot(uuid,uuid) | 仅service_role窄读配置/额度、当前账户的指定请求和对应工具/账单状态；不返回身份与内容 |
| public.migo_support_prune() | 仅service_role，手动维护新反馈/追踪；不安装cron，本次不调用 |

三张新表均 ENABLE/FORCE RLS，并撤销 PUBLIC/anon/authenticated 直接表和schema权限；没有给普通用户添加直读策略。服务端以经过Auth验证的UID调用窄读，以用户令牌调用反馈/管理员RPC。service_role无需获得整张Auth表读取权；没有新增Auth权限、修改管理员名单或业务RLS。

安装执行的写入仅新settings默认false；包含的 ALTER/REVOKE/GRANT 仅针对新对象。`migo_support`与`prune`函数体内有UPDATE/DELETE定义：前者仅更新新反馈处理记录，后者未来显式维护时删除90天以前的新反馈及已结清相关追踪，保留uncertain/reserved相关追踪。本次安装不执行这些DELETE。**没有DROP/TRUNCATE，没有现有业务DELETE/UPDATE。**

风险边界：SQL失败由事务回滚；成功后创建新对象及增加存储占用。已有用户/矿物/收藏/AI和账本只读。线上并发可能自然新增收藏或用户，不能将新计数强制回到旧快照。基础设施故障、操作员错误与灾备恢复不由一份新增SQL消除。

## 备份与执行前硬检查

1. 本地UI/支持代码修改前备份已放 `D:/CodexProjects/MineralGo/outputs/migo-support-20261216/backup`；旧线上Git版本main `96d1884`、Agent v7保持可恢复。发布前导出当前云函数源码/配置清单，秘密只核对名称/存在性，不输出值。
2. **尚未做本次发布窗口的生产完整备份，不能宣称已经具备灾难恢复。** 获授权后，先核对管理员UID、表结构、RLS/函数授权、新schema不存在、线上函数版本、AI免费政策；对以下现有22张表制作新逻辑快照及行数/稳定排序指纹，并保存到D盘私有目录：public.atlas_settings、cart_items、categories、favorites、listing_certificates、listing_favorites、listings、minerals、profiles、prohibited_keywords、restricted_categories；atlas_private.administrators；atlas_ai.configuration/requests；atlas_billing.alerts/calls/policy；atlas_analytics.agent_spans/events/excluded_users/rate_buckets/settings。Auth仅核对必要账户ID/创建时间与总量，不导出密码哈希、会话或密钥。对AI配置/请求及账本做只读一致性快照；快照文件不提交GitHub。
3. 逻辑快照覆盖经列明业务表、设置和账本；**不是全项目灾备，不含Storage原文件、全部Auth内部表、PITR或供应商快照**。不购买备份服务。若授权人不接受此范围则暂停迁移。
4. 迁移前后比较同一范围结构与指纹。业务用户并发写入造成差异时解释实际新增，不能自动覆盖用户数据。发现非预期差异或版本漂移立即停止，先关闭新入口。

## 待一次性批准的执行顺序

1. 复核上述版本与备份后，只执行列明的完整安装SQL；采集仍关闭。
2. 部署新 `migo-support` 与 PR #6 的 `migo-agent`，不部署其他函数。新support拟采用与现有项目兼容的网关 `verify_jwt=false`，但函数对所有非OPTIONS操作强制访问Auth服务器验证用户，RPC再核对auth.uid，管理员再查数据库身份。它不是开放匿名操作；此设置必须纳入批准范围。若平台要求变更则停止说明，不能临时绕过。
3. 设置已有Edge Secrets中的 **MIGO_SUPPORT_ENABLED=true**（新功能开关）。这是全项目环境开关，原函数仅Agent的诊断持久化使用；不修改OpenRouter Key或AI开关。先查设置默认false，确保不在页面未就绪时采集。
4. 将 PR #6 的明确commit合并到main，GitHub Pages工作流构建 `VITE_MIGO_SUPPORT_ENABLED=true`，发布前端。该合并同时包含已审查的响应格式修复、知识边界、完整意图路由与本轮反馈改进；不包含社交/旅行/视觉重设计。
5. 执行单独开启SQL（只启用新反馈表开关）。只读诊断本身不写报告、不占模型次数；服务端追踪只在今后真实用户主动模型请求时保存脱敏元数据。
6. 本人管理员登录后提交 **一条明确标为发布验收的真实反馈**，在管理员后台查同一UUID、归因/回归记录；普通账户或未登录的权限验收使用自有合法测试身份，不伪造真实用户。本轮不发送AI问题、不调用推理、不花模型费用。

实际免费模型端到端验收另行列计划和授权，不能把诊断/反馈上线认定为模型恢复。若批准范围不含任何一步，则不要暗中执行该步，也不要把前端单独发布成“已跑通”。

## 回滚：保留用户资料

- 第一止损：从受信管理员SQL关闭 `atlas_support.settings.enabled`；停用 `MIGO_SUPPORT_ENABLED` 的采集。模型、地图、图鉴、收藏继续按既有配置运行。
- 若新Support服务故障，保留已有表及报告、停用新函数或恢复上一个已验收版本；不DROP schema，不删除报告，不修改原账单或uncertain记录。
- 若PR #6前端/Agent出现回归，恢复事先保存的Pages产物/Git版本与Agent v7源码/原配置。前端恢复后不再显示新反馈入口；管理员后续可安全导出新报告。不要通过改业务数据“修复UI”。
- 回滚SQL（仅本轮新对象，需确认schema存在）为 `begin; update atlas_support.settings set enabled=false where id; commit;`。它不是恢复所有数据库状态的灾备脚本。
- 安装事务失败时回滚当前事务即可；成功后采用关闭功能与版本恢复的非破坏性回滚，**不执行删除新表的down迁移**。

## 文件指纹

- p0-support.sql SHA256：`F45448EFE4F996F0CFB82DE72ACB8B5BF0CE67D822AE11246AFFFEA20F7A61DE`
- enable-support-20261216.sql SHA256：`A09348F57C48ED2A297480642BA026E247A88B662A059E2C130CAC1157E7C7B2`

批准前请阅读完整SQL、文件指纹与本审查。生产执行后另交真实部署版本、实际迁移结果和用户→管理员验收记录，当前文件不是线上成功报告。