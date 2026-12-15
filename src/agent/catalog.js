import { getContinents } from '../data/continents.js'

const groups = [
  ['珍珠','pearl','pearls'],['红宝石','ruby'],['蓝宝石','sapphire'],['祖母绿','emerald'],['翡翠','jade'],['和田玉','nephrite'],['绿松石','turquoise'],['琥珀','amber'],['欧泊','opal'],['碧玺','tourmaline'],['孔雀石','malachite'],['玛瑙','agate'],['钻石','diamond'],['石榴石','garnet'],['绿柱石','beryl'],['橄榄石','peridot'],['尖晶石','spinel'],
  ['巴西', 'brazil'], ['紫水晶', 'amethyst'], ['海蓝宝', 'aquamarine'],
  ['托帕石', 'topaz'], ['萤石', 'fluorite'], ['黄铁矿', 'pyrite'],
  ['水晶', 'quartz'], ['青金石', 'lapis'], ['月光石', 'moonstone'],
  ['中国', 'china'], ['希腊', 'greece', 'greek'], ['印度', 'india'],
  ['智利','chile','chilean'],['秘鲁','peru','peruvian'],['日本','japan','japanese'],['加拿大','canada','canadian'],['澳大利亚','australia','australian'],
  ['蓝', 'blue'], ['紫', 'purple', 'violet'], ['绿', 'green'],
  ['红', 'red'], ['黄', 'yellow', 'golden'], ['白', 'white'], ['黑', 'black'],
]
const categories={珍珠:'pearl',红宝石:'ruby',蓝宝石:'sapphire',祖母绿:'emerald',翡翠:'jade',和田玉:'nephrite',青金石:'lapis',绿松石:'turquoise',琥珀:'amber',欧泊:'opal',碧玺:'tourmaline',孔雀石:'malachite',月光石:'moonstone',玛瑙:'agate',钻石:'diamond',紫水晶:'amethyst',石榴石:'garnet',绿柱石:'beryl',橄榄石:'peridot',尖晶石:'spinel',托帕石:'topaz'}
export const CATEGORY_KEYS=[...new Set(Object.values(categories)), 'quartz','other']
const colorAliases=new Set(['蓝','紫','绿','红','黄','白','黑'])
const regionAliases=new Set(['巴西','中国','希腊','印度','智利','秘鲁','日本','加拿大','澳大利亚'])
const continents = { europe: ['欧洲', 'europe'], asia: ['亚洲', 'asia'], africa: ['非洲', 'africa'], north_america: ['北美', 'north america'], south_america: ['南美', 'south america'], oceania: ['大洋洲', 'oceania'] }
const themes = { moon: ['月亮', '月光', 'moon'], sun: ['太阳', 'sun'], sea: ['海洋', 'sea', 'ocean'], love: ['爱情', 'love'], wine: ['酒神', 'wine', 'dionysus'] }
export const normalize = text => String(text || '').toLowerCase().normalize('NFKC')


// Geographic constraints are never searched in names/stories or silently dropped.
// Unsupported explicit places safely return no catalog record.
function explicitScopes(q,terms){
 const scopes=[]
 const en=q.match(/\b(?:in|from|near)\s+([a-z][a-z -]{1,60})/i)?.[1]?.split(/\s+(?:on the map|please|and|with|show|open)\b/i)[0]?.trim()
 if(en&&!Object.values(continents).flat().includes(en)&&!groups.some(a=>regionAliases.has(a[0])&&a.includes(en)))scopes.push(en)
 const mineral=terms.filter(a=>!regionAliases.has(a[0])&&!colorAliases.has(a[0])).flat().filter(a=>q.includes(a)).sort((a,b)=>q.indexOf(a)-q.indexOf(b))[0]
 if(mineral){
  const before=q.slice(0,q.indexOf(mineral)).split(/[，,；;。]/).at(-1),place=before.match(/(?:来自|产自|位于|在)(.{1,24}?)(?:的)?$/)?.[1]||(before.endsWith('的')?before.slice(0,-1).replace(/^(?:帮我|请|只要|只找|先|核对|查阅|查询|检索|介绍|告诉我|我想要|我要|我想知道|我想|查数据库|看看|看一下|找到|找找|查找|找|搜索)+/g,''):null)
  if(place){let rest=place;for(const a of [...groups.flat(),...Object.values(continents).flat(),...Object.values(themes).flat()].sort((a,b)=>b.length-a.length))rest=rest.split(a).join('')
   rest=rest.replace(/色|的|所有|有关|意象|神话|传说|\s/g,'')
   if(rest)scopes.push(place)
  }
 }
 return scopes
}

export function parseQuery(text) {
  const q = normalize(text)
  // Prefer longer overlapping aliases (e.g. 紫水晶 over 水晶).
  const found = groups.map(aliases => ({ aliases, hit: aliases.filter(a => q.includes(a)).sort((a,b) => b.length-a.length)[0] })).filter(x => x.hit)
  const matched = found.filter(x => !found.some(y => y !== x && y.hit.length > x.hit.length && y.hit.includes(x.hit))).map(x => x.aliases)
  const excludedTerms=matched.filter(a=>{const hit=a.filter(v=>q.includes(v)).sort((a,b)=>b.length-a.length)[0];const prefix=q.slice(Math.max(0,q.indexOf(hit)-18),q.indexOf(hit));return /(?:不要|排除|不是|不包括|不能是|not|excluding|without|except)\s*$/i.test(prefix)})
  const terms=matched.filter(a=>!excludedTerms.includes(a))
  return { terms, excludedTerms, scopes:explicitScopes(q,terms), continent: Object.keys(continents).find(k => continents[k].some(a => q.includes(a))), theme: Object.keys(themes).find(k => themes[k].some(a => q.includes(a))) }
}

