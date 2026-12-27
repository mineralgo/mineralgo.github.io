// The hosted catalog may still contain older prose. Keep the reviewed science fields
// consistent after the asynchronous Supabase fetch replaces the local first paint.
const correctedFields = {
  nz_pounamu: ['category'],
  lantian_jade: ['category', 'mineral_type', 'stories'],
  norwegian_sunstone: ['name', 'name_en', 'stories', 'sources'],
  zambian_emerald: ['mineral_type', 'stories', 'sources'],
  golden_heliodor: ['name', 'sources'],
}

export function applyScienceCorrections(records, localData) {
  const reviewed = new Map(localData.filter(item => correctedFields[item.id]).map(item => [item.id, item]))
  return records.map(item => {
    const fields = correctedFields[item.id]
    if (!fields) return item
    const reference = reviewed.get(item.id)
    if (!reference) return item
    return { ...item, ...Object.fromEntries(fields.map(key => [key, reference[key]])) }
  })
}
