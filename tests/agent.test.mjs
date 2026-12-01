import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import {retrieve} from '../src/agent/catalog.js'
import {mockReply} from '../src/agent/mock.js'
import {executeTool} from '../src/agent/tools.js'
const records=JSON.parse(fs.readFileSync(new URL('../src/data/minerals.json',import.meta.url)))
test('Brazil amethyst Chinese and English queries',()=>{for(const q of ['帮我找找巴西的紫水晶','Find amethyst in Brazil'])assert.deepEqual(retrieve(records,q).map(m=>m.id),['brazilian_amethyst'])})
test('European blue mineral filters intersect',()=>{const found=retrieve(records,'欧洲有哪些蓝色矿物？');assert.ok(found.length>0);for(const m of found)assert.match(m.color,/蓝/)})
test('moon mythology requires an existing theme',()=>{const found=retrieve(records,'有哪些与月亮有关的矿物神话？');assert.ok(found.length>0);assert.ok(found.every(m=>m.themes.includes('moon')))})
test('follow-up retains previous record identifiers',()=>assert.deepEqual(retrieve(records,'把它们显示到地图',{ids:['brazilian_amethyst']}).map(m=>m.id),['brazilian_amethyst']))
test('comparison does not substitute imperial topaz or related beryl for blue topaz',async()=>{const r=await mockReply({text:'帮我比较海蓝宝和蓝色托帕石',records});assert.deepEqual(r.ids,['brazilian_aquamarine']);assert.match(r.text,/没有单独的蓝色托帕石/)})
test('unknown mineral is honestly missing',async()=>{const r=await mockReply({text:'不存在的彩虹宇宙矿',records});assert.equal(r.ids.length,0);assert.match(r.text,/没有找到/)})
test('mock image never invents identification',async()=>{const r=await mockReply({image:true,records,text:''});assert.deepEqual(r.ids,[]);assert.match(r.text,/尚未接入视觉模型/)})
const context=()=>({records,user:{id:'test'},favoriteIds:new Set(),toggleFavorite:async()=>{throw new Error('unexpected write')},openMineral:()=>{},showOnMap:()=>{}})
test('unknown tool and extra parameters rejected',async()=>{await assert.rejects(executeTool({name:'sql',args:{query:'drop table minerals'}},context()));await assert.rejects(executeTool({name:'open_mineral',args:{id:'brazilian_amethyst',sql:'evil'}},context()))})
test('unknown and oversized map arguments rejected',async()=>{await assert.rejects(executeTool({name:'show_on_map',args:{ids:['unknown']}},context()));await assert.rejects(executeTool({name:'show_on_map',args:{ids:Array(115).fill('brazilian_amethyst')}},context()))})
test('anonymous favorite write denied',async()=>{const c=context();c.user=null;assert.equal((await executeTool({name:'set_favorite',args:{id:'brazilian_amethyst',value:true}},c)).reason,'auth')})
test('model proposal alone cannot authorize favorite write',async()=>assert.equal((await executeTool({name:'set_favorite',args:{id:'brazilian_amethyst',value:true}},context())).reason,'consent'))
test('explicit favorite is idempotent and reuses existing hook',async()=>{const c=context();let calls=0;c.toggleFavorite=async()=>{calls++;c.favoriteIds.add('brazilian_amethyst');return {ok:true}};const args={id:'brazilian_amethyst',value:true};assert.equal((await executeTool({name:'set_favorite',args},c,{...args,source:'confirmation-button'})).ok,true);assert.equal((await executeTool({name:'set_favorite',args},c,{...args,source:'confirmation-button'})).unchanged,true);assert.equal(calls,1)})
test('search and culture tools use existing catalog',async()=>{const c=context();c.search=q=>retrieve(records,q);assert.equal((await executeTool({name:'search_minerals',args:{query:'巴西紫水晶'}},c))[0].id,'brazilian_amethyst');assert.deepEqual(await executeTool({name:'query_culture',args:{id:'brazilian_amethyst'}},c),records.find(m=>m.id==='brazilian_amethyst').stories)})