function termMatches(m,aliases){
 const first=aliases[0]
 if(categories[first]){
  if(m.category!==categories[first])return false
  // A shell filed beside pearls is not itself a pearl.
  return first!=='珍珠'||/珍珠|\bpearls?\b|_pearl(?:_|$)/i.test([m.name,m.name_en,m.id].join(' '))
 }
 const observedColor=String(m.color||'').replace(/（[^）]*）|\([^)]*\)/g,'')
 const field=normalize(colorAliases.has(first)?observedColor:regionAliases.has(first)?[m.region,m.region_en].join(' '):[m.name,m.name_en,m.id].join(' '))
 return aliases.some(a=>field.includes(a))
}
export function resolveQueryFilters(text,previous={}){
 const f=parseQuery(text),old=previous.filters
 if(!old||!/不要|不是|只要|只找|仍然|还是|再次|刚才|上面|这些|它们|\b(?:only|still|same|those|these|them|previous)\b/i.test(text))return f
 const type=a=>regionAliases.has(a[0])?'region':colorAliases.has(a[0])?'color':'mineral'
 const terms=[...f.terms]
 for(const kind of ['mineral','region','color'])if(!terms.some(a=>type(a)===kind)){
  if(kind==='region'&&(f.continent||f.scopes.length))continue
  terms.push(...(old.terms||[]).filter(a=>type(a)===kind&&!f.excludedTerms.some(x=>x[0]===a[0])))
 }
 const hasNewRegion=f.terms.some(a=>type(a)==='region')||f.scopes.length
 return {...f,terms,excludedTerms:[...(old.excludedTerms||[]),...f.excludedTerms],continent:f.continent||(hasNewRegion?undefined:old.continent),scopes:f.scopes.length?f.scopes:(hasNewRegion||f.continent?[]:old.scopes||[])}
}
export function searchCatalog(records,filters){
 const {terms=[],excludedTerms=[],scopes=[],continent,theme,query,category,region}=filters
 return records.filter(m=>{
  const locality=normalize([m.region,m.region_en].join(' '))
  if(!scopes.every(p=>locality.includes(normalize(p)))||region&&!locality.includes(normalize(region)))return false
  if(continent&&!getContinents(m.coordinates,m.continent).includes(continent))return false
  if(category&&m.category!==category||theme&&!m.themes?.includes(theme))return false
  if(!terms.every(a=>termMatches(m,a))||excludedTerms.some(a=>termMatches(m,a)))return false
  const hay=normalize([m.name,m.name_en,m.region,m.region_en,m.color,m.mineral_type,m.category].join(' '))
  return !query||hay.includes(normalize(query))||m.stories?.some(s=>normalize([s.title,s.content,s.culture].join(' ')).includes(normalize(query)))
 })
}
export function constrainResultIds(records,text,ids,previous={}){
 let filters=resolveQueryFilters(text,previous)
 // Comparison targets are alternatives, not an impossible intersection.
 if(/比较|对比|\b(?:compare|versus|vs)\b/i.test(text))filters={...filters,terms:filters.terms.filter(a=>regionAliases.has(a[0]))}
 const allowed=new Set(searchCatalog(records,filters).map(r=>r.id))
 return {ids:ids.filter(id=>allowed.has(id)),rejectedIds:ids.filter(id=>!allowed.has(id)),filters}
}

export function retrieve(records, text, previous = {}) {
  const filters = resolveQueryFilters(text,previous)
  const followup = /这些|它们|刚才|上面|those|them|these|previous/i.test(text)
  if (followup && !filters.terms.length && !filters.continent && !filters.theme && !filters.scopes.length && !filters.excludedTerms.length && previous.ids?.length) return records.filter(m => previous.ids.includes(m.id))
  if (!filters.terms.length && !filters.continent && !filters.theme && !filters.scopes.length) {
    const exact = records.filter(m => [m.id,m.name,m.name_en].some(v => v && normalize(text).includes(normalize(v))))
    if (exact.length) return exact
    return searchCatalog(records, {query:text.trim()})
  }
  return searchCatalog(records, filters)
}

// Conservative local routing: unexplained words (e.g. an unknown country) must
// reach the model rather than silently being discarded by the alias parser.
export function isDeterministicQuery(text,previous={}) {
  let rest=normalize(text)
  const parsed=resolveQueryFilters(text,previous)
  const followup=previous.ids?.length&&/它们|这些|them|these/i.test(rest)
  if(parsed.scopes.length)return false
  if(!parsed.terms.length&&!parsed.continent&&!parsed.theme&&!followup)return false
  const known=[...groups.flat(),...Object.values(continents).flat(),...Object.values(themes).flat()].sort((a,b)=>b.length-a.length)
  for(const alias of known)rest=rest.split(alias).join('')
  rest=rest.replace(/不要其他矿物|不要别的矿物|不要|排除|不是|只要|只找|仍然|还是|再次|not other minerals|only|still|same|找到|产地|标记|标注|并|上|帮我|请|找找|找|搜索|查找|显示|地图|定位|打开|取消|添加|收藏|比较|对比|神话|传说|矿物|色|有哪些|哪些|有关|它们|这些|在|到|与|和|的|有|\b(?:locations?|localities|locate|mark|pin|plot|it|help me|please|find|search|show|on|the|map|in|from|what|which|minerals?|are|there|myths?|legends?|related to|compare|and|versus|vs|favorite|favourite|remove|add|open|these|them)\b/gi,'').replace(/[\s\p{P}]/gu,'')
  return rest.length===0
}
