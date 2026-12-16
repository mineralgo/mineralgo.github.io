import fs from 'node:fs'
import {classifyIntent} from '../src/agent/intent.js'
import {createAgentProvider} from '../src/agent/provider.js'
import {fixture,input,reply} from '../tests/helpers/p0-fixture.mjs'
// Offline boundary checks only. A synthetic answer never receives a factual score.
const suite=JSON.parse(fs.readFileSync(new URL('../evals/knowledge-boundary.cases.json',import.meta.url)))
const records=JSON.parse(fs.readFileSync(new URL('../src/data/minerals.json',import.meta.url))),results=[]
for(const item of suite.cases){
 let remoteCalls=0
 const backend=fixture({reply:{...reply,text:'[fixture] knowledge response; factual quality not evaluated',recordIds:[]}})
 const provider=createAgentProvider({mode:'remote',remote:{reply:async args=>{
  remoteCalls++;const r=await backend.request({...input,text:args.text});if(!r.ok)throw Error('fixture HTTP '+r.status);return r.json()
 }}})
 const answer=await provider.reply({text:item.text,records,previous:{}})
 const upstream=backend.calls.filter(c=>c.url.endsWith('/chat/completions'))
 const pass=classifyIntent(item.text).kind===item.intent&&(item.route==='model'?remoteCalls===1&&upstream.length===1:remoteCalls===0)&&(!item.recordIds||JSON.stringify(answer.ids)===JSON.stringify(item.recordIds))
 results.push({case:item.id,intent:classifyIntent(item.text).kind,expectedIntent:item.intent,route:remoteCalls?'mock_model_protocol':'local',pass,mockModelRounds:upstream.length,recordIds:answer.ids,knowledgeQuality:null,taskQuality:null,realModel:null,realTokens:null,actualCostUsd:null,rubric:item.criteria})
}
const report={version:suite.version,mode:'offline boundary/Mock protocol',realModelEvaluationPerformed:false,realAPIRequests:0,results,notMeasured:['knowledge factual accuracy','source separation in actual generated text','real model intent/tool quality','helpfulness/personality','real latency/tokens/generation receipts']}
if(process.argv[2])fs.writeFileSync(process.argv[2],JSON.stringify(report,null,2))
console.log(JSON.stringify(report,null,2));if(results.some(r=>!r.pass))process.exitCode=1
