import {track} from '../analytics/runtime.js'
import { useEffect, useMemo } from 'react'
import { MapContainer, TileLayer, Marker, useMap } from 'react-leaflet'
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

function FlyTo({ coordinates, detailExpanded }) {
  const map = useMap()
  useEffect(() => {
    if (!coordinates) return
    const frame = requestAnimationFrame(() => {
      const mobile = window.matchMedia('(max-width: 639px)').matches
      const sheet = document.querySelector('.detail-sheet')
      const bottom = mobile && sheet ? map.getContainer().getBoundingClientRect().bottom - sheet.getBoundingClientRect().top : 80
      map.flyToBounds([coordinates, coordinates], {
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
      map.flyToBounds(points,{maxZoom:5,paddingTopLeft:[40,12],paddingBottomRight:[40,bottom],duration:0.8})
    })
    return ()=>cancelAnimationFrame(frame)
  },[command,map])
  return null
}

// 切换视图层级时的过场。
// continent 模式优先用「实际矿物的外接框」(dynamicBounds)，
// 没有的话退回到 continents.js 里写死的 bounds——这样像大溪地这种
// 在 oceania 框外的远岛也能被纳入视野。
function ViewTransition({ viewMode, continentId, dynamicBounds }) {
  const map = useMap()
  useEffect(() => {
    if (viewMode === 'continent' && continentId) {
      const bounds =
        dynamicBounds || (CONTINENT_MAP[continentId] && CONTINENT_MAP[continentId].bounds)
      if (bounds) {
        map.flyToBounds(bounds, {
          duration: 1.6,
          easeLinearity: 0.25,
          padding: [40, 40],
        })
      }
    } else if (viewMode === 'world') {
      map.flyTo([20, 30], 2, { duration: 1.6, easeLinearity: 0.25 })
    }
  }, [viewMode, continentId, dynamicBounds, map])
  return null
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

  const icons = useMemo(() => {
    const cache = new Map()
    return (entry) => {
      const isSelected = entry.id === selectedId
      const isFavorited = favoriteIds?.has(entry.id) || false
      const color = entry.marker_color || categoryColor(entry.category)
      const key = color + (isSelected ? ':sel' : '') + (isFavorited ? ':fav' : '')
      if (!cache.has(key)) {
        cache.set(key, buildIcon(color, isSelected, isFavorited))
      }
      return cache.get(key)
    }
  }, [selectedId, favoriteIds])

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
    const coords = validEntries.map((e) => e.coordinates)
    const lngs = coords.map(([, lng]) => lng)
    const span = Math.max(...lngs) - Math.min(...lngs)
    const shifted =
      span > 180
        ? coords.map(([lat, lng]) => [lat, lng < 0 ? lng + 360 : lng])
        : coords
    return L.latLngBounds(shifted).pad(0.25)
  }, [viewMode, selectedContinent, validEntries])

  return (
    <MapContainer
      center={[20, 30]}
      zoom={2}
      minZoom={2}
      maxZoom={8}
      worldCopyJump
      className="h-full w-full"
    >
      <TileLayer
        attribution='&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors'
        url="https://tile.openstreetmap.org/{z}/{x}/{y}.png"
        className="atlas-basemap-tile"
      />
      <ResizeMap />
      <MapAnalytics count={entries.length}/>
      <AgentMapCommand command={mapCommand} entries={entries} />

      {showContinents && (
        <ContinentLayer language={language} counts={continentCounts} onPick={onPickContinent} />
      )}

      {showMarkers &&
        validEntries.map((entry) => (
          <Marker
            key={entry.id}
            position={entry.coordinates}
            icon={icons(entry)}
            eventHandlers={{
              click: () => onSelect(entry.id),
            }}
          />
        ))}

      <ViewTransition
        viewMode={viewMode}
        continentId={selectedContinent}
        dynamicBounds={dynamicBounds}
      />
      {selected && Array.isArray(selected.coordinates) && (
        <FlyTo coordinates={selected.coordinates} detailExpanded={detailExpanded} />
      )}
    </MapContainer>
  )
}
