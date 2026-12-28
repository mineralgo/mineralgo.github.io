import {t as tr} from '../lib/i18n.js'
import {track} from '../analytics/runtime.js'
import { useEffect, useMemo, useRef, useState, Fragment } from 'react'
import {nearestLongitude,visibleWorlds,tightPoints,groupEntriesByCoordinates} from '../lib/mapGeometry.mjs'
import { MapContainer, TileLayer, Marker, Popup, useMap } from 'react-leaflet'
import L from 'leaflet'
import { categoryColor } from '../data/categories.js'
import { CONTINENT_MAP } from '../data/continents.js'
import ContinentLayer from './ContinentLayer.jsx'

function hexToRgba(hex, alpha) {
  const m = hex.replace('#', '')
  const full = m.length === 3 ? m.split('').map((c) => c + c).join('') : m
  const n = parseInt(full, 16)
  return `rgba(${(n >> 16) & 255}, ${(n >> 8) & 255}, ${n & 255}, ${alpha})`
}

function buildIcon(color, selected, favorited) {
  const halo = hexToRgba(color, 0.55)
  const style = `--marker-color:${color};--marker-halo:${halo};`
  const classes = ['marker-pulse']
  if (selected) classes.push('is-selected')
  if (favorited) classes.push('is-favorited')
  const size = selected ? 18 : 14
  return L.divIcon({
    className: 'mineral-marker',
    html: `<div class="${classes.join(' ')}" style="${style}"></div>`,
    iconSize: [size, size],
    iconAnchor: [size / 2, size / 2],
  })
}

function buildGroupIcon(color, count, selected) {
  const safeColor=/^#[a-f0-9]{3}([a-f0-9]{3})?$/i.test(color)?color:'#a7b69c'
  const border=selected?'3px solid #fff':'2px solid #fff'
  return L.divIcon({
    className:'mineral-marker',
    html:`<span style="display:flex;align-items:center;justify-content:center;width:30px;height:30px;border-radius:50%;border:${border};background:${safeColor};color:#17212a;font-size:12px;font-weight:700;box-shadow:0 0 10px #0009">${count}</span>`,
    iconSize:[30,30],iconAnchor:[15,15],
  })
}

function FlyTo({ coordinates, detailExpanded }) {
  const map = useMap()
  useEffect(() => {
    if (!coordinates) return
    const frame = requestAnimationFrame(() => {
      const mobile = window.matchMedia('(max-width: 639px)').matches
      const sheet = document.querySelector('.detail-sheet')
      const bottom = mobile && sheet ? map.getContainer().getBoundingClientRect().bottom - sheet.getBoundingClientRect().top : 80
      const point=[coordinates[0],nearestLongitude(coordinates[1],map.getCenter().lng)]
      map.flyToBounds([point, point], {
        maxZoom: Math.max(map.getZoom(), 5), duration: 1.2,
        paddingTopLeft: [16, 16], paddingBottomRight: mobile ? [16, Math.max(bottom, 80)] : [sheet ? 436 : 16, 80],
      })
    })
    return () => cancelAnimationFrame(frame)
  }, [coordinates, detailExpanded, map])
  return null
}

function ResizeMap() {
  const map = useMap()
  useEffect(() => {
    const observer = new ResizeObserver(() => map.invalidateSize({ pan: false }))
    observer.observe(map.getContainer())
    return () => observer.disconnect()
  }, [map])
  return null
}


