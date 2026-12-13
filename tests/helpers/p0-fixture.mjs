import assert from 'node:assert/strict'
import fs from 'node:fs'
import {createHandler} from '../../supabase/functions/migo-agent/server.mjs'
import {validateInput,validateImageData,validateModel} from '../../supabase/functions/migo-agent/validation.mjs'

const records=JSON.parse(fs.readFileSync(new URL('../../src/data/minerals.json',import.meta.url)))
const uid='11111111-1111-4111-8111-111111111111'
const id='aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa'
const model={id:'fixture/mineral:free',pricing:{prompt:'0',completion:'0'},supported_parameters:['tools','structured_outputs','tool_choice'],architecture:{input_modalities:['text','image']}}
const env={MIGO_ENABLED:'true',OPENROUTER_API_KEY:'fixture-private-router',SUPABASE_URL:'https://fixture.supabase.co',SUPABASE_PUBLISHABLE_KEYS:'{"default":"fixture-public"}',SUPABASE_SECRET_KEYS:'{"default":"fixture-private-database"}',MIGO_TEXT_MODEL:model.id,MIGO_VISION_MODEL:model.id,MIGO_RESEARCH_MODEL:model.id}
const input={requestId:id,text:'巴西紫水晶',language:'zh-CN',kind:'text',history:[],previousIds:[]}
const reply={text:'找到已有图鉴。',recordIds:['brazilian_amethyst'],actions:[],observations:[],candidates:[]}
const usage={prompt_tokens:100,completion_tokens:50,cost:0}
function fixture(options={}){
  const calls=[];let rounds=0
  const fetcher=async(url,init={})=>{
    calls.push({url,init,body:init.body?JSON.parse(init.body):null})
    if(url.endsWith('/auth/v1/user'))return Response.json(options.user||{id:uid,role:'authenticated',is_anonymous:false},{status:options.authStatus||200})
    if(url.endsWith('/models'))return Response.json({data:[options.model||model]})
    if(url.includes('/rest/v1/minerals?'))return Response.json(records)
    if(url.endsWith('/rpc/analytics_agent_span')){if(options.telemetryFail)throw Error('fixture audit outage');return Response.json(true)}
    if(url.endsWith('/rpc/migo_billing_service')){
      const p=JSON.parse(init.body)
      if(options.billingFailure===p.p_action)return Response.json({message:'QUOTA_UNAVAILABLE'},{status:503})
      if(p.p_action==='reserve')return Response.json({duplicate:false})
      if(p.p_action==='start')return Response.json({id:crypto.randomUUID()})
      return Response.json(true)
    }
    if(url.endsWith('/rpc/migo_health_snapshot'))return Response.json({enabled:false,freeOnly:true,dailyBudgetUsd:0,reconciliationRequired:true,siteExhausted:false})
    if(url.endsWith('/rpc/migo_reserve'))return Response.json(options.reserve||{duplicate:false},{status:options.reserveStatus||200})
    if(url.endsWith('/rpc/migo_finish'))return Response.json(options.finish??true)
    if(url.endsWith('/chat/completions')){
      rounds++;if(options.chatResponder)return options.chatResponder(rounds,JSON.parse(init.body))
      if(options.networkFailure===rounds)throw new Error('fixture network failure')
      return Response.json({model:options.responseModel||model.id,usage:options.usage??usage,choices:[{finish_reason:'stop',message:options.messages?.[rounds-1]||{content:JSON.stringify(options.reply||reply)}}]})
    }
    throw new Error('Unexpected endpoint '+url)
  }
  const handler=createHandler({env:{...env,...options.env},fetcher,logger:options.logger||(()=>{})})
  const request=(body=input,extra={})=>handler(new Request('https://fixture.supabase.co/functions/v1/migo-agent',{method:'POST',headers:{origin:'https://mineralgo.github.io',authorization:'Bearer fixture-user-token-long-enough','content-type':'application/json',...extra},body:JSON.stringify(body)}))
  return {calls,request,handler}
}
const modelCalls=f=>f.calls.filter(c=>c.url.endsWith('/chat/completions'))
const finish=f=>f.calls.find(c=>c.url.endsWith('/migo_finish'))?.body


export {fixture,input,reply,model,uid};
