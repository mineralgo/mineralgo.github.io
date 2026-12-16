import { searchCatalog, retrieve } from './catalog.js'

export const AGENT_CONFIG = Object.freeze({ mode:'mock', dailyFreeCalls:5, maxInputChars:1000, maxTurns:12, maxContextChars:6000, maxImageBytes:5*1024*1024, timeoutMs:25000 })
export const AGENT_STATES = ['idle','thinking','searching','discovering','explaining','complete','failure']

// No model request or pretend vision inference is performed by this provider.
export async function mockReply({ text, image, records, previous, english, filters }) {
  if (image) return { text:english ? 'Photo received. Vision analysis is not connected in this test mode; I cannot identify this specimen yet. A photograph alone cannot establish species, origin, authenticity or value.' : '已收到照片。当前为交互测试模式，尚未接入视觉模型，不能识别这件标本。仅凭照片也不能确定准确种类、产地、真伪或价值。', ids:[], imagePending:true }
  const comparison = /比较|对比|compare|versus|\bvs\b/i.test(text)
  const parts = comparison ? text.replace(/帮我|比较|对比|compare/gi,'').split(/和|与|versus|\bvs\b|\band\b/i) : [text]
  const matches = filters?searchCatalog(records,filters):[...new Map(parts.flatMap(part => retrieve(records,part.trim(),previous)).map(m => [m.id,m])).values()]
  const favorite = /收藏|favorite|favourite/i.test(text)
  const remove = /取消|移除|删除|unfavorite|remove/i.test(text)
  const culture = /神话|传说|文化|myth|legend|culture|月亮|moon/i.test(text)
  const ids = matches.map(m => m.id)
  const missing = english ? 'No matching record was found in the current MineralGo catalog. Try a mineral, region, color or theme. I have no additional verified information.' : '当前矿游资料没有找到匹配记录。可以尝试矿物、地区、颜色或意象名称；我没有额外已核实资料。'
  const textResult = !ids.length ? missing : comparison
    ? (english ? 'Comparison below uses recorded type, color and known locality only. Missing properties and missing minerals cannot be inferred; a locality record does not identify the origin of your specimen.' : '下列对比仅使用已收录的类型、颜色和已知产地。未收录的矿物或性质无法据此推断，图鉴产地也不代表您手中标本的产地。')
    : culture
      ? (english ? 'These records contain related cultural stories. They are cataloged narratives, not scientific evidence; consult the record sources for historical verification.' : '这些图鉴含有相关文化故事。故事属于资料中的叙事与传说，不是科学证据；历史真实性请结合图鉴所附来源核实。')
      : (english ? `Found ${ids.length} catalog records. Their known localities are shown on the map. Open a card to inspect the existing information and sources.` : `找到 ${ids.length} 条图鉴，已将资料中的已知产地显示在地图上。点击卡片可查看现有资料和来源。`)
  const warning = comparison && /蓝色托帕|blue topaz/i.test(text) ? (english ? '\nThe catalog has imperial topaz, but no separate blue topaz record; it cannot substitute for blue topaz.' : '\n当前只有帝王托帕石记录，没有单独的蓝色托帕石图鉴，不能将其当作蓝色托帕石。') : ''
  return { text:textResult+warning, ids, actions:ids.length===1&&/打开|查看详情|\bopen\b|view details/i.test(text)?[{name:'open_mineral',args:{id:ids[0]}}]:[], comparison, culture, pendingFavorite: favorite && ids.length === 1 ? { id:ids[0],value:!remove } : null, needsFavoriteChoice:favorite && ids.length>1 }
}
