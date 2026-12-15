import {lazy,Suspense,useEffect,useRef,useState} from 'react'
import {useAuth} from '../hooks/useAuth.jsx'
import {useSiteSettings} from '../hooks/useSiteSettings.js'
import {supabase,publicApi} from '../lib/supabase.js'
import {reportCSV} from '../analytics/metrics.js'
const AuthModal=lazy(()=>import('./AuthModal.jsx'))
const today=()=>new Date().toISOString().slice(0,10),before=n=>new Date(Date.now()-n*86400000).toISOString().slice(0,10)
const number=v=>v===null||v===undefined?'—':Number(v).toLocaleString('zh-CN',{maximumFractionDigits:2})
const percent=v=>v===null||v===undefined?'—':(v*100).toFixed(1)+'%'
const labels={page_view:'网站访问',auth_identified:'账户识别',map_explore:'地图探索',mineral_view:'矿物详情',search:'搜索',filter:'筛选',favorite:'收藏变更',myth_view:'神话浏览',agent_submit:'Agent提交',agent_result:'Agent响应',agent_tool:'前端工具',agent_task_feedback:'任务反馈',visit:'访问',registration:'注册',exploration:'首次探索',agent:'Agent使用'}
const messages={ADMIN_REQUIRED:'需要管理员账户。',AUTH_REQUIRED:'请重新登录。',NOT_CONFIGURED:'后台代理尚未配置。',BACKEND_UNAVAILABLE:'分析数据库或代理尚未就绪。审批并部署后才能读取真实数据。',INVALID_RANGE:'请选择不超过90天且不晚于今天的有效日期。',REPORT_TOO_LARGE:'范围内原始记录超过安全上限，未展示截断统计。请缩小日期范围；若仍超限，需要升级数据库聚合方式。',REQUEST_TIMEOUT:'读取超时，请稍后重试。'}
function Trend({rows}){
 const w=720,h=180,max=Math.max(1,...rows.map(r=>Math.max(r.dau,r.newUsers,r.visitors))),x=i=>40+i*(w-60)/Math.max(1,rows.length-1),y=v=>h-30-v*(h-50)/max
 return <figure className="analytics-chart"><figcaption>每日活跃：注册用户（绿）/ 访客设备（蓝）/ 新增账户（橙）</figcaption>
 <svg viewBox={'0 0 '+w+' '+h} role="img" aria-label="每日活跃与新增趋势图"><path d={'M40 10V'+(h-30)+'H'+(w-20)} fill="none" stroke="#5b6469"/>
 {['dau','visitors','newUsers'].map((key,n)=><polyline key={key} fill="none" stroke={['#7ab69b','#83b8d0','#deb17c'][n]} strokeWidth="2" points={rows.map((r,i)=>x(i)+','+y(r[key])).join(' ')}/>)}
 <text x="2" y="18" fill="#a7b3b2" fontSize="11">{max}</text><text x="40" y={h-8} fill="#a7b3b2" fontSize="11">{rows[0]?.date}</text><text x={w-100} y={h-8} fill="#a7b3b2" fontSize="11">{rows.at(-1)?.date}</text></svg>
 <details><summary>查看趋势数据表</summary><Table headers={['日期','DAU','访客设备','新增账户']} rows={rows.map(r=>[r.date,r.dau,r.visitors,r.newUsers])}/></details></figure>
}
function Table({headers,rows}){return <div className="analytics-table-wrap"><table><thead><tr>{headers.map(h=><th key={h}>{h}</th>)}</tr></thead><tbody>{rows.length?rows.map((r,i)=><tr key={i}>{r.map((v,j)=><td key={j}>{v===null?'—':v}</td>)}</tr>):<tr><td colSpan={headers.length}>暂无数据</td></tr>}</tbody></table></div>}
function Metric({label,value,note}){return <div className="analytics-metric"><span>{label}</span><strong>{value}</strong>{note&&<small>{note}</small>}</div>}
export default function AnalyticsDashboard(){
 const {user,loading}=useAuth(),site=useSiteSettings(),[login,setLogin]=useState(false),[from,setFrom]=useState(()=>before(6)),[to,setTo]=useState(today),[channel,setChannel]=useState('all'),[includeTest,setIncludeTest]=useState(false)
 const [report,setReport]=useState(null),[error,setError]=useState(''),[busy,setBusy]=useState(false),[testId,setTestId]=useState(''),[actionMessage,setActionMessage]=useState('')
 const pending=useRef(null),generation=useRef(0),currentUser=useRef(user?.id);currentUser.current=user?.id
 useEffect(()=>{generation.current++;pending.current?.abort();setReport(null);setError('');setBusy(false)},[user?.id,site.isAdmin])
 useEffect(()=>()=>{generation.current++;pending.current?.abort()},[])
 async function request(action,body,signal){
  const identity=user?.id,{data}=await supabase.auth.getSession()
  if(!identity||data?.session?.user?.id!==identity)throw Error('AUTH_REQUIRED')
  const response=await fetch(publicApi.url+'/functions/v1/atlas-analytics/'+action,{method:'POST',redirect:'error',signal,headers:{'Content-Type':'application/json',apikey:publicApi.publishableKey,Authorization:'Bearer '+data.session.access_token},body:JSON.stringify(body)})
  const value=await response.json();if(!response.ok)throw Error(value.error||'BACKEND_UNAVAILABLE');return value
 }
 async function load(event){
  event?.preventDefault();const turn=++generation.current,identity=user?.id;pending.current?.abort();pending.current=new AbortController();setBusy(true);setError('');setReport(null)
  try{const value=await request('report',{from,to,channel,includeTest},pending.current.signal);if(turn===generation.current&&identity===currentUser.current)setReport(value)}
  catch(e){if(turn===generation.current)setError(messages[e.message]||'读取失败，未生成模拟数据。')}
  finally{if(turn===generation.current)setBusy(false)}
 }
 async function manage(action,body){
  const turn=generation.current,identity=user?.id;setActionMessage('')
  try{await request(action,body,AbortSignal.timeout(15000));if(turn===generation.current&&identity===currentUser.current){setReport(null);setActionMessage('已保存，请重新读取报表。')}}
  catch(e){if(turn===generation.current)setActionMessage(messages[e.message]||'操作失败。')}
 }
 function download(){if(!report)return;const url=URL.createObjectURL(new Blob([reportCSV(report)],{type:'text/csv;charset=utf-8'})),a=document.createElement('a');a.href=url;a.download='MineralGo-analytics-'+report.range.from+'-'+report.range.to+'.csv';a.click();setTimeout(()=>URL.revokeObjectURL(url),1000)}
 const allowed=user&&site.isAdmin
 return <main className="analytics-page">
  <header><div><p>MineralGo · ADMIN</p><h1>矿游数据后台</h1></div><a href="#/">返回地图</a></header>
  {!allowed?<section className="analytics-box"><h2>{loading?'正在核验身份':user?'等待管理员权限核验；非管理员无法访问':'请使用管理员账户登录'}</h2><p>隐藏入口不代替鉴权，服务端会再次验证权限。不会向普通用户返回分析数据。</p>{!user&&<button onClick={()=>setLogin(true)}>管理员登录</button>}</section>:<>
   <p className="analytics-notice">统计时区 UTC（北京时间需加8小时）。默认排除安装时管理员及标记的测试账号；行为数据只覆盖同意统计且成功送达的访问。今日及留存未成熟时段不可当完整结论。</p>
   <form className="analytics-filters" onSubmit={load}>
    <label>开始日期<input type="date" value={from} min={before(89)} max={to} onChange={e=>setFrom(e.target.value)} required/></label>
    <label>结束日期<input type="date" value={to} min={from} max={today()} onChange={e=>setTo(e.target.value)} required/></label>
    <label>渠道<select value={channel} onChange={e=>setChannel(e.target.value)}>{['all','direct','xiaohongshu','tiktok','instagram','other'].map(c=><option key={c}>{c}</option>)}</select></label>
    <label className="analytics-check"><input type="checkbox" checked={includeTest} onChange={e=>setIncludeTest(e.target.checked)}/>包含测试账户</label>
    <button disabled={busy}>{busy?'读取中…':'读取真实数据'}</button><button type="button" disabled={!report||busy} onClick={download}>导出 CSV</button>
   </form>
   {error&&<p role="alert" className="analytics-error">{error}</p>}
   {!report&&!error&&!busy&&<section className="analytics-box">请选择日期后读取。不会自动创建演示数据；数据库方案未获批、代理未部署时，会明确显示未就绪。</section>}
   {report&&<>
    <p className="analytics-notice">快照：{report.generatedAt} · 采集开关：{report.collectionEnabled?'已启用':'关闭'} · 当前报表：{report.range.from} 至 {report.range.to} / {report.filters.channel} / {report.filters.includeTest?'含测试':'排除测试'}。{report.range.includesToday?'包含尚未结束的今天。':''}</p>
    {report.empty&&<section className="analytics-box">所选范围暂无行为或AI请求数据。已有账户总数仍可来自真实Auth记录；“—”表示无样本或未知，不是0%。</section>}
    <section className="analytics-grid">
     <Metric label="截至期末注册账户" value={number(report.users.registered)} note="排除测试；渠道筛选时仅含可归因账户"/><Metric label="期间新增账户" value={number(report.users.newUsers)}/>
     <Metric label="DAU / WAU / MAU" value={[report.users.dau,report.users.wau,report.users.mau].map(number).join(' / ')} note="截至结束日，分别按1/7/30个UTC日去重登录用户"/>
     <Metric label="期间访客设备" value={number(report.users.visitors)} note="随机设备标识，不等于独立自然人"/>
     <Metric label="次日留存" value={percent(report.users.d1.rate)} note={'成熟账户 '+report.users.d1.eligible+'；未成熟 '+report.users.d1.immature}/>
     <Metric label="7日留存" value={percent(report.users.d7.rate)} note={'成熟账户 '+report.users.d7.eligible+'；未成熟 '+report.users.d7.immature}/>
     <Metric label="平均前台活跃时长" value={report.users.averageActiveMs===null?'—':number(report.users.averageActiveMs/1000)+'秒'} note="每会话心跳估算；闲置60秒停止计时，非打开页面总时长"/>
    </section>
    {!report.empty&&<Trend rows={report.trends}/>}
    <section className="analytics-columns"><section className="analytics-box"><h2>功能使用排行</h2><Table headers={['事件','次数']} rows={report.features.map(r=>[labels[r.name]||r.name,r.count])}/></section>
     <section className="analytics-box"><h2>有序转化漏斗</h2><p>同浏览器、所选窗口内依次发生；注册使用真实账户创建时间。跨设备及未同意访问不完整。此漏斗用于观察，不证明因果。</p>
     {report.funnel.map(r=><div className="analytics-funnel" key={r.name}><span>{labels[r.name]} · {r.count} · 上步转化 {percent(r.stepRate)}</span><div style={{width:Math.max(1,(r.totalRate||0)*100)+'%'}}/></div>)}</section></section>
    <section className="analytics-box"><h2>渠道</h2><Table headers={['来源','访客设备','事件','可归因新增注册']} rows={report.channels.map(r=>[r.source,r.visitors,r.events,r.attributedRegistrations])}/><p>首次同意时保留UTM来源；不采集完整网址、referrer、utm_term或utm_content。无归因不能解释为自然增长。</p></section>
    <section className="analytics-box"><h2>Agent运行与任务效果</h2><div className="analytics-grid">
     <Metric label="服务端请求 / 推理尝试" value={report.agent.requests+' / '+report.agent.providerAttempts}/>
     <Metric label="服务端请求成功率" value={percent(report.agent.requestSuccessRate)} note="succeeded / 已终结请求；排除reserved，uncertain不计成功"/>
     <Metric label="任务完成率（用户反馈）" value={percent(report.agent.taskCompletionRate)} note={'反馈样本 '+report.agent.feedbackSamples+'；覆盖 '+percent(report.agent.feedbackCoverage)+'；不代表全量任务成功率'}/>
     <Metric label="客户端响应成功率" value={percent(report.agent.clientResponseSuccessRate)} note="含本地/Mock/缓存；不能冒充模型成功率"/>
     <Metric label="远程尝试缓存命中率" value={percent(report.agent.cacheHitRate)} note="cache / (cache+remote客户端结果)，排除local和mock"/>
     <Metric label="服务端平均 / P95耗时" value={number(report.agent.meanLatencyMs)+' / '+number(report.agent.p95LatencyMs)+' ms'} note={'已知时长样本 '+report.agent.latencySamples}/>
     <Metric label="输入 / 输出 Token（已知）" value={number(report.agent.promptTokens.value)+' / '+number(report.agent.completionTokens.value)} note={'未知请求 '+report.agent.promptTokens.unknown+' / '+report.agent.completionTokens.unknown}/>
     <Metric label="实际费用 USD（已知部分）" value={number(report.agent.costUsd.value)} note={'未知费用请求 '+report.agent.costUsd.unknown+'；未知不算0'}/>
    </div><h3>用户补充的未完成原因</h3><Table headers={['原因代码','任务数']} rows={Object.entries(report.agent.failureReasons||{})}/><h3>请求状态</h3><Table headers={['状态','数量']} rows={Object.entries(report.agent.statuses)}/>
    <h3>模型检索工具（服务端）</h3><Table headers={['工具:结果','次数']} rows={Object.entries(report.agent.serverTools)}/>
    <h3>网站工具（客户端上报，非数据库权威凭证）</h3><Table headers={['工具:结果','次数']} rows={Object.entries(report.agent.clientTools)}/>
    <h3>异常类型（已到预占后的服务端记录）</h3><Table headers={['错误代码','次数']} rows={Object.entries(report.agent.errors)}/></section>
   </>}
   <details className="analytics-box"><summary>数据质量与清理</summary><p>测试账号仅影响统计，不修改登录或管理员权限。安装时管理员已加入排除名单；其他测试账号用内部用户UUID标记。清理只删除新增分析表中超过90天的事件/跨度及超过2天的限流桶，不删除旧AI台账或业务资料。</p>
    <label>测试账户 UUID<input value={testId} onChange={e=>setTestId(e.target.value)} placeholder="用户UUID，不是邮箱"/></label>
    <button onClick={()=>manage('exclude',{userId:testId,excluded:true})}>标记测试账号</button><button onClick={()=>manage('exclude',{userId:testId,excluded:false})}>取消标记</button>
    <button onClick={()=>{if(window.confirm('仅清理已过期分析数据？'))manage('prune',{})}}>清理过期分析数据</button>{actionMessage&&<p role="status">{actionMessage}</p>}
    <p>机器人过滤采用DNT/GPC、webdriver、已知UA及数据库限流，不能识别所有机器人。无指纹或跨设备追踪；存在拒绝统计、网络丢包和缓存口径差异。</p>
   </details>
  </>}
  {login&&<Suspense fallback={null}><AuthModal open onClose={()=>setLogin(false)}/></Suspense>}
 </main>
}
