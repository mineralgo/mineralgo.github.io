import { getContinents } from '../data/continents.js'

const groups = [
  ['巴西', 'brazil'], ['紫水晶', 'amethyst'], ['海蓝宝', 'aquamarine'],
  ['托帕石', 'topaz'], ['萤石', 'fluorite'], ['黄铁矿', 'pyrite'],
  ['水晶', 'quartz'], ['青金石', 'lapis'], ['月光石', 'moonstone'],
  ['中国', 'china'], ['希腊', 'greece', 'greek'], ['印度', 'india'],
  ['蓝', 'blue'], ['紫', 'purple', 'violet'], ['绿', 'green'],
  ['红', 'red'], ['黄', 'yellow', 'golden'], ['白', 'white'], ['黑', 'black'],
]
const colorAliases=new Set(['蓝','紫','绿','红','黄','白','黑'])
const regionAliases=new Set(['巴西','中国','希腊','印度'])
const continents = { europe: ['欧洲', 'europe'], asia: ['亚洲', 'asia'], africa: ['非洲', 'africa'], north_america: ['北美', 'north america'], south_america: ['南美', 'south america'], oceania: ['大洋洲', 'oceania'] }
const themes = { moon: ['月亮', '月光', 'moon'], sun: ['太阳', 'sun'], sea: ['海洋', 'sea', 'ocean'], love: ['爱情', 'love'], wine: ['酒神', 'wine', 'dionysus'] }
export const normalize = text => String(text || '').toLowerCase().normalize('NFKC')

export function parseQuery(text) {
  const q = normalize(text)
  // Prefer longer overlapping aliases (e.g. 紫水晶 over 水晶).
  const found = groups.map(aliases => ({ aliases, hit: aliases.filter(a => q.includes(a)).sort((a,b) => b.length-a.length)[0] })).filter(x => x.hit)
  const terms = found.filter(x => !found.some(y => y !== x && y.hit.length > x.hit.length && y.hit.includes(x.hit))).map(x => x.aliases)
  return { terms, continent: Object.keys(continents).find(k => continents[k].some(a => q.includes(a))), theme: Object.keys(themes).find(k => themes[k].some(a => q.includes(a))) }
}

export function searchCatalog(records, filters) {
  const { terms = [], continent, theme, query } = filters
  return records.filter(m => {
    if (continent && !getContinents(m.coordinates, m.continent).includes(continent)) return false
    if (theme && !m.themes?.includes(theme)) return false
    const hay = normalize([m.name, m.name_en, m.region, m.region_en, m.color, m.mineral_type, m.category].join(' '))
    if (!terms.every(aliases => {
      const first=aliases[0]
      // Parenthetical comparisons are not an observed color or mineral name.
      const observedColor=String(m.color||'').replace(/（[^）]*）|\([^)]*\)/g,'')
      const field=normalize(colorAliases.has(first)?observedColor:regionAliases.has(first)?[m.region,m.region_en].join(' '):[m.name,m.name_en,m.id].join(' '))
      return aliases.some(a => field.includes(a))
    })) return false
    return !query || hay.includes(normalize(query)) || m.stories?.some(s => normalize([s.title,s.content,s.culture].join(' ')).includes(normalize(query)))
  })
}

export function retrieve(records, text, previous = {}) {
  const filters = parseQuery(text)
  const followup = /这些|它们|刚才|上面|those|them|these|previous/i.test(text)
  if (followup && !filters.terms.length && !filters.continent && !filters.theme && previous.ids?.length) return records.filter(m => previous.ids.includes(m.id))
  if (!filters.terms.length && !filters.continent && !filters.theme) {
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
  const parsed=parseQuery(text)
  const followup=previous.ids?.length&&/它们|这些|them|these/i.test(rest)
  if(!parsed.terms.length&&!parsed.continent&&!parsed.theme&&!followup)return false
  const known=[...groups.flat(),...Object.values(continents).flat(),...Object.values(themes).flat()].sort((a,b)=>b.length-a.length)
  for(const alias of known)rest=rest.split(alias).join('')
  rest=rest.replace(/帮我|请|找找|找|搜索|查找|显示|地图|定位|打开|取消|添加|收藏|比较|对比|神话|传说|矿物|色|有哪些|哪些|有关|它们|这些|在|到|与|和|的|有|\b(?:help me|please|find|search|show|on|the|map|in|from|what|which|minerals?|are|there|myths?|legends?|related to|compare|and|versus|vs|favorite|favourite|remove|add|open|these|them)\b/gi,'').replace(/[\s\p{P}]/gu,'')
  return rest.length===0
}
