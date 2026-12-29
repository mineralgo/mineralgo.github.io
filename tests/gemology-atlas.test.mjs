import test from 'node:test'
import assert from 'node:assert/strict'
import minerals from '../src/data/minerals.json' with { type: 'json' }
import { GEMOLOGY_ENTRY_PROFILES } from '../src/data/gemologyEntryProfiles.js'
import { getGemologyTheory } from '../src/data/gemologyTheory.js'
import { applyScienceCorrections } from '../src/data/scienceCorrections.js'

test('every atlas entry has a science explanation and a source list', () => {
  assert.equal(minerals.length, 227)
  for (const entry of minerals) {
    const explanation = getGemologyTheory(entry)
    assert.ok(GEMOLOGY_ENTRY_PROFILES[entry.id], entry.id)
    assert.ok(explanation.text && explanation.text_en, entry.id)
    assert.ok(explanation.pages || explanation.source_url, entry.id)
    assert.ok(entry.sources?.length, entry.id)
  }
  for (const [id, explanation] of Object.entries(GEMOLOGY_ENTRY_PROFILES)) {
    assert.ok(minerals.some(entry => entry.id === id), id)
    assert.ok(explanation.text_en, id)
  }
})

test('source-checked stories link directly to their evidence and retain English text', () => {
  const reviewed = minerals.flatMap(entry => entry.stories || [])
  assert.equal(reviewed.length, 265)
  for (const story of reviewed) {
    assert.ok(['tradition', 'record', 'research'].includes(story.kind))
    assert.equal(new URL(story.source_url).protocol, 'https:')
    assert.ok(!story.source_url.includes('wikipedia.org'))
    assert.ok(story.title && story.content && story.title_en && story.content_en)
    assert.ok(story.culture && story.culture_en)
    assert.doesNotMatch(story.source_url, /jsessionid|_exception_statuscode|\.html(?:\/|%20)/i)
  }
})

test('published-data overlay retains reviewed corrections after remote fetch', () => {
  const ids = ['greek_amethyst', 'sri_moonstone', 'magatama_jade', 'andalusite_chiastolite']
  const remote = ids.map(id => ({ id, name: 'old name', stories: [{ title: 'old story' }], sources: [] }))
  const corrected = applyScienceCorrections(remote, minerals)
  for (const entry of corrected) {
    const local = minerals.find(item => item.id === entry.id)
    assert.deepEqual(entry.stories, local.stories)
    assert.deepEqual(entry.sources, local.sources)
  }
  assert.equal(corrected.find(entry => entry.id === 'andalusite_chiastolite').name, minerals.find(entry => entry.id === 'andalusite_chiastolite').name)
})


