# A阶段只读核对实际结果

检查日期：2026-12-13（北京时间）。用户选择A后执行。未修改线上数据库、密码、权限、配置或模型开关，未部署，未调用真实模型。

## 成功读取的事实

- Supabase项目：mineral-atlas / xmejqnlituqhrvielcgu，项目元数据返回ACTIVE_HEALTHY。
- 线上migo-agent仍为ACTIVE v4，verify_jwt=false；atlas-analytics为ACTIVE v3。
- 函数列表没有migo-support，说明本轮新支持后台函数尚未部署。
- ACTIVE是函数部署状态，不证明AI开关开启，也不证明模型推理成功。
- 独立health问题检查返回unavailable/hibernated，不能称为检查通过；与项目元数据不同，保留原始差异。

## 被阻塞或缺失的证据

数据库仅执行information_schema.columns只读查询，失败：28P01，postgres密码认证失败。因此未继续猜测字段或读取账本，无法确认今日AI开关、预算、白名单、未决记录状态。
错误来自当前连接通道，不能推断是项目全部业务连接故障。未重置密码、改配置或获取服务密钥绕过。

历史日志只查2026-12-02 08:25–08:40 UTC（北京时间16:25–16:40），按source分组，返回空结果。
这可能与日志保留期或可见性有关，原因未确定；不能当作没有请求/没有费用的证据。

当前没有可用的OpenRouter账户账单连接或已授权登录会话，未取得两轮Activity/generation记录。
历史调用的Token和实际费用继续为未知；未填0、未删除uncertain、未核销账本。

## 下一步所需协助

1. 恢复/重新授权Supabase连接；恢复后仅重复本A阶段只读查询，不需要批准数据库修改。
2. 从OpenRouter Activity导出2026-12-02 08:25–08:40 UTC的脱敏请求记录：时间、模型、generation/request ID、状态、prompt/completion tokens、实际cost。
   不提供API Key、密码、Cookie、聊天原文或图片。若没有记录，请明确说明未找到，不能代填0。
3. 拿到可唯一匹配的两轮账单后，另提交未决账本处置方案。B迁移/部署和C真实模型验收仍未获授权。

## 后续连接已恢复

插件只读查询已成功，AI关闭和1条未决账本得到今日确认；上游费用仍未知。以[最新复核记录](A-readonly-recovered-20261213.md)为准。
