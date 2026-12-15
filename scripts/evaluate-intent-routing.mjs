import fs from 'node:fs'
import {createAgentProvider} from '../src/agent/provider.js'
const suite=JSON.parse(fs.readFileSync(new URL('../evals/intent-routing.cases.json',import.meta.url)))
const records=JSON.parse(fs.readFileSync(new URL('../src/data/minerals.json',import.meta.url))),results=[]
for(const item of suite.cases){
 let remoteDispatches=0;const rows=[]
 const provider=createAgentProvider({mode:'remote',onRouteDecision:r=>rows.push(r),remote:{reply:async()=>{remoteDispatches++;return {text:'[fixture] remote dispatch, not real inference',ids:[]}}}})
 await provider.reply({text:item.text,records,previous:{}})
 const actual=remoteDispatches?'remote':'local',row=rows.at(-1)
 results.push({case:item.id,expected:item.route,actual,pass:actual===item.route,intent:row.intent,rules:row.rules,reason:row.reason,confidence:row.confidence,modelCallStatus:row.modelCallStatus,reportedModelCalls:row.reportedModelCalls,actualModelCallsInHarness:0})
}
const report={suite:'sentence-level routing admission',version:suite.version,realModelEvaluationPerformed:false,newRealModelCalls:0,rawPromptsInDecisionLog:false,results,notMeasured:['real model intent accuracy','model answer quality','real tokens/cost','real latency']}
if(process.argv[2])fs.writeFileSync(process.argv[2],JSON.stringify(report,null,2))
console.log(JSON.stringify(report,null,2));if(results.some(r=>!r.pass))process.exitCode=1
