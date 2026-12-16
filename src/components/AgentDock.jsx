import {createRouteRecorder} from '../agent/routingDiagnostics.js'
import {agentErrorExperience} from '../agent/errorExperience.js'
import {classifyIntent} from '../agent/intent.js'
import {taskState,FAILURE_REASONS} from '../agent/taskState.js'
import {constrainResultIds,resolveQueryFilters} from '../agent/catalog.js'
import {diagnosticAction,rememberDiagnostic} from './DiagnosticCenter.jsx'
import {cleanReport} from '../diagnostics/schema.mjs'
import {track,tracker,analyticsEnabled} from '../analytics/runtime.js'
import {safeError} from '../analytics/schema.js'
import { useEffect, useRef, useState } from 'react'
import { AGENT_CONFIG } from '../agent/mock.js'
import { createAgentProvider } from '../agent/provider.js'
import { createRemoteProvider, agentErrorText } from '../agent/remote.js'
import { supabase, publicApi } from '../lib/supabase.js'
import { executeTool } from '../agent/tools.js'
import { validateImage } from '../agent/images.js'
import { localizeMineral } from '../lib/i18n.js'

function alignInlineError(root){const log=root?.querySelector('.agent-messages'),error=log?.querySelector('.agent-error-inline');if(log&&error)log.scrollTop+=error.getBoundingClientRect().top-log.getBoundingClientRect().top}

const routeRecorder=createRouteRecorder({enabled:import.meta.env.DEV})
if(import.meta.env.DEV&&typeof window!=='undefined')window.__MIGO_ROUTING__={read:routeRecorder.read,clear:routeRecorder.clear}
const mockProvider = createAgentProvider({onRouteDecision:routeRecorder.record})
const remoteProvider = createAgentProvider({mode:'remote',onRouteDecision:routeRecorder.record,remote:createRemoteProvider({endpoint:`${publicApi.url}/functions/v1/migo-agent`,publishableKey:publicApi.publishableKey,getSession:()=>supabase.auth.getSession()})})

