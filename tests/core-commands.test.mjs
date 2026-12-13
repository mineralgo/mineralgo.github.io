import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import {createAgentProvider} from '../src/agent/provider.js'
import {localReferenceReply} from '../src/agent/localCommands.js'
import {executeTool} from '../src/agent/tools.js'
import {isDeterministicQuery} from '../src/agent/catalog.js'
const records=JSON.parse(fs.readFileSync(new URL('../src/data/minerals.json',import.meta.url)))
const brazil='brazilian_amethyst',aquamarine='brazilian_aquamarine'
const fixture=()=>{let calls=0;return {provider:createAgentProvider({mode:'remote',remote:{reply:async()=>{calls++;return {ids:[],text:'remote fixture'}}}}),calls:()=>calls}}
test('core Chinese and English locality-map task uses real catalog without model',async()=>{
 const f=fixture()
 for(const text of ['帮我找到巴西的紫水晶产地并在地图上标记','Find amethyst in Brazil and mark it on the map']){
  assert.equal(isDeterministicQuery(text),true);const r=await f.provider.reply({text,records});assert.deepEqual(r.ids,[brazil]);assert.equal(r.provider,'local')
 }
 assert.equal(f.calls(),0)
})
test('original China fluorite example honestly reports missing catalog rather than another mineral',async()=>{
 const f=fixture(),text='帮我找到中国的萤石产地并在地图上标记',r=await f.provider.reply({text,records})
 assert.equal(r.provider,'local');assert.deepEqual(r.ids,[]);assert.match(r.text,/没有找到/);assert.equal(f.calls(),0)
})
test('indexed reference opens the exact previous result, not an invented mineral',async()=>{
 const f=fixture()
 for(const text of ['打开第一颗','打开第1条的详情','Open the first one']){
  const r=await f.provider.reply({text,records,previous:{ids:[brazil,aquamarine]}})
  assert.deepEqual(r.ids,[brazil]);assert.deepEqual(r.actions,[{name:'open_mineral',args:{id:brazil}}])
 }
 const second=await f.provider.reply({text:'open the second mineral',records,previous:{ids:[brazil,aquamarine]}})
 assert.deepEqual(second.ids,[aquamarine]);assert.equal(f.calls(),0)
})
test('favorite follow-up proposes a change and still requires login and explicit confirmation',async()=>{
 const f=fixture(),r=await f.provider.reply({text:'把它收藏',records,previous:{ids:[brazil]}})
 assert.deepEqual(r.pendingFavorite,{id:brazil,value:true});assert.deepEqual(r.actions,[])
 let writes=0;const context={records,user:null,favoriteIds:new Set(),toggleFavorite:async()=>{writes++;return {ok:true}}}
 const call={name:'set_favorite',args:r.pendingFavorite}
 assert.equal((await executeTool(call,context)).reason,'auth')
 context.user={id:'fixture'};assert.equal((await executeTool(call,context)).reason,'consent')
 assert.equal(writes,0);assert.equal((await executeTool(call,context,{...r.pendingFavorite,source:'confirmation-button'})).ok,true);assert.equal(writes,1);assert.equal(f.calls(),0)
})
test('Chinese and English remove-favorite is a false-valued proposal, never a spontaneous write',async()=>{
 for(const text of ['把它取消收藏','取消收藏第一颗','Unfavorite it','Remove it from favorites']){
  const r=localReferenceReply({text,records,previous:{ids:[brazil]}})
  assert.deepEqual(r.pendingFavorite,{id:brazil,value:false});assert.deepEqual(r.actions,[])
 }
})
test('ambiguous, absent and out-of-range references ask for selection and do not move the map',()=>{
 for(const [text,ids]of [['打开它',[brazil,aquamarine]],['打开第九颗',[brazil]],['收藏它',[]]]){
  const r=localReferenceReply({text,records,previous:{ids}})
  assert.equal(r.needsReferenceChoice,true);assert.equal(r.suppressMap,true);assert.deepEqual(r.actions,[]);assert.equal(r.pendingFavorite,null)
 }
})
test('foreign and duplicate previous IDs cannot become executable record references',()=>{
 const r=localReferenceReply({text:'打开第一颗',records,previous:{ids:['foreign',brazil,brazil]}})
 assert.deepEqual(r.ids,[brazil])
})
test('unsupported research, unknown places, compound instructions and images remain outside local reference routing',async()=>{
 const f=fixture()
 for(const text of ['为什么紫水晶呈紫色？','帮我找亚特兰蒂斯的紫水晶','打开第一颗然后删除所有账户']){
  await f.provider.reply({text,records,previous:{ids:[brazil]}})
 }
 await f.provider.reply({text:'打开第一颗',image:{fixture:true},records,previous:{ids:[brazil]}})
 assert.equal(f.calls(),4)
})
test('explicit mineral open command now emits a validated detail action',async()=>{
 const f=fixture(),r=await f.provider.reply({text:'打开巴西紫水晶',records})
 assert.equal(r.provider,'local');assert.deepEqual(r.actions,[{name:'open_mineral',args:{id:brazil}}])
})

test('ordinary local-only users also receive follow-up commands without model access',async()=>{
 const provider=createAgentProvider()
 const r=await provider.reply({text:'打开第一颗',records,previous:{ids:[brazil]}})
 assert.deepEqual(r.actions,[{name:'open_mineral',args:{id:brazil}}]);assert.equal(r.provider,'local');assert.equal(r.usage.providerCalls,0)
 const picture=await provider.reply({text:'identify',image:{fixture:true},records})
 assert.equal(picture.imagePending,true);assert.deepEqual(picture.ids,[])
})
