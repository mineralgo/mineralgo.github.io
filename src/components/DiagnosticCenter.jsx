import {agentErrorExperience} from '../agent/errorExperience.js'
import {useEffect,useRef,useState} from 'react'
import {useAuth} from '../hooks/useAuth.jsx'
import {supabase,publicApi} from '../lib/supabase.js'
import {useDialog} from '../hooks/useDialog.js'
import {cleanReport,redact,PRODUCT_VERSION} from '../diagnostics/schema.mjs'
import {createSupportClient,runDiagnostics} from '../diagnostics/client.mjs'
const names={network:['浏览器联网提示','Browser network hint'],backend:['后端服务','Backend'],model:['模型通路（不调用模型）','Model path (no inference)'],quota:['调用额度','Allowance'],retrieval:['本地图鉴检索自检','Local retrieval self-check'],tools:['只读工具自检','Read-only tool self-check']}
export const supportClient=createSupportClient({endpoint:publicApi.url+'/functions/v1/migo-support',publishableKey:publicApi.publishableKey,getSession:()=>supabase.auth.getSession(),enabled:import.meta.env.VITE_MIGO_SUPPORT_ENABLED==='true'})
export function diagnosticAction(action,last){window.dispatchEvent(new CustomEvent('migo:diagnostics',{detail:{action,last:last?cleanReport(last):undefined}}))}
export function rememberDiagnostic(last){window.dispatchEvent(new CustomEvent('migo:diagnostic-state',{detail:cleanReport(last)}))}
function exportReport(report,note){
 const blob=new Blob([JSON.stringify({...cleanReport(report),supplement:redact(note)},null,2)],{type:'application/json'}),url=URL.createObjectURL(blob),a=document.createElement('a')
 a.href=url;a.download='MineralGo-diagnostic-'+(report.traceId||'local')+'.json';a.click();setTimeout(()=>URL.revokeObjectURL(url),1000)
}
export default function DiagnosticCenter({records,language}){
 const {user}=useAuth(),en=language==='en',say=(a,b)=>en?b:a
 const [open,setOpen]=useState(false),[report,setReport]=useState(()=>cleanReport({traceId:crypto.randomUUID()})),[note,setNote]=useState(''),[confirmed,setConfirmed]=useState(false),[message,setMessage]=useState(''),[busy,setBusy]=useState(false)
 const last=useRef(cleanReport({traceId:crypto.randomUUID()})),generation=useRef(0),submission=useRef(null),close=()=>setOpen(false),dialog=useDialog(open,close)
 useEffect(()=>{generation.current++;last.current=cleanReport({traceId:crypto.randomUUID()});setOpen(false);setNote('');setConfirmed(false);setMessage('');setBusy(false);submission.current=null},[user?.id])
 useEffect(()=>{
  const state=e=>{last.current=cleanReport(e.detail)}
  const action=e=>{const next=cleanReport(e.detail.last||last.current);setReport(next);setOpen(true);setMessage('');setConfirmed(false);if(e.detail.action==='detect')detect(next);if(e.detail.action==='export')exportReport(next,'')}
  window.addEventListener('migo:diagnostics',action);window.addEventListener('migo:diagnostic-state',state)
  return()=>{window.removeEventListener('migo:diagnostics',action);window.removeEventListener('migo:diagnostic-state',state)}
 },[records,user?.id])
 async function detect(value=report){
  const turn=++generation.current;setBusy(true);setMessage('')
  const result=await runDiagnostics({records,last:value,online:navigator.onLine,health:()=>supportClient.health(publicApi.url+'/functions/v1/migo-agent/health')})
  if(turn!==generation.current)return;setReport(result);last.current=result;setBusy(false)
 }
 async function submit(){
  if(!confirmed)return
  const turn=++generation.current,body={report:cleanReport(report),note:redact(note),confirmed:true},fingerprint=JSON.stringify(body)
  if(submission.current?.fingerprint!==fingerprint)submission.current={fingerprint,id:crypto.randomUUID()}
  setBusy(true);setMessage('')
  try{await supportClient.submit({...body,id:submission.current.id,identity:user?.id||null});if(turn===generation.current){setMessage(say('反馈已提交。','Feedback submitted.'));setConfirmed(false)}}
  catch(e){if(turn===generation.current)setMessage(e.message==='SUPPORT_NOT_CONFIGURED'?say('反馈服务尚未启用，请先导出报告保存。','Feedback is not enabled. Export the report instead.'):e.message==='AUTH_REQUIRED'?say('请先登录；仍可本地检测和导出。','Sign in to submit; checks and export remain available.'):/SUPPORT_DISABLED/.test(e.message)?say('反馈采集尚未开放，可导出保存。','Feedback collection is disabled. You can export instead.'):say('提交未确认成功，可稍后重试；不会自动重复提交。','Submission was not confirmed. Retry manually later.'))}
  finally{if(turn===generation.current)setBusy(false)}
 }
 if(!open)return null
 return <div className="diagnostic-backdrop" onClick={close}><section ref={dialog} className="diagnostic-panel" role="dialog" aria-modal="true" aria-label={say('石小广 · 一起解决问题','Migo · Let’s sort this out')} onClick={e=>e.stopPropagation()}>
 <header><h2>{say('石小广 · 一起解决问题','Migo · Let’s sort this out')}</h2><button onClick={close} aria-label={say('关闭诊断','Close diagnostics')}>×</button></header>
 <div className="diagnostic-body"><p>{report.errorCode==='NONE'?say('我会帮你检查连接和图鉴。这些检查不需要调用模型。','I can check the connection and catalog without calling a model.'):agentErrorExperience(report.errorCode,en).text}</p><p className="diagnostic-note">{say('不调用大模型。未验证的项目保持“未知”；本地自检不等于上次任务已完成。','No model calls. Unverified checks stay unknown; self-checks do not prove task completion.')}</p>
 <button onClick={()=>detect()} disabled={busy}>{say('检测问题','Run diagnostics')}</button>
 <details><summary>{say('查看检测细节','Check details')}</summary><ul>{report.checks.map(c=><li key={c.name}>{names[c.name][en?1:0]}：{({pass:en?'Passed':'通过',fail:en?'Failed':'失败',unknown:en?'Unknown':'未知',blocked:en?'Blocked':'已阻止'})[c.status]}</li>)}</ul></details>
 <details><summary>{say('展开详细诊断报告','Detailed diagnostic report')}</summary><pre>{JSON.stringify(cleanReport(report),null,2)}</pre></details>
 {!supportClient.enabled&&<p role="status">{say('在线反馈暂未开放；你仍可预览并导出报告保存，未确认提交就不会上传。','Online feedback is not enabled. You can preview and export the report; nothing is submitted without confirmation.')}</p>}
 <label>{say('补充说明（可选，请勿填写密码、密钥或私人信息）','Optional note — do not enter credentials or personal information')}<textarea maxLength={3000} value={note} onChange={e=>{setNote(e.target.value);setConfirmed(false)}}/></label>
 <details><summary>{say('预览脱敏后的补充说明','Preview redacted note')}</summary><p className="diagnostic-note-preview">{redact(note)||'—'}</p></details>
 <p className="diagnostic-note">{say('默认不上传聊天原文、搜索原文或原始图片。将提交上方报告和脱敏后的补充说明；服务端追踪保留期方案为90天，尚待上线审批。','No chat/search text or original images are uploaded by default. Only this report and your redacted note are submitted. Proposed retention: 90 days, pending approval.')}</p>
 <label><input type="checkbox" checked={confirmed} onChange={e=>setConfirmed(e.target.checked)}/>{say('我已预览并同意提交以上脱敏内容','I reviewed and agree to submit the redacted report')}</label>
 <div className="diagnostic-actions"><button onClick={submit} disabled={!confirmed||busy}>{say('确认提交反馈','Confirm feedback submission')}</button><button onClick={()=>exportReport(report,note)}>{say('导出诊断报告','Export diagnostic report')}</button></div>
 {message&&<p role="status">{message}</p>}</div></section></div>
}
