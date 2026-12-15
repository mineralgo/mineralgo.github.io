import {isDeterministicQuery,parseQuery} from './catalog.js'
// 2026-12-15: coarse policy routing without an extra model/classifier request.
const operations=/收藏|取消收藏|打开|查看.{0,8}详情|地图|定位|标记|标注|\b(?:favou?rite|unfavou?rite|save|open|locate|mark|pin|plot)\b|on (?:the )?map/i
const lookup=/图鉴|数据库|目录|产地|分布|找找|找到|查找|检索|搜索|有哪些|哪些.{0,8}矿物|\b(?:catalog|database|find|search|localit(?:y|ies)|locations?|deposits?)\b/i
const knowledge=/为什么|为何|怎么|怎样|如何|形成|成因|原理|鉴别|区分|合成|天然|名字|命名|叫|讲讲|解释|科普|介绍|文化故事|历史|研究|深入|\b(?:why|how|explain|formation|formed|identify|identification|distinguish|synthetic|natural|named|called|history|research|story|stories)\b/i
const temporal=/(?:今天|今日|现在|当前|最新|实时|今年|最近|截至).{0,24}(?:价格|多少钱|值|行情|拍卖|纪录|记录|贵)|最贵|最高.{0,8}(?:价格|拍卖|成交)|拍卖.{0,8}(?:纪录|记录)|多少钱|报价|行情|\b(?:today|current|latest|now|real.time|most expensive|record.price|auction record|how much|price|pricing)\b/i
export function classifyIntent(text,{image=false}={}){
 const q=String(text||'').normalize('NFKC'),action=operations.test(q),question=knowledge.test(q),timely=temporal.test(q)
 const parsed=parseQuery(q),hasScope=!!(parsed.continent||parsed.theme||parsed.scopes.length||parsed.terms.length)
 const catalog=lookup.test(q)||hasScope&&isDeterministicQuery(q)
 const kind=image?'image':action&&(question||timely)?'mixed':action?'action':(question||timely)&&catalog?'mixed':timely?'time_sensitive':question?'general_knowledge':catalog?'catalog':'general_knowledge'
 return {kind,timeSensitive:timely,allowCatalogTools:['catalog','action','mixed','image'].includes(kind),allowModelKnowledge:!['catalog','action'].includes(kind),requiresCatalogForActions:true}
}
