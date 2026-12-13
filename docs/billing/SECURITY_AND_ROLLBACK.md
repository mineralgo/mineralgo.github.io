# 安全检查与回滚

## 迁移及权限

新增atlas_billing.policy/calls/alerts，启用RLS+FORCE，撤销anon/authenticated私表访问。
migo_billing_service仅service_role调用，INVOKER及空search_path，处理账本与队列。
migo_billing_admin是受严格Auth管理员检查的窄DEFINER接口，空search_path；拒绝无身份/匿名JWT/非管理员，不用user_metadata。只授予authenticated EXECUTE，不授私有表或整张Auth表读取权。
管理员不能修改paid_enabled/reconciliation_enabled，不能伪造账单或generation。
运行期start/finish会为新请求写原atlas_ai.requests，但旧未决请求不改；不替换旧reserve/finish，回滚保留旧通路。
预算、reserve与start采用同一事务锁，次数检查基于真实旧账本；免费未知费用不再沿用旧全局关停逻辑。
只有元数据进入账本，无聊天、图片、凭证或任意URL输入。

## 对账安全与限制

worker只有固定GET /api/v1/generation，不重发推理，不查询原文。
generation ID必须合法并与返回ID/模型一致；错误/空结果不能计0，最多8轮重试，指数退避1分钟起/最多1天，每批3条。
401/403暂停1小时并提醒；429遵守有限Retry-After。停机后的租约2分钟过期可重取；取不到ID转needs_attention，不虚构ID。
nonce由私有数据库生成、哈希保存、2分钟有效、单次领取；Cron从固定HTTPS目标请求。无新静态共享密钥。
对账默认双关闭：数据库reconciliation_enabled=false且函数环境MIGO_RECONCILIATION_ENABLED缺省false，账户解锁后再单独验收。Cron仍可做本地超时状态维护，不调用OpenRouter。
若上游保留期过后无法查到，需要人工证据，而不是无限自动重试或把未知当0。

## 备份覆盖

D盘私有billing-backup-20261213包含当日AI配置/请求、旧reserve/finish定义、线上migo-agent v4源码，以及矿物/账户/收藏/profile指纹。
AI配置/请求已在PGlite恢复抽查。此为相关对象逻辑备份，不含完整Auth密码/会话、Storage或PITR，不是完整灾备。
迁移采用事务新增，冲突失败，不DROP或清空旧表。迁移前后核对原114矿物、1账户、3收藏、1profile指纹及旧账本/配置。
安装Cron是新运行依赖，不新增付费服务；调度和函数仍消耗现有Supabase额度。

## 无损回滚

先关闭新对账并停用migo-billing-reconcile任务；撤销新免费reserve能力，回退旧Agent v4及旧前端提交，保留新账本供核查。
不删除新表，不改历史uncertain、不填0，不重开AI。
回滚SQL见../../supabase/review/disable-billing.sql。执行前确认版本和是否有正在进行的请求；不要自动撤销finish或导致审计无法落盘。

## 真实验收

锁定解除后，经确认再启用双开关，只先对已知generation ID执行GET，核对幂等/Token/cost/模型匹配与日志。
历史12月2日记录缺两个generation ID，无法仅靠新代码自动补出；仍需上游Activity证据，禁止匹配一条就核销两轮。
真实推理或付费验收另行确认；本轮不以Mock结果冒充供应商真实成功率。
