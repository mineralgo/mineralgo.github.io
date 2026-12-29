import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import {normalizeLongitude,nearestLongitude,visibleWorlds,tightPoints,historyEra,groupEntriesByCoordinates} from '../src/lib/mapGeometry.mjs'

test('coincident country-level markers remain selectable as one group',()=>{
 const records=[{id:'a',coordinates:[35.9,104.2]},{id:'b',coordinates:[35.9,104.2]},{id:'c',coordinates:[7.87,80.77]}]
 assert.deepEqual(groupEntriesByCoordinates(records).map(group=>group.map(item=>item.id)),[['a','b'],['c']])
})
test('longitude wraps across many worlds while preserving nearest copy',()=>{
 for(let world=-20;world<=20;world++)for(const lng of [-180,-179,0,179,180]){
 const reference=world*360+179,v=nearestLongitude(lng,reference)
 assert.ok(Math.abs(v-reference)<=180)
 assert.equal(normalizeLongitude(v),normalizeLongitude(lng))
 }
})
test('dateline point group takes the short arc in the current world',()=>{
 for(const reference of [-800,-180,180,800]){
 const group=tightPoints([[10,179],[20,-179]],reference)
 assert.equal(Math.abs(group[0][1]-group[1][1]),2)
 assert.ok(Math.abs((group[0][1]+group[1][1])/2-reference)<=180)
 }
 assert.deepEqual(tightPoints([[100,0],[20,NaN],null]),[])
})
test('world overlay budget stays bounded at low zoom and tracks remote worlds',()=>{
 assert.ok(visibleWorlds(-2000,2000,0).length<=5)
 assert.ok(visibleWorlds(850,1300,1000).includes(3))
})
test('prehistoric history does not become modern or a geological age',()=>{
 assert.equal(historyEra(-40000),'prehistory');assert.equal(historyEra(1727),'discovery')
 for(const invalid of [0,Infinity,NaN,'1727',9999])assert.equal(historyEra(invalid),null)
})