function MapAnalytics({count}){
 const map=useMap()
 useEffect(()=>{
  let intent=0,last=0
  const note=e=>{if(e.type==='wheel'||(e.type==='touchstart'&&e.touches?.length>1)||(e.type==='keydown'&&['+','-','='].includes(e.key))||e.target?.closest?.('.leaflet-control-zoom'))intent=Date.now()}
  const record=action=>{if(Date.now()-last<1200)return;last=Date.now();track('map_explore',{action,count:Math.min(count,10000)})}
  const drag=()=>record('drag'),zoom=()=>{if(Date.now()-intent<3000){record('zoom');intent=0}}
  const container=map.getContainer()
  for(const event of ['wheel','touchstart','keydown','click'])container.addEventListener(event,note,{capture:true,passive:true})
  map.on('dragend',drag);map.on('zoomend',zoom)
  return()=>{for(const event of ['wheel','touchstart','keydown','click'])container.removeEventListener(event,note,true);map.off('dragend',drag);map.off('zoomend',zoom)}
 },[map,count])
 return null
}
function AgentMapCommand({ command, entries }) {
  const map=useMap()
  useEffect(()=>{
    if (!command) return
    const points=entries.filter(m=>command.ids.includes(m.id)).map(m=>m.coordinates).filter(c=>Array.isArray(c)&&c.length===2&&c.every(Number.isFinite))
    if (!points.length) return
    const frame=requestAnimationFrame(()=>{
      const container=map.getContainer().getBoundingClientRect()
      const dock=document.querySelector('.agent-dock')?.getBoundingClientRect()
      const obscured=dock?Math.max(0,container.bottom-dock.top):80
      const bottom=Math.min(Math.max(80,obscured+12),Math.max(16,map.getSize().y-48))
      map.flyToBounds(tightPoints(points,map.getCenter().lng),{maxZoom:5,paddingTopLeft:[40,12],paddingBottomRight:[40,bottom],duration:0.8})
    })
    return ()=>cancelAnimationFrame(frame)
  },[command,map])
  return null
}

// 切换视图层级时的过场。
// continent 模式优先用「实际矿物的外接框」(dynamicBounds)，
// 没有的话退回到 continents.js 里写死的 bounds——这样像大溪地这种
// 在 oceania 框外的远岛也能被纳入视野。
function ViewTransition({viewMode,continentId,dynamicBounds}){
 const map=useMap()
 const bounds=dynamicBounds||(CONTINENT_MAP[continentId]?.bounds?L.latLngBounds(CONTINENT_MAP[continentId].bounds):null)
 const signature=bounds?[bounds.getSouth(),bounds.getWest(),bounds.getNorth(),bounds.getEast()].join(','):''
 useEffect(()=>{
  if(viewMode==='continent'&&continentId&&signature){
   const [south,west,north,east]=signature.split(',').map(Number),shift=360*Math.round((map.getCenter().lng-(west+east)/2)/360)
   map.flyToBounds([[south,west+shift],[north,east+shift]],{duration:.8,padding:[40,40]})
  }else if(viewMode==='world')map.flyTo([20,nearestLongitude(30,map.getCenter().lng)],2,{duration:.8})
 },[viewMode,continentId,signature,map])
 return null
}
function BaseTiles(){
 const ref=useRef(null),failed=useRef(new Set()),[errors,setErrors]=useState(0)
 const events=useMemo(()=>({tileerror:e=>{failed.current.add([e.coords.x,e.coords.y,e.coords.z].join(':'));setErrors(failed.current.size)},tileload:e=>{failed.current.delete([e.coords.x,e.coords.y,e.coords.z].join(':'));setErrors(failed.current.size)}}),[])
 return <><TileLayer ref={ref} className="atlas-basemap-tile" attribution='&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors' url="https://tile.openstreetmap.org/{z}/{x}/{y}.png" keepBuffer={3} updateWhenIdle={false} updateInterval={120} updateWhenZooming={false} noWrap={false} eventHandlers={events}/>
 {errors>0&&<div className="map-tile-status" role="status">{tr('部分底图暂未加载')} · {errors}<button onClick={e=>{e.stopPropagation();failed.current.clear();setErrors(0);ref.current?.redraw()}}>{tr('重试')}</button></div>}</>
}
function WorldLayers({entries,icons,showContinents,language,continentCounts,onPickContinent,onSelect,selectedId}){
 const map=useMap(),[worlds,setWorlds]=useState(()=>visibleWorlds(map.getBounds().getWest(),map.getBounds().getEast(),map.getCenter().lng)),worldKey=useRef(worlds.join(','))
 const groups=useMemo(()=>groupEntriesByCoordinates(entries),[entries])
 useEffect(()=>{
  let frame=0
  const update=()=>{if(frame)return;frame=requestAnimationFrame(()=>{frame=0;const next=visibleWorlds(map.getBounds().getWest(),map.getBounds().getEast(),map.getCenter().lng);if(worldKey.current!==next.join(',')){worldKey.current=next.join(',');setWorlds(next)}})}
  map.on('move',update);map.on('zoomend',update)
  if(import.meta.env.DEV)window.__mineralgoPreviewMap=map
  return()=>{cancelAnimationFrame(frame);map.off('move',update);map.off('zoomend',update);if(window.__mineralgoPreviewMap===map)delete window.__mineralgoPreviewMap}
 },[map])
 return <>{worlds.map(world=><Fragment key={world}>{showContinents?<ContinentLayer language={language} counts={continentCounts} onPick={onPickContinent} worldOffset={world*360}/>:groups.map(group=>{
  if(group.length===1){const entry=group[0];return <Marker key={entry.id} position={[entry.coordinates[0],entry.coordinates[1]+world*360]} icon={icons(entry)} eventHandlers={{click:()=>onSelect(entry.id)}}/>}
  const selected=group.some(entry=>entry.id===selectedId),first=group[0]
  return <Marker key={group.map(entry=>entry.id).join(':')} position={[first.coordinates[0],first.coordinates[1]+world*360]} icon={buildGroupIcon(first.marker_color||categoryColor(first.category),group.length,selected)}>
    <Popup minWidth={200} maxWidth={280} maxHeight={280}>
      <div className="text-sm font-medium mb-2">{language==='en'?'Minerals and materials at this marker':'此示意点的矿物与材料'} · {group.length}</div>
      <div className="max-h-56 overflow-y-auto space-y-1">{group.map(entry=><button key={entry.id} type="button" className="block w-full text-left px-2 py-1 rounded hover:bg-stone-100" onClick={()=>{map.closePopup();onSelect(entry.id)}}>{language==='en'?entry.name_en||entry.name:entry.name}</button>)}</div>
    </Popup>
  </Marker>
 })}</Fragment>)}</>
}

