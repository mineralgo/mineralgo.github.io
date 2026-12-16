export const FAILURE_REASONS={wrong_mineral:['矿物类型不对','Wrong mineral'],wrong_region:['地区不对','Wrong region'],missing_data:['资料缺失','Missing data'],wrong_action:['地图或工具操作不对','Wrong action'],unclear_answer:['回答不清楚','Unclear answer'],image_issue:['识图结果有问题','Image result issue'],other:['其他原因','Other']}
export function taskState(reply){
 if(reply.requiresModel)return 'needs_model'
 if(reply.constraintMismatch||reply.needsReferenceChoice||reply.needsFavoriteChoice)return 'needs_review'
 if(reply.pendingFavorite)return 'awaiting_confirmation'
 if(reply.imagePending)return 'idle'
 if(reply.ids?.length)return 'results'
 return reply.provider==='openrouter'?'responded':'no_match'
}
