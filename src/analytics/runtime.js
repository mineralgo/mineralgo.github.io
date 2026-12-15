import {createTracker} from './client.js'
import {supabase,publicApi} from '../lib/supabase.js'
export const analyticsEnabled=import.meta.env.VITE_ANALYTICS_ENABLED==='true'
const browserStorage=kind=>{try{return typeof window==='undefined'?null:window[kind]}catch{return null}}
export const tracker=createTracker({
 enabled:analyticsEnabled,storage:browserStorage('localStorage'),
 sessionStorage:browserStorage('sessionStorage'),
 blocked:()=>typeof navigator!=='undefined'&&(navigator.doNotTrack==='1'||navigator.globalPrivacyControl===true||navigator.webdriver===true),
 search:()=>window.location.search,
 async send(body,expectedUser){
  const {data}=await supabase.auth.getSession(),session=data?.session
  if((session?.user?.id||null)!==expectedUser)throw Error('IDENTITY_CHANGED')
  const response=await fetch(publicApi.url+'/functions/v1/atlas-analytics/collect',{method:'POST',redirect:'error',keepalive:true,
   headers:{'Content-Type':'application/json',apikey:publicApi.publishableKey,...(session?{Authorization:'Bearer '+session.access_token}:{})},body:JSON.stringify(body),signal:AbortSignal.timeout(8000)})
  if(!response.ok)throw Error('COLLECTION_UNAVAILABLE')
  const receipt=await response.json()
  if(receipt.excluded||!Number.isInteger(receipt.accepted)||receipt.accepted<0||receipt.accepted>body.events.length)throw Error('COLLECTION_NOT_ACKNOWLEDGED')
  return receipt
 }
})
export const track=(name,props)=>{try{return tracker.track(name,props)}catch{return false}}
