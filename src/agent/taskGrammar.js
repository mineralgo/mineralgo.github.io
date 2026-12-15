// 2026-12-15: ordered task families and whole-utterance forms, not entity routing.
export const normalizeTask=text=>String(text||'').normalize('NFKC').toLowerCase().replace(/[。！？.!?]+$/u,'').trim()
export const TASK_RULES=[
 {id:'semantic.comparison',family:'comparison',pattern:/区别|差别|差异|不同|不一样|一样吗|比较|对比|相比|哪个好|哪个更|\b(?:compar\w*|differences?|different|versus|vs|better|distinguish)\b/i},
 {id:'semantic.explanation',family:'explanation',pattern:/为什么|为何|原因|原理|成因|形成|怎么|咋|怎样|如何|是什么|算不算|是否|属于|算.{0,12}吗|是.{1,20}吗|解释|讲讲|说说|介绍|命名|名字|叫|历史|文化故事|\b(?:why|how|explain|formation|formed|identify|identification|synthetic|natural|named|called|history|story|stories)\b|\bwhat(?:'s| is| are)\b/i},
 {id:'semantic.analysis',family:'analysis',pattern:/分析|综合|研究|深入|评价|判断|建议|推荐|靠谱吗|值不值|意味着|\b(?:analy[sz]\w*|research|recommend|evaluat\w*|assess\w*)\b/i},
 {id:'semantic.temporal',family:'temporal',pattern:/最贵|多少钱|报价|行情|(?:今天|当前|最新|现在|今年|实时|最近).{0,24}(?:价格|拍卖|纪录|记录|贵)|拍卖.{0,8}(?:纪录|记录)|\b(?:current|latest|today|price|pricing|most expensive|auction record|how much)\b/i},
]
export const LOCAL_FORMS=[
 {id:'filter.keep',operation:'filter',context:true,pattern:/^(?:不要其他矿物|不要别的矿物|not other minerals)$/,target:()=>''},
 {id:'catalog.command',operation:'search',pattern:/^(?:找找|找到|查找|搜索|检索|查询|查阅|查一下|查一查|找|搜|查|列出|列一下|筛选|筛一下|显示)\s*(.+)$/},
 {id:'catalog.question.tail',operation:'search',pattern:/^(.+?)(?:有)?哪些$/},
 {id:'catalog.question',operation:'search',pattern:/^(.+?)有哪些(.+)$/,target:m=>m[1]+' '+m[2]},
 {id:'catalog.question.leading',operation:'search',pattern:/^有哪些(.+)$/},
 {id:'catalog.command.en',operation:'search',pattern:/^(?:find|search(?: for)?|look for|list|show|filter)\s+(.+)$/},
 {id:'catalog.question.en',operation:'search',pattern:/^(?:what|which)\s+(.+?)\s+(?:are there|can i find)(?:\s+(.+))?$/,target:m=>m[1]+' '+(m[2]||'')},
 {id:'map.command',operation:'map',pattern:/^(?:定位|标记|标注|在地图上(?:显示|标记|标出))\s*(.+)$/},
 {id:'map.command.en',operation:'map',pattern:/^(?:locate|mark|pin|plot)\s+(.+)$/},
 {id:'detail.command',operation:'open',pattern:/^(?:打开|查看)\s*(.+?)(?:的详情|详情)?$/},
 {id:'detail.command.en',operation:'open',pattern:/^(?:open|view|show details (?:for|of))\s+(.+)$/},
 {id:'favorite.command',operation:'favorite',pattern:/^(?:取消收藏|移除收藏|添加收藏|加入收藏|收藏)\s*(.+)$/},
 {id:'favorite.command.tail',operation:'favorite',pattern:/^(?:把)?(.+?)(?:取消收藏|移除收藏|添加收藏|加入收藏|收藏)$/},
 {id:'favorite.command.en',operation:'favorite',pattern:/^(?:unfavou?rite|favou?rite|save)\s+(.+)$/},
 {id:'filter.correction',operation:'filter',context:true,pattern:/^(?:不要其他矿物[，,]\s*)?(?:只要|只找|仍然只要|还是只要)\s*(.+)$/},
 {id:'filter.exclusion',operation:'filter',context:true,pattern:/^(?:不要|排除|不是)\s*(.+)$/},
 {id:'filter.correction.en',operation:'filter',context:true,pattern:/^(?:only|still only|not other minerals[,.]?\s*only)\s+(.+)$/},
]
export function referenceTask(text){
 const q=normalizeTask(text).replace(/^(?:(?:请|帮我)\s*|please\s+)+/,'')
 let match,operation,target
 if((match=q.match(/^(打开|查看)(.+?)(?:的详情|详情)?$/))){operation='open';target=match[2]}
 else if((match=q.match(/^(?:把)?(.+?)(取消收藏|移除收藏|添加收藏|加入收藏|收藏)$/))){operation=/取消|移除/.test(match[2])?'remove':'add';target=match[1]}
 else if((match=q.match(/^(取消收藏|移除收藏|添加收藏|加入收藏|收藏)(.+)$/))){operation=/取消|移除/.test(match[1])?'remove':'add';target=match[2]}
 else if((match=q.match(/^(open|view|show details (?:for|of)|favorite|favourite|save|unfavorite|unfavourite)\s+(.+)$/))){operation=/^open|^view|^show/.test(match[1])?'open':/^un/.test(match[1])?'remove':'add';target=match[2]}
 else if((match=q.match(/^(add|remove)\s+(.+?)\s+(?:to|from)\s+(?:my\s+)?favou?rites$/))){operation=match[1]==='remove'?'remove':'add';target=match[2]}
 else return null
 target=target.trim()
 if(['它','这颗','那颗','这个','刚才提到的矿物','刚才说的矿物','刚才那颗矿物','刚才的矿物','it','this one','that one','the previous mineral','the mineral you just mentioned'].includes(target))return {operation,index:'single'}
 const zh=target.match(/^第([一二三四五六七八九十]|[1-9][0-9]?)(?:颗|个|条|项|块)(?:矿物|记录)?$/)
 if(zh)return {operation,index:/^\d+$/.test(zh[1])?Number(zh[1])-1:'一二三四五六七八九十'.indexOf(zh[1])}
 const ord=['first','second','third','fourth','fifth','sixth','seventh','eighth','ninth','tenth']
 const en=target.match(/^(?:the )?([a-z]+|\d+(?:st|nd|rd|th))(?: one| mineral| record)?$/)
 if(en){const index=ord.includes(en[1])?ord.indexOf(en[1]):/^\d/.test(en[1])?parseInt(en[1],10)-1:null;if(index!==null)return {operation,index}}
 return null
}
export function analyzeTask(text){
 const q=normalizeTask(text).replace(/^(?:(?:请|帮我|给我|麻烦|能不能)\s*|please\s+|can you\s+|could you\s+)+/,'')
 const questionForm=LOCAL_FORMS.filter(f=>f.operation==='search').some(f=>f.pattern.test(q))
 const matches=TASK_RULES.filter(r=>r.pattern.test(q)&&!(r.id==='semantic.explanation'&&questionForm&&/^(?:what|which)\b/.test(q)&&!/\b(?:how|why|explain|different)\b/.test(q)))
 const form=LOCAL_FORMS.map(f=>{const m=q.match(f.pattern);return m?{rule:f.id,operation:f.operation,requiresContext:!!f.context,target:f.target?f.target(m):m[1]}:null}).find(Boolean)
 const reference=referenceTask(text)
 const operationSignal=!!form||!!reference||/地图|定位|收藏|\b(?:catalog|database|map|favou?rite|open|search|find|list)\b|图鉴|数据库|查找|搜索/.test(q)
 const followup=q.match(/^(?:那|那么)?(.+?)(?:呢|怎么样|咋样)$/)||q.match(/^(?:what about|how about|and)\s+(.+)$/)
 return {rules:matches.map(r=>r.id),families:matches.map(r=>r.family),form,reference,operationSignal,followup:followup?.[1]||null}
}