test('new book entries survive an older hosted catalog response', () => {
  const hosted = minerals.filter(entry => !['sri_lanka_sillimanite', 'ontario_sodalite', 'nanyang_dushan_jade', 'embilipitiya_enstatite', 'qingtian_seal_stone', 'aliva_sphalerite', 'virginia_staurolite', 'arizona_petrified_wood', 'ural_phenakite', 'california_vesuvianite', 'merelani_axinite_mg', 'dong_nai_augite', 'hpakant_albite_jade', 'zhaoqing_duan_inkstone', 'luonan_jingao_dolomite', 'tsumeb_smithsonite', 'besednice_moldavite', 'ratnapura_taaffeite', 'yongde_cassiterite', 'sterling_hill_zincite', 'onganja_cuprite', 'milas_diaspore', 'kilauea_peles_hair', 'sri_lanka_rutile', 'brazil_anatase', 'val_nalps_brookite', 'ivittuut_cryolite', 'ivittuut_chiolite', 'madagascar_dumortierite', 'mahenge_chondrodite', 'westfield_datolite', 'pune_apophyllite_group', 'ouro_preto_euclase', 'kolonne_danburite', 'tsumeb_epidote', 'book_cinnabar', 'book_realgar', 'book_proustite', 'book_periclase', 'book_bismutotantalite', 'book_tremolite', 'book_actinolite', 'book_talc', 'book_kornerupine', 'book_lepidolite_rich_rock', 'book_hemimorphite', 'book_rhodizite_londonite_series', 'book_boracite', 'book_hambergite', 'book_chambersite', 'book_sinhalite', 'book_ulexite', 'book_inderite', 'book_jeremejevite', 'book_howlite', 'book_magnesite', 'book_siderite', 'book_aragonite', 'book_cerussite', 'book_phosgenite', 'book_witherite', 'book_beryllonite', 'book_gaylussite', 'book_augelite', 'book_lazulite', 'book_monazite_group', 'book_vivianite', 'book_herderite', 'book_eosphorite', 'book_wardite', 'book_brazilianite', 'book_amblygonite', 'book_purpurite', 'book_dickinsonite', 'book_wavellite', 'book_ludlamite', 'book_hureaulite', 'book_langbeinite', 'book_barite', 'book_celestine', 'book_anhydrite', 'book_anglesite', 'book_legrandite', 'book_bayldonite', 'book_scorodite', 'book_vanadinite', 'book_scheelite', 'book_wulfenite', 'book_white_chalcedony', 'book_taiwan_blue_chalcedony', 'book_picture_jasper', 'book_red_jasper', 'book_green_jasper', 'book_white_agate', 'book_red_agate', 'book_green_agate', 'book_black_agate', 'book_fire_agate', 'book_enhydro_agate', 'book_banded_sardonyx', 'book_yuhua_stone', 'book_quartzite', 'book_hawk_s_eye', 'book_snowflake_obsidian', 'book_elephant_ivory', 'book_hawksbill_tortoiseshell', 'book_giant_clam_shell', 'book_freshwater_pearl_mussel_shell', 'book_freshwater_mussel_shell', 'book_trochus_shell', 'book_black_lipped_pearl_oyster_shell', 'book_silver_lipped_pearl_oyster_shell', 'book_pearl_oyster_shell'].includes(entry.id))
  const combined = applyScienceCorrections(hosted, minerals)
  assert.equal(combined.length, 227)
  for (const id of ['sri_lanka_sillimanite', 'ontario_sodalite', 'nanyang_dushan_jade', 'embilipitiya_enstatite', 'qingtian_seal_stone', 'aliva_sphalerite', 'virginia_staurolite', 'arizona_petrified_wood', 'ural_phenakite', 'california_vesuvianite', 'merelani_axinite_mg', 'dong_nai_augite', 'hpakant_albite_jade', 'zhaoqing_duan_inkstone', 'luonan_jingao_dolomite', 'tsumeb_smithsonite', 'besednice_moldavite', 'ratnapura_taaffeite', 'yongde_cassiterite', 'sterling_hill_zincite', 'onganja_cuprite', 'milas_diaspore', 'kilauea_peles_hair', 'sri_lanka_rutile', 'brazil_anatase', 'val_nalps_brookite', 'ivittuut_cryolite', 'ivittuut_chiolite', 'madagascar_dumortierite', 'mahenge_chondrodite', 'westfield_datolite', 'pune_apophyllite_group', 'ouro_preto_euclase', 'kolonne_danburite', 'tsumeb_epidote', 'book_cinnabar', 'book_realgar', 'book_proustite', 'book_periclase', 'book_bismutotantalite', 'book_tremolite', 'book_actinolite', 'book_talc', 'book_kornerupine', 'book_lepidolite_rich_rock', 'book_hemimorphite', 'book_rhodizite_londonite_series', 'book_boracite', 'book_hambergite', 'book_chambersite', 'book_sinhalite', 'book_ulexite', 'book_inderite', 'book_jeremejevite', 'book_howlite', 'book_magnesite', 'book_siderite', 'book_aragonite', 'book_cerussite', 'book_phosgenite', 'book_witherite', 'book_beryllonite', 'book_gaylussite', 'book_augelite', 'book_lazulite', 'book_monazite_group', 'book_vivianite', 'book_herderite', 'book_eosphorite', 'book_wardite', 'book_brazilianite', 'book_amblygonite', 'book_purpurite', 'book_dickinsonite', 'book_wavellite', 'book_ludlamite', 'book_hureaulite', 'book_langbeinite', 'book_barite', 'book_celestine', 'book_anhydrite', 'book_anglesite', 'book_legrandite', 'book_bayldonite', 'book_scorodite', 'book_vanadinite', 'book_scheelite', 'book_wulfenite', 'book_white_chalcedony', 'book_taiwan_blue_chalcedony', 'book_picture_jasper', 'book_red_jasper', 'book_green_jasper', 'book_white_agate', 'book_red_agate', 'book_green_agate', 'book_black_agate', 'book_fire_agate', 'book_enhydro_agate', 'book_banded_sardonyx', 'book_yuhua_stone', 'book_quartzite', 'book_hawk_s_eye', 'book_snowflake_obsidian', 'book_elephant_ivory', 'book_hawksbill_tortoiseshell', 'book_giant_clam_shell', 'book_freshwater_pearl_mussel_shell', 'book_freshwater_mussel_shell', 'book_trochus_shell', 'book_black_lipped_pearl_oyster_shell', 'book_silver_lipped_pearl_oyster_shell', 'book_pearl_oyster_shell']) {
    assert.equal(combined.filter(entry => entry.id === id).length, 1)
  }
})

test('older hosted narratives cannot undo the bilingual review or its sources', () => {
  const entries = minerals.filter(entry => entry.stories?.length)
  assert.equal(entries.length, 149)
  const unknown = { id: 'remote-extra', stories: [{ title: 'remote' }] }
  const remote = entries.map(({ id }) => ({
    id, stories: [{ title: 'stale' }], sources: [], mineral_type: 'stale', remoteField: true,
  }))
  const result = applyScienceCorrections([...remote, unknown], minerals)
  assert.deepEqual(result.find(x => x.id === unknown.id), unknown)
  for (const local of entries) {
    const corrected = result.find(x => x.id === local.id)
    assert.equal(corrected.remoteField, true)
    assert.deepEqual(corrected.stories, local.stories)
    assert.deepEqual(corrected.sources, local.sources)
    assert.equal(corrected.mineral_type, local.mineral_type)
    for (const story of corrected.stories) {
      assert.ok(corrected.sources.some(source => source.url === story.source_url), local.id)
    }
  }
  assert.equal(result.find(x => x.id === 'nz_pounamu').category, entries.find(x => x.id === 'nz_pounamu').category)
})

test('book corrections separate iolite from sunstone and arsenates from phosphates', () => {
  assert.match(GEMOLOGY_ENTRY_PROFILES.norwegian_sunstone.pages, /336/)
  assert.match(GEMOLOGY_ENTRY_PROFILES.book_scorodite.text, /FeAsO₄·2H₂O/)
  assert.doesNotMatch(GEMOLOGY_ENTRY_PROFILES.book_scorodite.text, /磷酸盐/)
})
