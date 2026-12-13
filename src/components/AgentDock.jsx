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

const mockProvider = createAgentProvider()
const remoteProvider = createAgentProvider({mode:'remote',remote:createRemoteProvider({endpoint:`${publicApi.url}/functions/v1/migo-agent`,publishableKey:publicApi.publishableKey,getSession:()=>supabase.auth.getSession()})})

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
  const [lastDiagnostic,setLastDiagnostic]=useState(()=>cleanReport({traceId:crypto.randomUUID()}))
  const [busy,setBusy] = useState(false)
  const [writeBusy,setWriteBusy] = useState(false)
  const fileInput = useRef(null), log = useRef(null), memory = useRef({}), lock = useRef(false)
  const alive = useRef(true)
  const requestAbort = useRef(null), generation=useRef(0), activeUser=useRef(null)
  const writeLock=useRef(false)
  activeUser.current=toolContext.user?.id||null
  useEffect(() => { alive.current=true; return () => {alive.current=false;generation.current++;requestAbort.current?.abort()} },[])
  useEffect(() => { if (!image) {setPreview(null);return} const url=URL.createObjectURL(image);setPreview(url);return()=>URL.revokeObjectURL(url) },[image])
  useEffect(() => { log.current?.scrollTo({top:log.current.scrollHeight,behavior:'smooth'}) },[messages,busy])
  useEffect(() => { generation.current++;requestAbort.current?.abort();remoteProvider.clear?.();setMessages([]);memory.current={};setImage(null);setError('');setBusy(false);lock.current=false;writeLock.current=false;setWriteBusy(false);setStatus('idle') },[toolContext.user?.id])

  async function observedTool(call,context,consent=null,interactionId=null){
    const turn=generation.current,user=activeUser.current
    try{const result=await executeTool(call,context,consent);if(interactionId&&turn===generation.current&&user===activeUser.current)track('agent_tool',{interaction_id:interactionId,tool:call.name,ok:result?.ok!==false});return result}
    catch(error){if(interactionId&&turn===generation.current&&user===activeUser.current)track('agent_tool',{interaction_id:interactionId,tool:call.name,ok:false});throw error}
  }
  async function upload(event) {
    const file=event.target.files?.[0];event.target.value=''
    if (!file) return
    const current=generation.current,user=activeUser.current
    try {await validateImage(file);if(current!==generation.current||user!==activeUser.current)return;setImage(file);setError('');onOpenChange(true)} catch(e){if(current!==generation.current||user!==activeUser.current)return;setError(e.message);setStatus('failure');onOpenChange(true)}
  }
  async function send(event) {
    event.preventDefault()
    if (lock.current || (!text.trim()&&!image)) return
    lock.current=true;setBusy(true);setError('');setStatus('searching');onOpenChange(true)
    const prompt=text.trim(), photo=image, hasImage=!!image, turn=++generation.current, userId=activeUser.current
    const abort=new AbortController();requestAbort.current=abort
    setText('');setImage(null)
    const start=performance.now(),interactionId=globalThis.crypto?.randomUUID?.()
    let resultRoute=provider.mode==='mock'?'mock':'remote',remoteRequestId
    track('agent_submit',{interaction_id:interactionId,has_image:hasImage})
    try {
      const reply=await provider.reply({text:prompt,image:photo,records,previous:memory.current,english:en,history:messages,signal:abort.signal})
      if (!alive.current||turn!==generation.current||userId!==activeUser.current) return
      resultRoute=reply.cacheHit?'cache':reply.provider==='local'?'local':reply.provider==='openrouter'?'remote':'mock'
      remoteRequestId=reply.requestId
      if (reply.ids.length&&!(reply.provider==='local'&&reply.suppressMap)) await observedTool({name:'show_on_map',args:{ids:reply.ids}},toolContext,null,interactionId)
      for(const action of reply.actions||[])await observedTool(action,toolContext,null,interactionId)
      track('agent_result',{interaction_id:interactionId,...(remoteRequestId?{request_id:remoteRequestId}:{}),route:resultRoute,ok:true,duration_ms:Math.min(120000,Math.round(performance.now()-start)),error_code:'NONE'})
      if(reply.diagnostic)rememberDiagnostic(reply.diagnostic)
      memory.current={ids:reply.ids}
      setMessages(old=>[...old,{prompt,image:hasImage,...reply,analyticsInteractionId:interactionId,language,latencyMs:Math.round(performance.now()-start)}].slice(-AGENT_CONFIG.maxTurns))
      setStatus(reply.imagePending?'idle':reply.ids.length?'complete':'idle')
    } catch(error) {if(alive.current&&turn===generation.current){const report=cleanReport({...error.diagnostic,traceId:error.diagnostic?.traceId||crypto.randomUUID(),errorCode:error.code||'BACKEND_UNAVAILABLE',durationMs:Math.round(performance.now()-start)});setLastDiagnostic(report);rememberDiagnostic(report);track('agent_result',{interaction_id:interactionId,...(remoteRequestId?{request_id:remoteRequestId}:{}),route:resultRoute,ok:false,duration_ms:Math.min(120000,Math.round(performance.now()-start)),error_code:safeError(error.code)});setStatus('failure');setError(provider.mode==='remote'?agentErrorText(error,en):say('操作失败，请重试。','The operation failed. Please retry.'));setText(prompt);setImage(photo)}}
    finally {if(turn===generation.current){lock.current=false;setBusy(false)}}
  }
  async function favorite(message,index) {
    if (writeLock.current) return
    const current=generation.current,user=activeUser.current
    writeLock.current=true;setWriteBusy(true);setError('')
    const choice=message.pendingFavorite
    try {
      const result=await observedTool({name:'set_favorite',args:choice},toolContext,{...choice,source:'confirmation-button'},message.analyticsInteractionId)
      if(!alive.current||current!==generation.current||user!==activeUser.current)return
      if (!result?.ok) {setError(result?.reason==='auth'?say('请先登录，再确认收藏操作。','Sign in before confirming a favorite change.'):say('收藏未保存，请重试。','Favorite was not saved. Please retry.'));return}
      setMessages(old=>old.map((m,i)=>i===index?{...m,pendingFavorite:null,saved:true}:m))
    } catch {if(alive.current&&current===generation.current)setError(say('收藏未保存，请重试。','Favorite was not saved. Please retry.'))}
    finally {if(current===generation.current){writeLock.current=false;setWriteBusy(false)}}
  }
  const states={idle:say('待机','Ready'),thinking:say('思考','Thinking'),searching:say('检索','Searching'),discovering:say('发现矿物','Discovery'),explaining:say('科普讲解','Explaining'),complete:say('任务完成','Complete'),failure:say('任务失败','Failed')}
  return <section className="agent-dock" aria-label={say('石小广探索助手','Migo exploration assistant')}>
    {open && <div id="agent-panel" className="agent-panel">
      <div className="agent-heading"><div><strong>{say('石小广','Migo')}</strong><span role="status" data-agent-state={status}>{states[status]}</span></div><button type="button" onClick={()=>onOpenChange(false)} aria-label={say('收起对话','Collapse conversation')}>⌄</button></div>
      <p className="agent-note">{provider.mode==='mock'?say('图鉴助手 · 本地检索，不调用模型','Catalog assistant · Local search, no model calls'):say('AI 试用 · 仅管理员 · 每天最多 5 次 · 照片发送至模型分析','AI trial · Admin only · Up to 5 requests/day · Photos sent for model analysis')}</p>
      <div ref={log} className="agent-messages thin-scroll" role="log" aria-live="polite" aria-relevant="additions">
        {!messages.length && <div className="agent-welcome"><p>{say('在地图上找矿物、查故事，或比较已收录的资料。','Find minerals, explore stories or compare catalog records on the map.')}</p><button type="button" onClick={()=>setText(say('帮我找找巴西的紫水晶','Find amethyst in Brazil'))}>{say('试试：巴西的紫水晶','Try: amethyst in Brazil')}</button></div>}
        {messages.map((message,index)=><article className="agent-exchange" key={index}>
          <p className="agent-prompt">{message.prompt}{message.image&&say(' [已附照片]',' [Photo attached]')}</p>
          <p className="agent-reply" lang={message.language}>{message.text}</p>
          {(message.provider==='local'||message.cacheHit)&&<small className="text-stone-400">{message.cacheHit?say('本次使用缓存，未调用模型','Cached reply; no model call'):say('本地图鉴查询，未消耗 AI 额度','Local catalog query; no AI allowance used')}</small>}
          {message.ids.length>0 && <div className="agent-cards">{message.ids.slice(0,8).map(id=>{const raw=records.find(m=>m.id===id);if(!raw)return null;const m=localizeMineral(raw);return <div key={id} className="agent-card">
            <button type="button" onClick={async()=>{await observedTool({name:'open_mineral',args:{id}},toolContext,null,message.analyticsInteractionId);onOpenChange(false)}}><strong>{m.name}</strong><span>{m.region}</span></button>
            {message.comparison&&<p>{m.mineral_type} · {m.color}</p>}
            {message.culture&&m.stories?.[0]&&<p>{say('文化叙事 / 传说：','Cultural narrative / legend: ')}{m.stories[0].title} — {m.stories[0].content.slice(0,220)}{m.stories[0].content.length>220?'…':''}</p>}
            <small>{say('来源：矿游图鉴 · 打开查看参考资料','Source: MineralGo catalog · Open for references')}</small>
          </div>})}{message.ids.length>8&&<p>{say(`其余 ${message.ids.length-8} 条已显示在地图上。`,`${message.ids.length-8} more records are shown on the map.`)}</p>}</div>}
          {message.needsFavoriteChoice&&<p>{say('找到多条记录，请打开具体图鉴后选择收藏。','Multiple records found. Open a specific record to favorite it.')}</p>}
          {message.pendingFavorite&&<button className="agent-confirm" type="button" disabled={writeBusy} onClick={()=>favorite(message,index)}>{message.pendingFavorite.value?say('确认添加收藏','Confirm add favorite'):say('确认取消收藏','Confirm remove favorite')}</button>}
          {analyticsEnabled&&tracker.allowed()&&message.analyticsInteractionId&&<div className="agent-feedback"><span>{say('这次任务完成了吗？','Did this complete your task?')}</span>{[true,false].map(value=><button type="button" key={String(value)} disabled={message.taskFeedback!==undefined} onClick={()=>{if(track('agent_task_feedback',{interaction_id:message.analyticsInteractionId,completed:value})){setMessages(old=>old.map((m,i)=>i===index?{...m,taskFeedback:value}:m));tracker.flush()}}}>{value?say('完成了','Yes'):say('没完成','No')}</button>)}</div>}
          {message.saved&&<p role="status">{say('收藏设置已保存。','Favorite setting saved.')}</p>}
        </article>)}
      </div>
      <div className="agent-panel-footer"><button type="button" onClick={()=>{remoteProvider.clear?.();setMessages([]);memory.current={};setError('');setStatus('idle')}} disabled={busy}>{say('清空对话','Clear conversation')}</button><span>{say('对话仅保留在本次页面中','Conversation kept only in this page session')}</span></div>
    </div>}
    {error&&<div className="agent-error"><p role="alert">{error}</p><div className="diagnostic-actions">{[['detect',say('检测问题','Run diagnostics')],['feedback',say('提交反馈','Submit feedback')],['export',say('导出诊断报告','Export diagnostic report')]].map(([action,label])=><button type="button" key={action} onClick={()=>diagnosticAction(action,lastDiagnostic)}>{label}</button>)}</div></div>}
    <form className="agent-composer" onSubmit={send}>
      <input ref={fileInput} type="file" accept="image/jpeg,image/png,image/webp" onChange={upload} hidden />
      <button type="button" className="agent-upload" onClick={()=>fileInput.current?.click()} disabled={busy} aria-label={say('上传矿物照片','Upload mineral photo')} title="JPEG / PNG / WebP · 5 MB">＋</button>
      <input aria-label={say('与石小广对话','Talk to Migo')} placeholder={say('今天想挖掘点什么？','What shall we dig up today?')} value={text} onChange={e=>setText(e.target.value)} onFocus={()=>onOpenChange(true)} maxLength={AGENT_CONFIG.maxInputChars} autoComplete="off" enterKeyHint="send" />
      <button type="submit" disabled={busy||(!text.trim()&&!image)} aria-label={say('发送','Send')}>{busy?'…':say('发送','Send')}</button>
      {!open&&messages.length>0&&<button type="button" aria-label={say('展开对话','Expand conversation')} onClick={()=>onOpenChange(true)}>⌃</button>}
    </form>
    {preview&&<div className="agent-image-preview"><img src={preview} alt={say('待发送矿物照片','Mineral photo to send')} /><span>{say('照片仅在本机预览','Local preview only')}</span><button type="button" onClick={()=>setImage(null)} aria-label={say('移除照片','Remove photo')}>×</button></div>}
  </section>
}
