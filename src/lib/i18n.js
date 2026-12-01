import english from '../data/english.json'

const interfaceEnglish = {
  '矿物目录':'Mineral directory', '展开目录':'Expand directory', '收起目录':'Collapse directory',
  '矿物详情':'Mineral details', '展开详情':'Expand details', '收起详情':'Collapse details',
}

export function readLanguage() {
  try {
    return localStorage.getItem('atlas-language') === 'en' ? 'en' : 'zh-CN'
  } catch {
    return 'zh-CN'
  }
}

let language = readLanguage()

export function setLanguage(next) {
  language = next === 'en' ? 'en' : 'zh-CN'
  document.documentElement.lang = language
  document.title = language === 'en' ? 'MineralGo' : '矿游 · MineralGo'
  try {
    localStorage.setItem('atlas-language', language)
  } catch {
    // Language switching still works when browser storage is unavailable.
  }
}

export function t(text, values = []) {
  if (typeof text !== 'string') return text
  const translated = language === 'en' ? interfaceEnglish[text] || english[text] || text : text
  return translated.replace(/\{(\d+)\}/g, (match, index) => values[index] ?? match)
}

export function localizeMineral(mineral) {
  if (language !== 'en') return mineral
  function translateValue(value) {
    if (typeof value === 'string') return english[value] || value
    if (Array.isArray(value)) return value.map(translateValue)
    if (value && typeof value === 'object') {
      return Object.fromEntries(Object.entries(value).map(([key, item]) => [key, translateValue(item)]))
    }
    return value
  }
  return {
    ...translateValue(mineral),
    name: mineral.name_en || t(mineral.name),
    name_zh: mineral.name,
    region: mineral.region_en || t(mineral.region),
    region_zh: mineral.region,
  }
}
