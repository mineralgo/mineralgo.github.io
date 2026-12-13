import {lazy,Suspense,useEffect,useState} from 'react'
import App from './App.jsx'
const BillingDashboard=lazy(()=>import('./components/BillingDashboard.jsx'))
const SupportDashboard=lazy(()=>import('./components/SupportDashboard.jsx'))
const Dashboard=lazy(()=>import('./components/AnalyticsDashboard.jsx'))
export default function SiteRouter(){
 const [route,setRoute]=useState(()=>window.location.hash)
 useEffect(()=>{const change=()=>setRoute(window.location.hash);window.addEventListener('hashchange',change);return()=>window.removeEventListener('hashchange',change)},[])
 if(route==='#/admin/billing')return <Suspense fallback={<p>正在加载自动账本…</p>}><BillingDashboard/></Suspense>
 if(route==='#/admin/support')return <Suspense fallback={<p>正在加载诊断后台…</p>}><SupportDashboard/></Suspense>
 return route==='#/admin/analytics'?<Suspense fallback={<p>正在加载数据后台…</p>}><Dashboard/></Suspense>:<App/>
}
