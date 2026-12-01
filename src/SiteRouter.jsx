import {lazy,Suspense,useEffect,useState} from 'react'
import App from './App.jsx'
const Dashboard=lazy(()=>import('./components/AnalyticsDashboard.jsx'))
export default function SiteRouter(){
 const [route,setRoute]=useState(()=>window.location.hash)
 useEffect(()=>{const change=()=>setRoute(window.location.hash);window.addEventListener('hashchange',change);return()=>window.removeEventListener('hashchange',change)},[])
 return route==='#/admin/analytics'?<Suspense fallback={<p>正在加载数据后台…</p>}><Dashboard/></Suspense>:<App/>
}
