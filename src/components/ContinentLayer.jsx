import { useMemo } from 'react'
import { Marker } from 'react-leaflet'
import L from 'leaflet'
import { CONTINENTS } from '../data/continents.js'

function buildBadge(continent, count, language) {
  return L.divIcon({
    className: 'continent-badge-wrap',
    html: `
      <div class="continent-badge" style="--c:${continent.color}">
        <div class="continent-count">${count}</div>
        <div class="continent-label-zh">${language === 'en' ? continent.label_en : continent.label_zh}</div>
        <div class="continent-label-en">${language === 'en' ? '' : continent.label_en}</div>
      </div>
    `,
    iconSize: [140, 140],
    iconAnchor: [70, 70],
  })
}

export default function ContinentLayer({ counts, onPick, language, worldOffset=0 }) {
  const icons = useMemo(() => {
    return CONTINENTS.map((c) => ({
      continent: c,
      count: counts[c.id] || 0,
      icon: buildBadge(c, counts[c.id] || 0, language),
    }))
  }, [counts, language])

  return (
    <>
      {icons.map(({ continent, icon }) => (
        <Marker
          key={continent.id}
          position={[continent.center[0],continent.center[1]+worldOffset]}
          icon={icon}
          eventHandlers={{ click: () => onPick(continent.id) }}
        />
      ))}
    </>
  )
}
