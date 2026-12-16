import {agentErrorExperience} from '../agent/errorExperience.js'
import {useEffect,useRef,useState} from 'react'
import {useAuth} from '../hooks/useAuth.jsx'
import {supabase,publicApi} from '../lib/supabase.js'
import {useDialog} from '../hooks/useDialog.js'
import {cleanReport,redact} from '../diagnostics/schema.mjs'
import {reasonText,diagnosticSummary} from '../diagnostics/evidence.mjs'
import {createSupportClient,runDiagnostics} from '../diagnostics/client.mjs'
const names={network:['网络连接','Network'],backend:['服务连接','Backend'],auth:['登录验证','Sign-in'],model:['模型设置与入口','Model setup'],api:['模型接口证据','Model API evidence'],quota:['免费调用次数','Free allowance'],response:['上次请求处理','Last request'],retrieval:['图鉴读取','Catalog access'],tools:['上次工具执行','Last tool execution'],localTools:['本地只读自检','Local self-check'],feedback:['反馈接收','Feedback reception']}
export const supportClient=createSupportClient({endpoint:publicApi.url+'/functions/v1/migo-support',publishableKey:publicApi.publishableKey,getSession:()=>supabase.auth.getSession(),enabled:import.meta.env.VITE_MIGO_SUPPORT_ENABLED==='true'})
export function diagnosticAction(action,last){window.dispatchEvent(new CustomEvent('migo:diagnostics',{detail:{action,last:last?cleanReport(last):undefined}}))}
export function rememberDiagnostic(last){window.dispatchEvent(new CustomEvent('migo:diagnostic-state',{detail:cleanReport(last)}))}
function exportReport(report,note){
 const blob=new Blob([JSON.stringify({...cleanReport(report),supplement:redact(note)},null,2)],{type:'application/json'}),url=URL.createObjectURL(blob),a=document.createElement('a')
 a.href=url;a.download='MineralGo-diagnostic-'+(report.traceId||'local')+'.json';a.click();setTimeout(()=>URL.revokeObjectURL(url),1000)
}
export default function DiagnosticCenter({records,language}){
 const {user}=useAuth(),en=language==='en',say=(a,b)=>en?b:a
 const [open,setOpen]=useState(false),[report,setReport]=useState(()=>cleanReport({traceId:crypto.randomUUID()})),[note,setNote]=useState(''),[message,setMessage]=useState(''),[checking,setChecking]=useState(false),[sending,setSending]=useState(false),[receipt,setReceipt]=useState(null),[availability,setAvailability]=useState('checking'),[failed,setFailed]=useState(false)
 const last=useRef(cleanReport({traceId:crypto.randomUUID()})),generation=useRef(0),submission=useRef(null),sendLock=useRef(false),close=()=>setOpen(false),dialog=useDialog(open,close)
 useEffect(()=>{generation.current++;last.current=cleanReport({traceId:crypto.randomUUID()});setOpen(false);setNote('');setMessage('');setChecking(false);setSending(false);setReceipt(null);setFailed(false);submission.current=null;sendLock.current=false},[user?.id])
 useEffect(()=>{
  const state=e=>{last.current=cleanReport(e.detail)}
  const action=e=>{
   const next=cleanReport(e.detail.last||last.current),same=submission.current?.body?.report?.traceId===next.traceId
   if(!same){submission.current=null;setNote('');setReceipt(null);setFailed(false)}
   setReport(next);setOpen(true);setMessage('')
   if(e.detail.action==='export'){exportReport(next,'');return}
   detect(next);checkAvailability()
  }
  window.addEventListener('migo:diagnostics',action);window.addEventListener('migo:diagnostic-state',state)
  return()=>{window.removeEventListener('migo:diagnostics',action);window.removeEventListener('migo:diagnostic-state',state)}
 },[records,user?.id])
 async function checkAvailability(){
  const turn=generation.current;setAvailability('checking')
  try{const state=await supportClient.status(user?.id||null);if(turn===generation.current)setAvailability(state.ready&&state.enabled?'ready':state.ready?'paused':'unavailable')}
  catch(e){if(turn===generation.current)setAvailability(e.message==='AUTH_REQUIRED'?'sign_in':'unavailable')}
 }
 async function detect(value=report){
  const turn=generation.current;setChecking(true)
  const session=await supportClient.sessionState()
  const result=await runDiagnostics({records,last:value,online:navigator.onLine,session,health:()=>supportClient.health(publicApi.url+'/functions/v1/migo-agent/health'),diagnose:supportClient.enabled?()=>supportClient.diagnose({requestId:value.requestId}):null,feedbackStatus:()=>supportClient.status(user?.id||null)})
  if(turn!==generation.current)return;setReport(result);last.current=result;setChecking(false)
 }
 async function submit(){
  if(sendLock.current||receipt||availability!=='ready')return
  if(!submission.current)submission.current={id:crypto.randomUUID(),body:{report:cleanReport(report),note:redact(note),confirmed:true},owner:user?.id||null}
  const turn=generation.current,attempt=submission.current
  sendLock.current=true;setSending(true);setMessage('');setFailed(false)
  try{const ack=await supportClient.submit({...attempt.body,id:attempt.id,identity:attempt.owner});if(turn===generation.current){setReceipt(ack);setMessage(say('收到啦，问题报告已经保存。我会把这份线索留给管理员查看。','Got it — your report is saved for the administrator to review.'))}}
  catch{if(turn===generation.current){setFailed(true);setMessage(say('这次还没确认送达。点重试会发送同一份报告，不会重复新增；也可以先导出保存。','Delivery is unconfirmed. Retry sends the same report without adding duplicates, or export a copy.'))}}
  finally{if(turn===generation.current){sendLock.current=false;setSending(false)}}
 }
 if(!open)return null
 const preview=submission.current?.body||{report,note:redact(note)}
 return <div className="diagnostic-backdrop" onClick={close}><section ref={dialog} className="diagnostic-panel" role="dialog" aria-modal="true" aria-label={say('石小广 · 一起解决问题','Migo · Let’s sort this out')} onClick={e=>e.stopPropagation()}>
 <header><h2>{say('石小广 · 帮忙看看','Migo · Let’s take a look')}</h2><button onClick={close} aria-label={say('关闭诊断','Close diagnostics')}>×</button></header>
 <div className="diagnostic-body">
 <p>{['NONE','BACKEND_UNAVAILABLE','HEALTH_UNAVAILABLE'].includes(report.errorCode)?diagnosticSummary(report,en):agentErrorExperience(report.errorCode,en).text}</p>
 {checking&&<p role="status" className="diagnostic-note">{say('正在顺着线索检查，不会调用模型或消耗 AI 次数…','Checking the clues — no model calls or AI allowance used…')}</p>}
 <p className="diagnostic-note">{say('仅发送脱敏状态、错误类型和版本，不包含聊天原文或照片。点击发送即表示同意提交这份报告。','Only redacted status, error type and version are sent — no chat text or photos. Clicking Send confirms your consent.')}</p>
 {!receipt&&<>
 <details><summary>{say('补充一句（可选）','Add a note (optional)')}</summary><label>{say('请勿填写密码、密钥或私人信息','Do not enter credentials or private information')}<textarea aria-label={say('补充说明','Optional note')} disabled={!!submission.current||sending} maxLength={3000} value={note} onChange={e=>setNote(e.target.value)}/></label></details>
 {availability!=='ready'&&<p role="status">{availability==='checking'?say('正在确认反馈能否接收…','Checking feedback reception…'):availability==='sign_in'?say('先登录就能发送反馈；现在也可以导出报告保存。','Sign in to send feedback; you can export a report meanwhile.'):availability==='paused'?say('反馈接收暂时关闭，已有报告会保留。可以先导出这份报告。','Feedback reception is paused; existing reports are retained. You can export this report.'):say('反馈服务现在还没连通，可以重试连接或先导出保存。','Feedback is not connected right now. Recheck the connection or export a copy.')}</p>}
 <div className="diagnostic-actions"><button type="button" onClick={submit} disabled={availability!=='ready'||sending}>{sending?say('正在发送…','Sending…'):failed?say('重试提交反馈','Retry feedback'):say('发送脱敏反馈','Send redacted feedback')}</button>{availability!=='ready'&&<button type="button" onClick={checkAvailability}>{say('重试连接','Recheck connection')}</button>}<button type="button" onClick={close}>{say('返回地图','Back to map')}</button></div>
 </>}
 {(message||receipt||failed)&&<p role="status" className="feedback-receipt">{receipt?say('收到啦，问题报告已经保存。我会把这份线索留给管理员查看。','Got it — your report is saved for the administrator to review.'):say('这次还没确认送达。点重试会发送同一份报告，不会重复新增；也可以先导出保存。','Delivery is unconfirmed. Retry sends the same report without adding duplicates, or export a copy.')}{receipt&&<span data-feedback-receipt={receipt.id}> {say('编号','Reference')}: {receipt.id.slice(0,8)}</span>}</p>}
 <details><summary>{say('展开详细诊断报告','Detailed diagnostic report')}</summary>
 <button type="button" onClick={()=>detect()} disabled={checking}>{say('检测问题','Run diagnostics')}</button>
 <ul>{report.checks.map(c=><li key={c.name}><strong>{names[c.name]?.[en?1:0]||c.name}：{({pass:en?'Verified':'已核实',fail:en?'Issue found':'发现问题',unknown:en?'Not verified':'未能确认',blocked:en?'Paused':'暂不可用'})[c.status]}</strong><p>{reasonText(c.reason,en)}</p><small>{c.source} · {c.checkedAt||'—'}</small></li>)}</ul>
 <p>{say('以下是实际准备提交的脱敏内容。检查通过不代表上次任务已完成；未确认费用保持未知。','Below is the redacted payload prepared for submission. A passed check does not prove task completion; unconfirmed costs stay unknown.')}</p>
 <pre>{JSON.stringify({...cleanReport(preview.report),supplement:redact(preview.note)},null,2)}</pre>
 <div className="diagnostic-actions"><button type="button" onClick={()=>exportReport(preview.report,preview.note)}>{say('导出诊断报告','Export diagnostic report')}</button></div>
 </details>
 </div></section></div>
}
