import english from '../data/english.json'

const interfaceEnglish = {
 '宝石与矿物详情':'Gem and mineral details','宝石与矿物详情内容':'Gem and mineral details content',
 '宝石学科学说明':'Gemology explanation','科学小卡':'Gemology card',
 '宝石各论 · 科学小卡':'Gem materials · science card',
 '本书各论未单列此材料；补充来源：':'Not separately covered in this book; additional source: ',
 '。这里说明材料类别，不等于对图中标本、产地或处理状态的鉴定。':' This describes the material type and does not identify the pictured specimen, origin, or treatment.',
 '宝石学的三个基础概念':'Three gemology basics',
 '参考：《系统宝石学》，PDF 第 {0} 页。这里说明材料类别，不等于对图中标本、产地或处理状态的鉴定。':'Reference: Systematic Gemology, PDF pages {0}. This describes the material category and does not identify the pictured specimen, origin, or treatment.',
 '（PDF 第 {0} 页）':' (PDF pages {0})',
 '传说 · 已核对出处':'Tradition · source checked','文献 · 已核对出处':'Historical text · source checked',
 '研究 · 已核对出处':'Research · source checked','旧图鉴故事 · 来源待复核':'Earlier atlas story · source review pending',
 '核对出处 ↗':'Check source ↗',
 '软玉':'Nephrite',
 '帮助与反馈':'Help and feedback','检测问题':'Run diagnostics','提交反馈':'Submit feedback','导出诊断报告':'Export diagnostic report',
 '部分底图暂未加载':'Some map tiles could not load','重试':'Retry',
 '史前':'Prehistory','公元前3500年以前':'Before 3500 BCE',
 '查看“{0}”意象矿物':'Explore minerals with the {0} theme',
 '返回原详情':'Back to original mineral',
 '返回“{0}”意象结果':'Back to {0} results',
 '意象导航':'Theme navigation',
 '{0} · 意象矿物':'{0} · Minerals',
 '矿物详情内容':'Mineral details content',
 '意象内容':'Theme content',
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
  const translated = translateValue(mineral)
  return {
    ...translated,
    name: mineral.name_en || t(mineral.name),
    name_zh: mineral.name,
    region: mineral.region_en || t(mineral.region),
    region_zh: mineral.region,
    stories: translated.stories?.map(story => ({
      ...story,
      culture: story.culture_en || story.culture,
      title: story.title_en || story.title,
      content: story.content_en || story.content,
    })),
  }
}
