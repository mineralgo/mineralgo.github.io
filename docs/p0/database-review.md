# 数据库安全审查（未在线执行）

完整SQL：../../supabase/review/p0-support.sql；最终SHA256见本目录sql-sha256.txt。
新增atlas_support schema、3表settings/feedback/traces、索引及4函数migo_support、migo_diagnostic_write、migo_health_snapshot、migo_support_prune。初始采集关闭。

## 权限

新表RLS+FORCE；anon/authenticated没有私有schema/表访问权。
migo_support为SECURITY DEFINER，固定空search_path，显式限定对象；auth.uid()必须匹配actor，拒绝匿名登录JWT。管理员操作调用现有is_atlas_admin，不信任客户端角色或用户metadata。
仅authenticated执行此窄RPC；代理使用用户JWT，不以service权限代理普通用户管理员读写。
其他3函数仅service_role可执行。health仅只读旧AI配置/账本及新trace；trace写还检查原AI白名单。
服务密钥仍有新表维护能力，泄露是实质风险，禁止进入前端。
本地测试不代替线上函数所有者/旧RLS/平台配置复核。

## 数据影响

不改旧Auth、profiles、矿物、收藏、运营表、AI配置和reserve/finish；不DROP、不清账。
反馈同用户同ID/负载幂等，冲突拒绝；每日10/用户、500/站，事务锁防并发越限。
trace同ID/序号幂等、最多30条/链、100链/白名单用户/天。类型/字段/枚举/体积严格验证；不存原始工具参数、reasoning、聊天和图片。
prune定义删除操作，仅清理新反馈/trace超过90天数据；uncertain/reserved账单关联trace保留。反馈90天后仍可删除。没有安装cron或执行清理。
用户报告不是可信Token/费用数据。

## 执行前备份与只读复核（待审批后执行）

核对项目、管理员UUID、is_atlas_admin定义/授权、旧AI函数/未决记录；对原业务表/账户/账本取得当日逻辑快照、行数和稳定指纹，私有保存并隔离恢复抽查。
当前源码baseline只是代码备份，不是数据库灾备；历史快照不能代表今日一致性，本轮未完成线上备份。
检查新名称无冲突及最终SQL SHA，事务执行异常ROLLBACK，评估DDL锁窗口；脚本非盲目可重复迁移。
提交后重核旧表指纹、矿物/账户/收藏实际数量；历史114矿物仅作历史参考，今日值须重读。确认普通/匿名不能管理员读写，采集仍关闭。

## 回滚

事务失败ROLLBACK。提交后执行p0-support-disable.sql停用新采集、撤回新RPC授权，保留所有表及数据；再回退旧前端及函数版本。
停用health RPC后新health应诚实报依赖不可用。回滚/部署需批准，不重开AI，不修改账本或费用保护。
