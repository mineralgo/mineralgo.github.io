// The model may propose these operations; the browser validates every argument.
// Only the explicit UI confirmation supplies write consent. Model text cannot.
export const TOOL_SCHEMAS = [
  { name:'search_minerals', fields:['query'] },
  { name:'show_on_map', fields:['ids'] },
  { name:'open_mineral', fields:['id'] },
  { name:'query_culture', fields:['id'] },
  { name:'set_favorite', fields:['id','value'] },
]

export async function executeTool(call, context, consent = null) {
  const schema = TOOL_SCHEMAS.find(t => t.name === call?.name)
  if (!schema || !call.args || typeof call.args !== 'object' || Array.isArray(call.args)) throw new Error('Invalid tool')
  if (Object.keys(call.args).some(k => !schema.fields.includes(k)) || schema.fields.some(k => !Object.hasOwn(call.args,k))) throw new Error('Invalid arguments')
  const { id, ids, query, value } = call.args
  const known = id => typeof id === 'string' && context.records.some(m => m.id === id)
  if (id !== undefined && !known(id)) throw new Error('Unknown mineral')
  if (ids !== undefined && (!Array.isArray(ids) || !ids.length || ids.length > 114 || !ids.every(known))) throw new Error('Invalid mineral list')
  switch (call.name) {
    case 'search_minerals':
      if (typeof query !== 'string' || !query.trim() || query.length > 1000) throw new Error('Invalid query')
      return context.search(query)
    case 'query_culture': return context.records.find(m => m.id === id).stories || []
    case 'show_on_map': context.showOnMap([...new Set(ids)]); return { ok:true }
    case 'open_mineral': context.openMineral(id); return { ok:true }
    case 'set_favorite':
      if (typeof value !== 'boolean') throw new Error('Invalid favorite value')
      if (!context.user) return { ok:false, reason:'auth' }
      if (!consent || consent.id !== id || consent.value !== value || consent.source !== 'confirmation-button') return { ok:false, reason:'consent' }
      if (context.favoriteIds.has(id) === value) return { ok:true, unchanged:true }
      // Existing Supabase hook and RLS remain authoritative.
      return context.toggleFavorite(id)
  }
}
