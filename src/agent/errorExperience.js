// 2026-12-15: preset bilingual error messages; no model calls.
const groups=[
 [['INVALID_MODEL_RESPONSE','INVALID_MODEL_ACTION','INVALID_FIELDS','INVALID_TOOL','TOOL_LIMIT'],'format',true,'唔，模型已经回话了，但答案格式没对上，我还没能把它整理好。可以再试一次，或先去图鉴看看。','The model replied, but I could not safely read its answer. You can try again or explore the catalog.'],
 [['RESULT_CONSTRAINT_MISMATCH'],'mismatch',true,'唔，这次答案没有同时符合你要找的矿物和地区，我没有采用不匹配的结果。我们可以再试一次。','The answer did not match your mineral and region. I kept the mismatched results off the map. You can try again.'],
 [['UPSTREAM_RATE_LIMITED','RATE_LIMIT'],'busy',true,'唔，免费模型现在有点忙。等一会儿再试吧，图鉴和地图还可以继续逛。','The free model is busy. Wait a little before trying again; the catalog and map are still available.'],
 [['REQUEST_TIMEOUT','UPSTREAM_NETWORK_ERROR','UPSTREAM_UNAVAILABLE','BACKEND_UNAVAILABLE','HEALTH_UNAVAILABLE'],'connection',true,'唔，这次没能顺利收到答案，可能是连接中断或服务暂时没响应。稍后可以再试；若请求已经发出，仍可能占用一次额度。','I could not receive an answer; the connection or service may have stopped responding. You can try later. An already-sent request may still use an allowance.'],
 [['AUTH_REQUIRED'],'sign_in',false,'我需要先确认是你。请登录后再来聊聊，图鉴和地图现在也能用。','Please sign in so I can recognize you. You can explore the catalog and map meanwhile.'],
 [['NOT_ALLOWED'],'access',false,'我还在小范围试用，你的账户暂时没有模型权限。可以先逛图鉴，或反馈给管理员。','AI is in a limited trial and is not enabled for this account. You can explore the catalog or contact the administrator.'],
 [['USER_DAILY_LIMIT','SITE_DAILY_LIMIT'],'quota',false,'今天的免费探索次数用完啦。额度会在北京时间次日早上 8 点更新，先去图鉴看看吧。','The daily free allowance is used up. It resets at 00:00 UTC (08:00 Beijing time); the catalog is still available.'],
 [['AI_DISABLED'],'paused',false,'我的模型通路暂时休息了，图鉴和地图还在。可以反馈给管理员帮忙检查。','My model connection is paused. The catalog and map are still here; you can ask the administrator to check.'],
 [['MODEL_NOT_AVAILABLE','MODEL_CAPABILITY','MODEL_NOT_CONFIGURED'],'model',false,'当前免费模型暂时不可用，或不支持这次需要的能力。我不会转去付费模型，可以先逛图鉴。','The free model is unavailable or lacks a required capability. I will not switch to a paid model; you can explore the catalog.'],
 [['UPSTREAM_AUTH_ERROR','UPSTREAM_CREDIT_LIMIT','UPSTREAM_REQUEST_REJECTED'],'provider',false,'模型服务没有接受这次请求，需要管理员检查账户或接口设置。先去图鉴看看吧；不会自动改用付费模型。','The model service did not accept this request. An administrator needs to check the account or API settings. No paid fallback will be used.'],
 [['COST_ANOMALY','COST_POLICY_INVALID','MODEL_NOT_FREE','PAID_CALLS_DISABLED','RECONCILIATION_REQUIRED','AUDIT_UNAVAILABLE','QUOTA_UNAVAILABLE'],'safety',false,'为了守住免费预算，我先停下了这次模型操作，需要管理员检查费用或记账状态。图鉴和地图不受影响。','I stopped this model operation to protect the free budget. An administrator needs to check billing or audit status; the catalog and map still work.'],
 [['REQUEST_CONFLICT','REQUEST_ALREADY_USED'],'pending',false,'这次请求已经提交过或正在处理，我没有重复发送。稍后查看结果，或把问题反馈给管理员吧。','This request was already submitted or is still processing. I did not send it twice. Check later or report the issue.'],
 [['INVALID_IMAGE','IMAGE_TOO_LARGE','IMAGE_DIMENSIONS'],'image',false,'这张照片暂时读不了。换一张 5 MB 以内的 JPEG、PNG 或 WebP 图片，再一起看看吧。','I cannot read this photo. Choose a JPEG, PNG or WebP image under 5 MB and try again.'],
 [['INVALID_INPUT','INVALID_CONTEXT','CONTEXT_TOO_LONG','BODY_TOO_LARGE','CONTENT_TYPE','INVALID_BODY','INVALID_JSON','INVALID_KIND'],'input',false,'这次内容有点不合适，试着缩短问题，或清空对话后重新说一次吧。','Try a shorter question, or clear the conversation and ask again.']
]
export function agentErrorExperience(error,en=false){
 const code=typeof error==='string'?error:error?.code,row=groups.find(g=>g[0].includes(code))
 return row?{kind:row[1],canRetry:row[2],text:row[en?4:3],state:'resting'}:{kind:'unknown',canRetry:false,text:en?'Something interrupted this exploration. You can browse the catalog or report it so we can check.':'唔，这次探索遇到了还没确认的状况。先去图鉴看看，或反馈给我们一起排查吧。',state:'resting'}
}
