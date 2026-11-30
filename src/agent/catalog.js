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
