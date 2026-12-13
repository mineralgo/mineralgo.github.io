# 故障证据与未决请求

## 证据等级与历史事实

历史线上事实来自2026-12-04审计会话，本轮未再次读取线上Supabase或OpenRouter。此前文档中的“已开启/零请求”是更早快照，不能覆盖后续故障。
2026-12-02 16:31:29北京时间（08:31:29 UTC）一次文本请求：两轮供应商尝试、search_minerals执行后UPSTREAM_UNAVAILABLE，12512ms，账本uncertain。
Token、实际费用、generation ID、第二轮确切HTTP状态均未知；不能填0。
2026-12-04所见enabled=false、free_only=true、预算0、白名单1人，个人及全站日限各5次。这不是今日配置复核。
历史POST502后403不足以确定上游根因或实际费用。

## 已证实兼容性缺陷

旧server.mjs第二轮未携带tools。OpenRouter要求每轮携带工具定义。本轮修复：两轮均携带tools，第二轮tool_choice=none；保持最多两轮/两工具，瞬时原样回传reasoning_details。
位置：createHandler模型调用、diagnostics.mjs/assistantToolMessage；tests/p0.test.mjs验证真实发出的Mock请求体。
这是已证实的协议缺陷，**不是已证实的历史根因**；缺少历史状态和上游记录，不能断言线上必然恢复。

本轮查阅：[工具协议](https://openrouter.ai/docs/guides/features/tool-calling)、[限流说明](https://openrouter.ai/docs/api/reference/limits)（2026-12-13）。
免费模型通常20次/分钟，账户累计购买不足10 credits通常50次/天，达到门槛通常1000次/天。账户档位/剩余额度未知；不为额度购买服务。
源码默认候选ERNIE文本/研究：baidu/ernie-5.5-flash-preview:free；图片：nvidia/nemotron-3.5-super-vl:free。名称存在不等于今天可用，目录校验也不等于真实多轮兼容。

## 安全处理

1. 不删除uncertain/reserved、不填零、不重放未决请求、不改旧migo_reserve/migo_finish。
2. health标RECONCILIATION_REQUIRED，保留费用保护；不开启AI或付费回退。
3. 授权后按时间、模型、请求/generation ID匹配两轮状态、Token和cost。明确0才记0；缺失、单轮或无法唯一匹配都保持未知。
4. 历史记录不可得则提交证据不足结论及精确人工处置方案，另审后才能执行。不能为验收绕过保护。
5. 新日志不能补造旧generation ID；Mock测试不能消除真实账单未决。

本轮没有账本核销SQL，费用核对仍阻塞真实模型恢复。
