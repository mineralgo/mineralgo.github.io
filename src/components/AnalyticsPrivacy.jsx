import {createPortal} from 'react-dom'
import {useEffect,useState} from 'react'
import {useAuth} from '../hooks/useAuth.jsx'
import {analyticsEnabled,tracker} from '../analytics/runtime.js'
export default function AnalyticsPrivacy({language}){
 const {user}=useAuth(),en=language==='en',say=(zh,english)=>en?english:zh
 const [choice,setChoice]=useState(()=>{try{return localStorage.getItem('mineralgo.analytics.consent.v1')}catch{return null}})
 const [open,setOpen]=useState(!choice)
 useEffect(()=>{if(!analyticsEnabled)return;tracker.identify(user?.id);tracker.start();tracker.flush();const tick=setInterval(()=>{tracker.heartbeat(document.visibilityState==='visible');tracker.flush()},15000)
 const activity=()=>tracker.activity(),visibility=()=>{tracker.heartbeat(document.visibilityState==='hidden');tracker.flush()}
 window.addEventListener('pointerdown',activity,{passive:true});window.addEventListener('keydown',activity);document.addEventListener('visibilitychange',visibility)
 return()=>{clearInterval(tick);window.removeEventListener('pointerdown',activity);window.removeEventListener('keydown',activity);document.removeEventListener('visibilitychange',visibility);tracker.dispose()}
 },[user?.id])
 useEffect(()=>{const change=e=>{if(e.key==='mineralgo.analytics.consent.v1'){tracker.setConsent(e.newValue==='yes');setChoice(e.newValue)}};window.addEventListener('storage',change);return()=>window.removeEventListener('storage',change)},[])
 if(!analyticsEnabled)return null
 function choose(value){tracker.setConsent(value);setChoice(value?'yes':'no');setOpen(false);if(value)tracker.flush()}
 return <div className="analytics-privacy">
  <button type="button" className="analytics-privacy-link" onClick={()=>setOpen(v=>!v)}>{say('隐私设置','Privacy')}</button>
  {open&&createPortal(<section className="analytics-consent" aria-label={say('匿名使用统计说明','Usage analytics notice')}>
   <strong>{say('是否允许使用统计？','Allow usage analytics?')}</strong>
   <p>{say('用于改进矿游：记录页面、功能操作、渠道及前台活跃时长。访客使用随机标识；登录后与脱敏账户标识关联，以计算活跃及留存。不会记录聊天或搜索原文、照片、邮箱或精确位置。','Help improve MineralGo with feature usage, campaign attribution and foreground active time. A random visitor ID is linked to a pseudonymous account after sign-in. No chat/search text, photos, email or precise location is collected.')}</p>
   <p>{say('拒绝不影响浏览和AI功能。可随时撤回，停止新采集并清除本机统计标识；历史脱敏数据不因此自动删除。按90天窗口统计；过期数据在后续采集或管理员清理时删除。拒绝统计不关闭必要的AI安全与费用审计。平台可能另有安全日志。','Declining does not affect browsing or AI. Withdraw anytime to stop collection and clear local analytics IDs; this does not automatically erase historical records. A 90-day reporting window applies; expired events are deleted on later collection or administrator cleanup. Essential AI security/cost audits remain. Platform security logs may apply separately.')}</p>
   <div><button type="button" onClick={()=>choose(true)}>{say('同意统计','Allow')}</button><button type="button" onClick={()=>choose(false)}>{choice==='yes'?say('撤回同意','Withdraw'):say('暂不允许','Decline')}</button><button type="button" onClick={()=>setOpen(false)}>{say('收起','Close')}</button></div>
  </section>,document.body)}
 </div>
}
