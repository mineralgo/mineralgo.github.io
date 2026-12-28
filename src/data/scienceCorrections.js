// The hosted catalog may still contain older prose. Keep the reviewed science fields
// consistent after the asynchronous Supabase fetch replaces the local first paint.
const correctedFields = {
  ural_malachite: ['stories'],
  meso_obsidian: ['stories'],
  nz_pounamu: ['category', 'stories'],
  russian_alexandrite: ['stories'],
  bloodstone_heliotrope: ['stories'],
  rose_quartz: ['stories'],
  nz_pounamu: ['category'],
  lantian_jade: ['category', 'mineral_type', 'stories'],
  norwegian_sunstone: ['name', 'name_en', 'stories', 'sources'],
  zambian_emerald: ['mineral_type', 'stories', 'sources'],
  golden_heliodor: ['name', 'sources'],
  tahitian_pearl: ['stories', 'sources'],
  mediterranean_pearl: ['stories', 'sources'],
  hepu_pearl: ['stories', 'sources'],
  mogok_ruby: ['stories', 'sources'],
  badakhshan_lapis: ['stories', 'sources'],
  muzo_emerald: ['stories', 'sources'],
  ceylon_sapphire: ['stories', 'sources'],
  merelani_tanzanite: ['stories', 'sources'],
  baltic_amber: ['stories', 'sources'],
  cooberpedy_opal: ['stories', 'sources'],
  neyshabur_turquoise: ['stories', 'sources'],
  hetian_nephrite: ['stories', 'sources'],
  andalusite_chiastolite: ['name', 'name_en', 'region', 'region_en', 'coordinates', 'stories', 'sources'],
  greek_amethyst: ['stories', 'sources'],
  sri_moonstone: ['stories', 'sources'],
  magatama_jade: ['stories', 'sources'],
}

export function applyScienceCorrections(records, localData) {
  const reviewed = new Map(localData.filter(item => correctedFields[item.id]).map(item => [item.id, item]))
  const corrected = records.map(item => {
    const fields = correctedFields[item.id]
    if (!fields) return item
    const reference = reviewed.get(item.id)
    if (!reference) return item
    return { ...item, ...Object.fromEntries(fields.map(key => [key, reference[key]])) }
  })
  // Keep newly authored atlas entries visible when the hosted catalog still has the older count.
  const remoteIds = new Set(corrected.map(item => item.id))
  const locallyAddedIds = new Set([
    'sri_lanka_sillimanite', 'ontario_sodalite', 'nanyang_dushan_jade',
    'embilipitiya_enstatite', 'qingtian_seal_stone',
    'aliva_sphalerite', 'virginia_staurolite', 'arizona_petrified_wood',
    'ural_phenakite', 'california_vesuvianite', 'merelani_axinite_mg',
    'dong_nai_augite', 'hpakant_albite_jade', 'zhaoqing_duan_inkstone',
    'luonan_jingao_dolomite', 'tsumeb_smithsonite', 'besednice_moldavite',
    'ratnapura_taaffeite', 'yongde_cassiterite',
    'sterling_hill_zincite', 'onganja_cuprite', 'milas_diaspore',
    'kilauea_peles_hair',
    'sri_lanka_rutile', 'brazil_anatase', 'val_nalps_brookite',
    'ivittuut_cryolite', 'ivittuut_chiolite',
    'madagascar_dumortierite', 'mahenge_chondrodite', 'westfield_datolite',
    'pune_apophyllite_group', 'ouro_preto_euclase', 'kolonne_danburite', 'tsumeb_epidote',
    'book_cinnabar', 'book_realgar', 'book_proustite', 'book_periclase', 'book_bismutotantalite', 'book_tremolite', 'book_actinolite', 'book_talc', 'book_kornerupine', 'book_lepidolite_rich_rock', 'book_hemimorphite', 'book_rhodizite_londonite_series', 'book_boracite', 'book_hambergite', 'book_chambersite', 'book_sinhalite', 'book_ulexite', 'book_inderite', 'book_jeremejevite', 'book_howlite', 'book_magnesite', 'book_siderite', 'book_aragonite', 'book_cerussite', 'book_phosgenite', 'book_witherite', 'book_beryllonite', 'book_gaylussite', 'book_augelite', 'book_lazulite', 'book_monazite_group', 'book_vivianite', 'book_herderite', 'book_eosphorite', 'book_wardite', 'book_brazilianite', 'book_amblygonite', 'book_purpurite', 'book_dickinsonite', 'book_wavellite', 'book_ludlamite', 'book_hureaulite', 'book_langbeinite', 'book_barite', 'book_celestine', 'book_anhydrite', 'book_anglesite', 'book_legrandite', 'book_bayldonite', 'book_scorodite', 'book_vanadinite', 'book_scheelite', 'book_wulfenite',
    'book_white_chalcedony', 'book_taiwan_blue_chalcedony', 'book_picture_jasper', 'book_red_jasper', 'book_green_jasper', 'book_white_agate', 'book_red_agate', 'book_green_agate', 'book_black_agate', 'book_fire_agate', 'book_enhydro_agate', 'book_banded_sardonyx', 'book_yuhua_stone', 'book_quartzite', 'book_hawk_s_eye', 'book_snowflake_obsidian', 'book_elephant_ivory', 'book_hawksbill_tortoiseshell', 'book_giant_clam_shell', 'book_freshwater_pearl_mussel_shell', 'book_freshwater_mussel_shell', 'book_trochus_shell', 'book_black_lipped_pearl_oyster_shell', 'book_silver_lipped_pearl_oyster_shell', 'book_pearl_oyster_shell',
  ])
  return [...corrected, ...localData.filter(item => locallyAddedIds.has(item.id) && !remoteIds.has(item.id))]
}
