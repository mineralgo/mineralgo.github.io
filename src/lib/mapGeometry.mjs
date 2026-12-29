export const normalizeLongitude=lng=>((lng+180)%360+360)%360-180
export const nearestLongitude=(lng,reference)=>normalizeLongitude(lng)+360*Math.round((reference-normalizeLongitude(lng))/360)
export function groupEntriesByCoordinates(entries){
 const groups=new Map()
 for(const entry of entries){
  const key=entry.coordinates.join(',')
  if(!groups.has(key))groups.set(key,[])
  groups.get(key).push(entry)
 }
 return [...groups.values()]
}
export function visibleWorlds(west,east,center){const middle=Math.floor((center+180)/360),lo=Math.max(middle-2,Math.floor((west+180-36)/360)),hi=Math.min(middle+2,Math.floor((east+180+36)/360));return Array.from({length:hi-lo+1},(_,i)=>lo+i)}
export function tightPoints(points,reference=0){
 const valid=points.filter(p=>Array.isArray(p)&&p.length===2&&p.every(Number.isFinite)&&Math.abs(p[0])<=90)
 if(!valid.length)return []
 const sorted=valid.map(p=>((p[1]%360)+360)%360).sort((a,b)=>a-b)
 let gap=-1,start=sorted[0];for(let i=0;i<sorted.length;i++){const next=sorted[(i+1)%sorted.length]+(i===sorted.length-1?360:0);if(next-sorted[i]>gap){gap=next-sorted[i];start=next%360}}
 const values=valid.map(([lat,lng])=>[lat,start+(((lng-start)%360)+360)%360])
 const mid=(Math.min(...values.map(p=>p[1]))+Math.max(...values.map(p=>p[1])))/2,shift=360*Math.round((reference-mid)/360)
 return values.map(([lat,lng])=>[lat,lng+shift])
}
export function historyEra(year,now=new Date().getFullYear()){if(!Number.isInteger(year)||year===0||year>now)return null;return year< -3500?'prehistory':year< -500?'ancient':year<500?'classical':year<1500?'medieval':year<1800?'discovery':year<1950?'industrial':'modern'}
export const historyYear=y=>y<0?'公元前 '+Math.abs(y):'公元 '+y