export default function MapView({
  entries,
  detailExpanded,
  mapCommand,
  language,
  selectedId,
  onSelect,
  favoriteIds,
  viewMode,
  selectedContinent,
  continentCounts,
  onPickContinent,
}) {
  const selected = entries.find((e) => e.id === selectedId)

  const iconCache=useRef(new Map())
  const icons=entry=>{
   const selected=entry.id===selectedId,favorited=favoriteIds?.has(entry.id)||false
   const candidate=entry.marker_color||categoryColor(entry.category),color=/^#[a-f0-9]{3}([a-f0-9]{3})?$/i.test(candidate)?candidate:'#a7b69c'
   const key=[color,selected,favorited].join(':')
   if(!iconCache.current.has(key))iconCache.current.set(key,buildIcon(color,selected,favorited))
   return iconCache.current.get(key)
  }

  const showContinents = viewMode === 'world'
  const showMarkers = !showContinents

  // 过滤掉坐标缺失 / 损坏的条目（Supabase 行可能 coordinates 为 null）——
  // 否则 position / 外接框 / FlyTo 会在 undefined 上崩溃
  const validEntries = useMemo(
    () =>
      entries.filter(
        (e) =>
          Array.isArray(e.coordinates) &&
          e.coordinates.length === 2 &&
          Number.isFinite(e.coordinates[0]) &&
          Number.isFinite(e.coordinates[1]),
      ),
    [entries],
  )

  // 进入大洲后，按当前可见的矿物动态算外接框，这样像大溪地这种远岛也能
  // 入镜。Leaflet 不知道地球是圆的，所以横跨 180° 经线的大洋洲（澳洲
  // lng 130 + 大溪地 lng -149）要先把负经度 +360 偏移到 211，外接框才会
  // 收紧在太平洋这一段，而不是把整个地球都框进来。
  const dynamicBounds = useMemo(() => {
    if (viewMode !== 'continent' || !selectedContinent || validEntries.length === 0) {
      return null
    }
    return L.latLngBounds(tightPoints(validEntries.map(e=>e.coordinates),0)).pad(0.25)
  }, [viewMode, selectedContinent, validEntries])

  return (
    <MapContainer
      center={[20, 30]}
      zoom={2}
      minZoom={2}
      maxZoom={8}
      worldCopyJump={false}
      fadeAnimation={false}
      className="h-full w-full"
    >
      <BaseTiles/>
      <ResizeMap/>
      <MapAnalytics count={entries.length}/>
      <AgentMapCommand command={mapCommand} entries={entries}/>
      <WorldLayers entries={validEntries} icons={icons} showContinents={showContinents} language={language} continentCounts={continentCounts} onPickContinent={onPickContinent} onSelect={onSelect} selectedId={selectedId}/>
      <ViewTransition
        viewMode={viewMode}
        continentId={selectedContinent}
        dynamicBounds={dynamicBounds}
      />
      <FlyTo coordinates={selected?.coordinates} detailExpanded={detailExpanded}/>
    </MapContainer>
  )
}