export default function AgentDock({ language, records, toolContext, open, onOpenChange, remoteEnabled=false }) {
  const provider=import.meta.env.VITE_MIGO_MODE==='remote'&&remoteEnabled?remoteProvider:mockProvider
  const en = language === 'en'
  const say = (zh,english) => en ? english : zh
  const [text,setText] = useState('')
  const [image,setImage] = useState(null)
  const [preview,setPreview] = useState(null)
  const [messages,setMessages] = useState([])
  const [status,setStatus] = useState('idle')
  const [error,setError] = useState('')
  const [canRetry,setCanRetry]=useState(false),form=useRef(null)
  const [lastDiagnostic,setLastDiagnostic]=useState(()=>cleanReport({traceId:crypto.randomUUID()}))
  const [expanded,setExpanded]=useState(false),dock=useRef(null),feedbackLocks=useRef(new Set())
  const [busy,setBusy] = useState(false)
  const [writeBusy,setWriteBusy] = useState(false)
  const fileInput = useRef(null), log = useRef(null), memory = useRef({}), lock = useRef(false)
  const alive = useRef(true)
  const requestAbort = useRef(null), generation=useRef(0), activeUser=useRef(null)
  const writeLock=useRef(false)
  activeUser.current=toolContext.user?.id||null
  useEffect(() => { alive.current=true; return () => {alive.current=false;generation.current++;requestAbort.current?.abort()} },[])
  useEffect(() => { if (!image) {setPreview(null);return} const url=URL.createObjectURL(image);setPreview(url);return()=>URL.revokeObjectURL(url) },[image])
  useEffect(() => {const frame=requestAnimationFrame(()=>{if(error)alignInlineError(dock.current);else log.current?.scrollTo({top:log.current.scrollHeight,behavior:'smooth'})});return()=>cancelAnimationFrame(frame)},[messages,busy,error,open])
  useEffect(() => { generation.current++;requestAbort.current?.abort();routeRecorder.clear();remoteProvider.clear?.();setMessages([]);memory.current={};setImage(null);setError('');setBusy(false);lock.current=false;writeLock.current=false;setWriteBusy(false);setStatus('idle') },[toolContext.user?.id])

  useEffect(()=>{
    const vv=window.visualViewport,node=dock.current
    if(!vv||!node)return
    const update=()=>{node.style.setProperty('--agent-vh',vv.height/100+'px');node.style.setProperty('--agent-keyboard-offset',Math.max(0,window.innerHeight-vv.height-vv.offsetTop)+'px');requestAnimationFrame(()=>alignInlineError(node))}
    update();vv.addEventListener('resize',update);vv.addEventListener('scroll',update)
    return()=>{vv.removeEventListener('resize',update);vv.removeEventListener('scroll',update)}
  },[])
  async function observedTool(call,context,consent=null,interactionId=null){
    const turn=generation.current,user=activeUser.current
    try{const result=await executeTool(call,context,consent);if(interactionId&&turn===generation.current&&user===activeUser.current)track('agent_tool',{interaction_id:interactionId,tool:call.name,ok:result?.ok!==false});return result}
    catch(error){if(interactionId&&turn===generation.current&&user===activeUser.current)track('agent_tool',{interaction_id:interactionId,tool:call.name,ok:false});throw error}
  }
  async function upload(event) {
    setCanRetry(false)
    const file=event.target.files?.[0];event.target.value=''
    if (!file) return
    const current=generation.current,user=activeUser.current
    try {await validateImage(file);if(current!==generation.current||user!==activeUser.current)return;setImage(file);setError('');onOpenChange(true)} catch(e){if(current!==generation.current||user!==activeUser.current)return;setError(e.message);setStatus('failure');onOpenChange(true)}
  }
  async function send(event) {
    event.preventDefault()
    if (lock.current || (!text.trim()&&!image)) return
    lock.current=true;setBusy(true);setError('');setCanRetry(false);setStatus('searching');onOpenChange(true)
    const prompt=text.trim(), photo=image, hasImage=!!image, turn=++generation.current, userId=activeUser.current
    const abort=new AbortController();requestAbort.current=abort
    setText('');setImage(null)
    const start=performance.now(),interactionId=globalThis.crypto?.randomUUID?.()
    let resultRoute=provider.mode==='mock'?'mock':'remote',remoteRequestId
    track('agent_submit',{interaction_id:interactionId,has_image:hasImage})
    try {
      let reply=await provider.reply({text:prompt,image:photo,records,previous:memory.current,english:en,history:messages,signal:abort.signal})
      if (!alive.current||turn!==generation.current||userId!==activeUser.current) return
      if(!hasImage){
        const checked=constrainResultIds(records,prompt,reply.ids,memory.current)
        if(checked.rejectedIds.length)reply={...reply,ids:checked.ids,actions:[],pendingFavorite:null,constraintMismatch:true,text:say('返回记录未同时满足矿物与地区条件，已隐藏不匹配结果。请重试或提交未完成原因。','The result did not satisfy the mineral and region constraints. Mismatched records were hidden; retry or report the issue.')}
      }
      resultRoute=reply.cacheHit?'cache':reply.provider==='local'?'local':reply.provider==='openrouter'?'remote':'mock'
      remoteRequestId=reply.requestId
      if (reply.ids.length&&!(reply.provider==='local'&&reply.suppressMap)) await observedTool({name:'show_on_map',args:{ids:reply.ids}},toolContext,null,interactionId)
      for(const action of reply.actions||[])await observedTool(action,toolContext,null,interactionId)
      track('agent_result',{interaction_id:interactionId,...(remoteRequestId?{request_id:remoteRequestId}:{}),route:resultRoute,ok:!reply.requiresModel,duration_ms:Math.min(120000,Math.round(performance.now()-start)),error_code:reply.requiresModel?safeError(import.meta.env.VITE_MIGO_MODE==='remote'&&!remoteEnabled?'NOT_ALLOWED':'MODEL_NOT_CONFIGURED'):'NONE'})
      if(reply.diagnostic)rememberDiagnostic(reply.diagnostic)
      memory.current={ids:reply.ids,intent:reply.answerIntent||classifyIntent(prompt,{image:hasImage,history:messages}).kind,filters:reply.routeDecision?.filters||(!classifyIntent(prompt,{image:hasImage}).allowCatalogTools?undefined:reply.provider==='local'&&reply.reference?memory.current.filters:undefined)}
      setMessages(old=>[...old,{prompt,image:hasImage,...reply,analyticsInteractionId:interactionId,language,latencyMs:Math.round(performance.now()-start)}].slice(-AGENT_CONFIG.maxTurns))
      setStatus(taskState(reply))
    } catch(error) {if(alive.current&&turn===generation.current){const report=cleanReport({...error.diagnostic,traceId:error.diagnostic?.traceId||crypto.randomUUID(),errorCode:error.code||'BACKEND_UNAVAILABLE',durationMs:Math.round(performance.now()-start)});setLastDiagnostic(report);rememberDiagnostic(report);setCanRetry(agentErrorExperience(error,en).canRetry);track('agent_result',{interaction_id:interactionId,...(remoteRequestId?{request_id:remoteRequestId}:{}),route:resultRoute,ok:false,duration_ms:Math.min(120000,Math.round(performance.now()-start)),error_code:safeError(error.code)});setStatus('failure');setError(provider.mode==='remote'?agentErrorText(error,en):say('操作失败，请重试。','The operation failed. Please retry.'));setText(prompt);setImage(photo)}}
    finally {if(turn===generation.current){lock.current=false;setBusy(false)}}
  }
  async function favorite(message,index) {
    if (writeLock.current) return
    const current=generation.current,user=activeUser.current
    writeLock.current=true;setWriteBusy(true);setError('');setCanRetry(false)
    const choice=message.pendingFavorite
    try {
      const result=await observedTool({name:'set_favorite',args:choice},toolContext,{...choice,source:'confirmation-button'},message.analyticsInteractionId)
      if(!alive.current||current!==generation.current||user!==activeUser.current)return
      if (!result?.ok) {setError(result?.reason==='auth'?say('请先登录，再确认收藏操作。','Sign in before confirming a favorite change.'):say('收藏未保存，请重试。','Favorite was not saved. Please retry.'));return}
      setMessages(old=>old.map((m,i)=>i===index?{...m,pendingFavorite:null,saved:true}:m));setStatus('complete')
    } catch {if(alive.current&&current===generation.current)setError(say('收藏未保存，请重试。','Favorite was not saved. Please retry.'))}
    finally {if(current===generation.current){writeLock.current=false;setWriteBusy(false)}}
  }
  async function taskFeedback(message,index,value,reason=null,retry=false){
    const key=message.analyticsInteractionId;if(!key||feedbackLocks.current.has(key))return
    feedbackLocks.current.add(key)
    const turn=generation.current,owner=activeUser.current
    const eventId=retry&&message.feedbackEventId?message.feedbackEventId:crypto.randomUUID()
    if(messages.at(-1)?.analyticsInteractionId===key)setStatus(value?'complete':'needs_review')
    setMessages(old=>old.map(m=>m.analyticsInteractionId===key?{...m,taskFeedback:value,feedbackReason:reason||m.feedbackReason||'',feedbackEventId:eventId,feedbackDelivery:'sending'}:m))
    const props={interaction_id:key,completed:value,...(reason?{reason}:{})}
    const result=await tracker.submit('agent_task_feedback',props,eventId)
    feedbackLocks.current.delete(key)
    if(!alive.current||owner!==activeUser.current)return
    setMessages(old=>old.map(m=>m.analyticsInteractionId===key?{...m,feedbackDelivery:result.status}:m))
  }
  const feedbackLabel=message=>message.feedbackDelivery==='sending'?say('正在提交反馈…','Sending feedback…'):message.feedbackDelivery==='sent'?say(message.taskFeedback?'已提交：任务完成。':'已提交：任务未完成。可补充原因。',message.taskFeedback?'Submitted: task completed.':'Submitted: task not completed. You may add a reason.'):message.feedbackDelivery==='local_only'?say('已在本页标记；未开启统计或受隐私设置限制，尚未上传。','Marked on this page; analytics is unavailable or restricted, so it has not been uploaded.'):message.feedbackDelivery==='identity_changed'?say('账户已变化，未确认本次提交状态。','The account changed; submission status is unconfirmed.'):say('已在本页标记，但提交失败。请重试。','Marked on this page, but submission failed. Please retry.')
  const states={needs_model:say('需要 AI 解答','AI reasoning needed'),results:say('已展示结果','Results ready'),responded:say('已回复，待评价','Answer ready'),no_match:say('未找到匹配','No match'),awaiting_confirmation:say('等待确认','Awaiting confirmation'),needs_review:say('需要核对','Needs review'),idle:say('待机','Ready'),thinking:say('思考','Thinking'),searching:say('检索','Searching'),discovering:say('发现矿物','Discovery'),explaining:say('科普讲解','Explaining'),complete:say('任务完成','Complete'),failure:say('任务失败','Failed')}
  return <section ref={dock} data-panel-expanded={expanded} className="agent-dock" aria-label={say('石小广探索助手','Migo exploration assistant')}>
    {open && <div id="agent-panel" className="agent-panel">
      <div className="agent-heading"><div><strong>{say('石小广','Migo')}</strong><span role="status" data-agent-state={status}>{(status==='failure'?say('稍作休息','Taking a pause'):states[status])}</span></div><div><button className="agent-expand" type="button" aria-expanded={expanded} aria-label={say(expanded?'收起对话内容':'展开对话内容',expanded?'Compact conversation':'Expand conversation')} onClick={()=>setExpanded(v=>!v)}>{expanded?'−':'↗'}</button><button type="button" onClick={()=>onOpenChange(false)} aria-label={say('收起对话','Collapse conversation')}>⌄</button></div></div>
      <p className="agent-note">{provider.mode==='mock'?say('图鉴助手 · 本地检索，不调用模型','Catalog assistant · Local search, no model calls'):say('免费模型试用 · 已登录用户每人每天最多 10 次 · 全站每天最多 20 次 · 照片发送至模型分析','Free model trial · Up to 10 requests per signed-in user and 20 site-wide per day · Photos sent for model analysis')}</p>
      <div ref={log} className="agent-messages thin-scroll" role="log" aria-live="polite" aria-relevant="additions">
        {!messages.length && <div className="agent-welcome"><p>{say('在地图上找矿物、查故事，或比较已收录的资料。','Find minerals, explore stories or compare catalog records on the map.')}</p><button type="button" onClick={()=>setText(say('帮我找找巴西的紫水晶','Find amethyst in Brazil'))}>{say('试试：巴西的紫水晶','Try: amethyst in Brazil')}</button></div>}
        {messages.map((message,index)=><article className="agent-exchange" key={index}>
          <p className="agent-prompt">{message.prompt}{message.image&&say(' [已附照片]',' [Photo attached]')}</p>
          <p className="agent-reply" lang={message.language}>{message.text}</p>
          {message.knowledgeSource==='model_knowledge'&&<small className="text-stone-400">{message.answerIntent==='time_sensitive'?say('背景知识 · 未查询实时行情或纪录','Background knowledge · No live prices or records checked'):say('通用知识解答 · 未联网核验','General knowledge · Not live verified')}</small>}
          {(message.provider==='local'||message.cacheHit)&&!message.requiresModel&&<small className="text-stone-400">{message.cacheHit?say('本次使用缓存，未调用模型','Cached reply; no model call'):say('本地图鉴查询，未消耗 AI 额度','Local catalog query; no AI allowance used')}</small>}
          {message.ids.length>0 && <div className="agent-cards">{message.ids.slice(0,8).map(id=>{const raw=records.find(m=>m.id===id);if(!raw)return null;const m=localizeMineral(raw);return <div key={id} className="agent-card">
            <button type="button" onClick={async()=>{await observedTool({name:'open_mineral',args:{id}},toolContext,null,message.analyticsInteractionId);onOpenChange(false)}}><strong>{m.name}</strong><span>{m.region}</span></button>
            {message.comparison&&<p>{m.mineral_type} · {m.color}</p>}
            {message.culture&&m.stories?.[0]&&<p>{say('文化叙事 / 传说：','Cultural narrative / legend: ')}{m.stories[0].title} — {m.stories[0].content.slice(0,220)}{m.stories[0].content.length>220?'…':''}</p>}
            <small>{say('来源：矿游图鉴 · 打开查看参考资料','Source: MineralGo catalog · Open for references')}</small>
          </div>})}{message.ids.length>8&&<p>{say(`其余 ${message.ids.length-8} 条已显示在地图上。`,`${message.ids.length-8} more records are shown on the map.`)}</p>}</div>}
          {message.needsFavoriteChoice&&<p>{say('找到多条记录，请打开具体图鉴后选择收藏。','Multiple records found. Open a specific record to favorite it.')}</p>}
          {message.pendingFavorite&&<button className="agent-confirm" type="button" disabled={writeBusy} onClick={()=>favorite(message,index)}>{message.pendingFavorite.value?say('确认添加收藏','Confirm add favorite'):say('确认取消收藏','Confirm remove favorite')}</button>}
          {message.analyticsInteractionId&&<div className="agent-feedback">
            <span>{say('这次任务完成了吗？','Did this complete your task?')}</span>
            {[true,false].map(value=><button type="button" key={String(value)} aria-pressed={message.taskFeedback===value} disabled={message.feedbackDelivery==='sending'||message.taskFeedback===value} onClick={()=>taskFeedback(message,index,value)}>{value?say('完成了','Yes'):say('没完成','No')}</button>)}
            {message.taskFeedback!==undefined&&<><p role="status" className="agent-feedback-status">{feedbackLabel(message)}</p>
             {message.taskFeedback===false&&<label className="agent-feedback-reason">{say('失败原因（可选）','Reason (optional)')}<select aria-label={say('失败原因','Failure reason')} value={message.feedbackReason||''} onChange={e=>{const value=e.target.value;setMessages(old=>old.map((m,i)=>i===index?{...m,feedbackReason:value}:m))}}><option value="">{say('请选择原因','Choose a reason')}</option>{Object.entries(FAILURE_REASONS).map(([code,label])=><option key={code} value={code}>{label[en?1:0]}</option>)}</select><button type="button" disabled={!message.feedbackReason||message.feedbackDelivery==='sending'} onClick={()=>taskFeedback(message,index,false,message.feedbackReason)}>{say('提交原因','Submit reason')}</button></label>}
             {message.feedbackDelivery==='failed'&&<button type="button" onClick={()=>taskFeedback(message,index,message.taskFeedback,message.feedbackReason||null,true)}>{say('重试提交反馈','Retry feedback')}</button>}
            </>}
          </div>}
          {message.saved&&<p role="status">{say('收藏设置已保存。','Favorite setting saved.')}</p>}
        </article>)}
        {error&&<article className="agent-error agent-error-inline" data-migo-state="resting">
          <strong>{say('石小广','Migo')}</strong><p role="alert">{error}</p>
          <div className="diagnostic-actions">
            {canRetry&&<button type="button" disabled={busy||(!text.trim()&&!image)} onClick={()=>form.current?.requestSubmit()}>{say('再试一次','Try again')}</button>}
            <button type="button" onClick={()=>{toolContext.browseCatalog?.();onOpenChange(false)}}>{say('浏览图鉴','Browse catalog')}</button>
            <button type="button" onClick={()=>diagnosticAction('feedback',lastDiagnostic)}>{say('反馈问题','Report issue')}</button>
          </div>
          {canRetry&&<small>{say('仅在你点击时重试，模型请求可能占用一次额度。','Retries only when you click; a model request may use an allowance.')}</small>}
          <details><summary>{say('查看问题详情','See issue details')}</summary><p>{say('以下是脱敏信息；不会上传聊天原文或原始图片。','Redacted details only; no chat text or original photos are uploaded.')}</p><p>{lastDiagnostic.errorCode} · {lastDiagnostic.stage}</p><p>Trace ID: {lastDiagnostic.traceId}</p>
            <div className="diagnostic-actions">{[['detect',say('检测问题','Run diagnostics')],['feedback',say('提交反馈','Submit feedback')],['export',say('导出诊断报告','Export diagnostic report')]].map(([action,label])=><button type="button" key={action} onClick={()=>diagnosticAction(action,lastDiagnostic)}>{label}</button>)}</div>
          </details>
        </article>}
      </div>
      <div className="agent-panel-footer"><button type="button" onClick={()=>{remoteProvider.clear?.();routeRecorder.clear();setMessages([]);memory.current={};setError('');setStatus('idle')}} disabled={busy}>{say('清空对话','Clear conversation')}</button><span>{messages.at(-1)?.feedbackDelivery?(messages.at(-1).feedbackDelivery==='sent'?say('反馈已提交','Feedback submitted'):messages.at(-1).feedbackDelivery==='sending'?say('正在提交反馈…','Sending feedback…'):messages.at(-1).feedbackDelivery==='local_only'?say('仅本页标记，未上传','Marked locally, not uploaded'):say('反馈提交未确认，可重试','Feedback unconfirmed; retry')):say('对话仅保留在本次页面中','Conversation kept only in this page session')}</span></div>
    </div>}
    <form ref={form} className="agent-composer" onSubmit={send}>
      <input ref={fileInput} type="file" accept="image/jpeg,image/png,image/webp" onChange={upload} hidden />
      <button type="button" className="agent-upload" onClick={()=>fileInput.current?.click()} disabled={busy} aria-label={say('上传矿物照片','Upload mineral photo')} title="JPEG / PNG / WebP · 5 MB">＋</button>
      <input aria-label={say('与石小广对话','Talk to Migo')} placeholder={say('今天想挖掘点什么？','What shall we dig up today?')} value={text} onChange={e=>setText(e.target.value)} onFocus={()=>onOpenChange(true)} maxLength={AGENT_CONFIG.maxInputChars} autoComplete="off" enterKeyHint="send" />
      <button type="submit" disabled={busy||(!text.trim()&&!image)} aria-label={say('发送','Send')}>{busy?'…':say('发送','Send')}</button>
      {!open&&messages.length>0&&<button type="button" aria-label={say('展开对话','Expand conversation')} onClick={()=>onOpenChange(true)}>⌃</button>}
    </form>
    {preview&&<div className="agent-image-preview"><img src={preview} alt={say('待发送矿物照片','Mineral photo to send')} /><span>{say('照片仅在本机预览','Local preview only')}</span><button type="button" onClick={()=>setImage(null)} aria-label={say('移除照片','Remove photo')}>×</button></div>}
  </section>
}
