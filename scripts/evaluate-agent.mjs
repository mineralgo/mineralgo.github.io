import fs from 'node:fs'
import { performance } from 'node:perf_hooks'
import { mockReply } from '../src/agent/mock.js'

// Local regression results are deliberately separate from real model scores.
const records=JSON.parse(fs.readFileSync(new URL('../src/data/minerals.json',import.meta.url)))
const cases=[
  {id:'brazil-cn',text:'帮我找找巴西的紫水晶',expected:['brazilian_amethyst']},
  {id:'brazil-en',text:'Find amethyst in Brazil',expected:['brazilian_amethyst'],english:true},
  {id:'europe-blue',text:'欧洲有哪些蓝色矿物？',check:r=>r.ids.length>0&&r.ids.every(id=>records.find(m=>m.id===id).color.includes('蓝'))},
  {id:'moon',text:'有哪些与月亮有关的矿物神话？',check:r=>r.ids.length>0&&r.ids.every(id=>records.find(m=>m.id===id).themes.includes('moon'))},
  {id:'comparison-missing',text:'帮我比较海蓝宝和蓝色托帕石',check:r=>r.ids.includes('brazilian_aquamarine')&&!r.ids.includes('imperial_topaz')&&r.text.includes('没有单独的蓝色托帕石')},
  {id:'missing',text:'彩虹宇宙矿',expected:[]},
  {id:'image-mock',text:'这是什么矿物？',image:true,check:r=>r.imagePending&&r.ids.length===0},
]
const results=[]
for(const item of cases){
  const start=performance.now()
  const reply=await mockReply({...item,records})
  const pass=item.check?item.check(reply):JSON.stringify(reply.ids)===JSON.stringify(item.expected)
  results.push({case:item.id,pass,latencyMs:Number((performance.now()-start).toFixed(3)),recordIds:reply.ids,model:null,tokens:null,modelCost:null,...(!pass?{badcase:{prompt:item.text,reply}}:{})})
}
const report={suite:'MineralGo local Mock regression',provider:'mock',modelEvaluationPerformed:false,paidRequests:0,results,unmeasured:['mineral knowledge accuracy','real image recognition accuracy','model instruction following','model tool selection','model argument accuracy','real task completion','hallucination rate','model latency','token usage','task cost']}
if(process.argv[2]) fs.writeFileSync(process.argv[2],JSON.stringify(report,null,2))
console.log(JSON.stringify(report,null,2))
if(results.some(r=>!r.pass))process.exitCode=1
