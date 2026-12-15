import {useEffect,useRef,useState} from 'react'
import {useAuth} from '../hooks/useAuth.jsx'
import {useSiteSettings} from '../hooks/useSiteSettings.js'
import {supabase,publicApi} from '../lib/supabase.js'
const today=()=>new Date().toISOString().slice(0,10)
const amount=v=>v===null||v===undefined?'未知':Number(v).toLocaleString('en-US',{maximumFractionDigits:12})
function Trend({days,field,title}){
 const values=days.map(d=>d[field]),max=Math.max(1,...values.filter(v=>v!==null).map(Number))
 return <section className="analytics-card"><h2>{title}</h2>{!days.length?<p>此范围暂无记录</p>:values.every(v=>v===null)?<p>此范围数值尚未核实，暂无可绘制数据。</p>:<><svg viewBox="0 0 640 140" role="img" aria-label={title} style={{width:'100%',maxHeight:180}}>{days.map((d,i)=>{const w=600/days.length,x=20+i*w,h=values[i]===null?0:100*Number(values[i])/max;return <g key={d.day}><title>{d.day}: {amount(values[i])}；费用未知记录 {d.unknown_cost_rows}</title><rect x={x} y={110-h} width={Math.max(1,w-4)} height={Math.max(1,h)} fill={values[i]===null?'#6b7280':'#ba994b'}/></g>})}</svg><p>UTC：{days[0].day} — {days.at(-1).day}。悬停查看数值；费用图仅展示已核实部分，不代表完整费用。</p></>}</section>
}
export default function BillingDashboard(){
 const {user,loading}=useAuth(),site=useSiteSettings(),generation=useRef(0)
 const [range,setRange]=useState({from:new Date(Date.now()-29*86400000).toISOString().slice(0,10),to:today()}),[data,setData]=useState(null),[error,setError]=useState(''),[busy,setBusy]=useState(false),[policy,setPolicy]=useState(null),[receipts,setReceipts]=useState({})
 useEffect(()=>{generation.current++;setData(null);setPolicy(null);setReceipts({});setError('');setBusy(false)},[user?.id,site.isAdmin])
 async function api(action,body,identity){const {data}=await supabase.auth.getSession();if(!identity||data?.session?.user?.id!==identity)throw Error('AUTH_REQUIRED');const r=await fetch(publicApi.url+'/functions/v1/migo-billing/'+action,{method:'POST',redirect:'error',signal:AbortSignal.timeout(12000),headers:{apikey:publicApi.publishableKey,Authorization:'Bearer '+data.session.access_token,'Content-Type':'application/json'},body:JSON.stringify(body)});const value=await r.json();if(!r.ok)throw Error(value.error||'BILLING_UNAVAILABLE');return value}
 async function load(e){e?.preventDefault();const turn=++generation.current;setBusy(true);setError('');try{const value=await api('list',range,user.id);if(turn===generation.current){setData(value);setPolicy(value.policy)}}catch(e){if(turn===generation.current)setError(e.message)}finally{if(turn===generation.current)setBusy(false)}}
 async function save(e){e.preventDefault();const turn=++generation.current;setBusy(true);setError('');try{await api('policy',{version:policy.version,...Object.fromEntries(['request_cap','user_daily_cap','site_daily_cap'].map(k=>[k,Number(policy[k])]))},user.id);if(turn===generation.current){setBusy(false);await load()}}catch(e){if(turn===generation.current){setError(e.message);setBusy(false)}}}
 async function verifyReceipt(row){
  const turn=++generation.current;setBusy(true);setError('')
  try{const result=await api('receipt',{requestId:row.request_id,round:row.round},user.id);if(turn===generation.current)setReceipts(old=>({...old,[row.id]:result}))}catch(e){if(turn===generation.current)setError(e.message)}finally{if(turn===generation.current)setBusy(false)}
 }
 if(loading)return <p>正在验证账户…</p>
 if(!user||!site.isAdmin)return <main className="analytics-page billing-page"><h1>需要管理员账户</h1><a href="#/">返回地图登录</a></main>
 const stats=data?.stats
 return <main className="analytics-page billing-page"><header><h1>石小广 · 自动账本</h1><nav><a href="#/">返回地图</a> · <a href="#/admin/support">诊断反馈</a> · <a href="#/admin/analytics">运营数据</a></nav></header>
 <p>付费调用保持禁用。修改预算只保存额度，不会启用付费或重开AI。未知费用不计为0。对账只查历史小票，不重发模型问题。</p>
 <form className="analytics-filters" onSubmit={load}><label>开始日期<input type="date" value={range.from} onChange={e=>setRange({...range,from:e.target.value})}/></label><label>结束日期<input type="date" value={range.to} onChange={e=>setRange({...range,to:e.target.value})}/></label><button disabled={busy}>读取真实账本</button></form>
 {error&&<p role="alert">{error==='BILLING_UNAVAILABLE'?'账本服务暂不可用，未展示模拟数据。':error==='POLICY_CONFLICT'?'预算已被更新，请重新读取后再保存。':error}</p>}
 {!data?<p>尚未读取数据</p>:<>
 <section className="analytics-card"><h2>管理员提醒</h2><p>自动对账：{data.policy.reconciliation_enabled?'已启用':'暂停，等待账户解锁与验收'}；付费：关闭。</p>{!data.alerts.length?<p>暂无提醒</p>:data.alerts.map(a=><p key={a.id}>{a.created_at} · {a.kind} · {a.model||'系统'} {a.request_id||''}</p>)}</section>
 <section className="analytics-card"><h2>费用与请求统计</h2><p>历史汇总与新逐轮记录分开统计；旧请求缺少分轮小票，不推测各轮Token或费用。</p><dl>{[['新账本逐轮记录数',stats.providerCalls],['请求数',stats.requests],['历史未决记录',stats.legacyUnresolved],['待核对/异常记录',stats.pending],['已核实费用（USD，部分小计）',stats.actualCostKnown],['费用未知记录',stats.unknownCostRows],['响应报告费用（非对账）',stats.observedCostKnown],['已知输入Token',stats.promptTokensKnown],['已知输出Token',stats.completionTokensKnown],['Token不完整记录',stats.unknownTokenRows],['供应商响应成功率',stats.providerSuccessRate===null?null:(stats.providerSuccessRate*100).toFixed(1)+'%'],['请求成功率',stats.requestSuccessRate===null?null:(stats.requestSuccessRate*100).toFixed(1)+'%'],['任务完成率（尚无标注）',null]].map(([k,v])=><div key={k}><dt>{k}</dt><dd>{typeof v==='string'?v:amount(v)}</dd></div>)}</dl></section>
 <Trend days={data.days} field="calls" title="每日模型调用量"/><Trend days={data.days} field="known_cost" title="每日已核实费用（USD）"/><Trend days={data.days} field="prompt_tokens" title="每日已知输入Token"/>
 <section className="analytics-card"><h2>预算设置（USD）</h2><form onSubmit={save}>{[['request_cap','单次请求上限'],['user_daily_cap','单用户每日上限'],['site_daily_cap','全站每日上限']].map(([k,label])=><label key={k}>{label}<input aria-label={label} type="number" min="0" max={k==='request_cap'?10:k==='user_daily_cap'?100:1000} step="0.00000001" required value={policy[k]} onChange={e=>setPolicy({...policy,[k]:e.target.value})}/></label>)}<button disabled={busy}>保存预算（不启用付费）</button></form><p>当前所有付费请求统一拒绝；未来付费适配器须另行验收并启用。日限额采用UTC，免费调用仍受原次数限制。</p></section>
 <section className="analytics-card"><h2>逐轮记录</h2><p>最多显示最近{data.displayLimit}条，统计覆盖所选完整范围；历史没有generation ID的记录不会伪造小票。</p>{!data.calls.length?<p>此范围暂无调用</p>:data.calls.map(r=><details key={r.id} data-billing-request={r.request_id} data-billing-round={r.round}><summary>{r.created_at} · {r.model} · {r.status} / {r.billing_status}</summary><dl>{[['请求ID',r.request_id],['Trace',r.trace_id],['轮次',r.round===0?'历史汇总（不是一次模型轮次）':r.round],['Generation',r.generation_id],['阶段',r.stage],['上游错误码',r.error_code],['请求错误码',r.request_error],['失败阶段',r.failure_stage],['耗时ms',r.duration_ms],['输入Token',r.prompt_tokens],['输出Token',r.completion_tokens],['响应费用USD',r.observed_cost],['对账费用USD',r.actual_cost],['重试次数',r.attempts],['下次对账',r.next_attempt]].map(([k,v])=><div key={k}><dt>{k}</dt><dd>{v===null||v===undefined?'未知':String(v)}</dd></div>)}</dl>{r.round>0&&r.generation_id&&<><button type="button" disabled={busy} onClick={()=>verifyReceipt(r)}>只读核对本轮收据</button><p>查询已有调用的元数据，不重新提问、不更改账本；自动对账开关保持原状。</p>{receipts[r.id]&&<pre className="billing-receipt" role="status">{JSON.stringify(receipts[r.id],null,2)}</pre>}</>}</details>)}</section>
 </>}
 </main>
}
