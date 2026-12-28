import {useEffect,useRef,useLayoutEffect} from 'react'
import {track} from '../analytics/runtime.js'
import { t as tr } from '../lib/i18n.js'
import LegalStatusCard from './LegalStatusCard.jsx'
import { themeLabel,themeEmoji } from '../data/themes.js'
import FavoriteButton from './FavoriteButton.jsx'
import SourcesList from './SourcesList.jsx'
import ListingsByMineral from './ListingsByMineral.jsx'
import ExternalReferences from './ExternalReferences.jsx'
import GemologyCard from './GemologyCard.jsx'
import { isReviewedStory } from '../data/storyEvidence.js'
import { categoryColor, categoryLabel } from '../data/categories.js'

export default function DetailPanel({
  entry,
  onThemeClick,
  scrollRestore,
  themeContext,
  onReturnToOrigin,
  onReturnToTheme,
  expanded = false,
  onToggleExpanded,
  marketplaceEnabled,
  onClose,
  favorited,
  onToggleFavorite,
  onRequireAuth,
  canSell,
  onSellClick,
  listingsRefreshKey,
  cartIds,
  onToggleCart,
  favoriteListingIds,
  onToggleListingFavorite,
  canCart,
  onOpenSeller,
}) {
  const panel=useRef(null),scroll=useRef(null)
  useLayoutEffect(()=>{if(scroll.current)scroll.current.scrollTop=scrollRestore?.id===entry?.id?scrollRestore.top:0},[entry?.id,scrollRestore])
  useEffect(()=>{
    if(!entry||typeof IntersectionObserver==='undefined')return
    const targets=panel.current?.querySelectorAll('[data-mineral-story]')||[]
    const observer=new IntersectionObserver(items=>{if(items.some(item=>item.isIntersecting)){track('myth_view',{mineral_id:entry.id,source:'detail'});observer.disconnect()}},{threshold:0.1})
    targets.forEach(target=>observer.observe(target))
    return()=>observer.disconnect()
  },[entry?.id])
  if (!entry) return null

  const catColor = categoryColor(entry.category)
  const storyKinds = {
    tradition: '传说 · 已核对出处',
    record: '文献 · 已核对出处',
    research: '研究 · 已核对出处',
  }

  return (
    <aside ref={panel} className="detail-sheet absolute top-0 right-0 h-full w-full sm:w-[420px] bg-ink-900/95 backdrop-blur border-l border-ink-700 shadow-[-10px_0_40px_rgba(0,0,0,0.4)] z-[1000] flex flex-col" onWheel={e=>e.stopPropagation()} onTouchStart={e=>e.stopPropagation()} onTouchMove={e=>e.stopPropagation()} data-expanded={expanded} aria-label={tr('宝石与矿物详情')}>
      <button type="button" className="detail-sheet-handle" aria-expanded={expanded} onClick={onToggleExpanded}>{expanded ? tr('收起详情') : tr('展开详情')}</button>
      <div ref={scroll} className="detail-scroll min-h-0 flex-1 overflow-y-auto thin-scroll" role="region" aria-label={tr("宝石与矿物详情内容")} tabIndex={0}>
      <div className="detail-panel-header flex items-start justify-between px-5 py-4 border-b border-ink-700">
        <div className="flex-1 min-w-0">
          {themeContext&&<nav className="detail-theme-return" aria-label={tr('意象导航')}><button type="button" onClick={onReturnToOrigin} aria-label={tr("返回原详情")}>← {tr('返回原详情')}</button><button type="button" onClick={onReturnToTheme}>{tr('返回“{0}”意象结果',[themeLabel(themeContext)])}</button></nav>}
          <div className="text-xs text-stone-500 tracking-widest uppercase flex items-center gap-1.5">
            <span
              className="inline-block w-2 h-2 rounded-full"
              style={{ background: catColor, boxShadow: `0 0 6px ${catColor}aa` }}
            />
            <span>{tr(categoryLabel(entry.category))}</span>
            <span className="text-stone-600">·</span>
            <span className="truncate">{entry.region_en || entry.region}</span>
          </div>
          <h2 className="text-2xl font-serif text-amber-glow mt-0.5">{entry.name}</h2>
          <div className="text-xs text-stone-400 mt-1">
            {entry.mineral_type}
            {entry.color && <span className="text-stone-500"> · {entry.color}</span>}
          </div>
          {entry.border_note && (
            <div className="mt-2 inline-flex items-center gap-1.5 px-2 py-0.5 rounded-full bg-violet-500/10 border border-violet-400/30 text-violet-300 text-[11px]">
              <span>◇</span>
              <span>{entry.border_note}</span>
            </div>
          )}
          {entry.science_only && (
            <div className="mt-2 text-xs text-amber-300">{tr('仅供矿物科普展示；地图位置是示意点。')}</div>
          )}
          {Array.isArray(entry.themes) && entry.themes.length > 0 && (
            <div className="mt-2 flex flex-wrap gap-1">
              {entry.themes.map((t) => (
                <button
                  type="button"
                  onClick={()=>onThemeClick?.(t)}
                  aria-label={tr('查看“{0}”意象矿物',[themeLabel(t)])}
                  key={t}
                  className="detail-theme-tag inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-ink-800 border border-ink-700 text-[10px] text-stone-400"
                  title={tr(themeLabel(t))}
                >
                  <span>{themeEmoji(t)}</span>
                  <span>{themeLabel(t)}</span>
                </button>
              ))}
            </div>
          )}
          <div className="mt-2">
            <FavoriteButton
              mineralId={entry.id}
              favorited={favorited}
              onToggle={onToggleFavorite}
              onRequireAuth={onRequireAuth}
            />
          </div>
        </div>
        <button
          onClick={onClose}
          className="text-stone-500 hover:text-stone-200 transition-colors -mr-1 ml-2"
          aria-label={tr("关闭")}
        >
          <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
            <path d="M6 6l12 12M18 6L6 18" strokeLinecap="round" />
          </svg>
        </button>
      </div>

        {entry.image && (
          <div className="px-5 pt-5">
            <img
              src={entry.image}
              alt={entry.name}
              className="w-full h-48 object-cover rounded-md border border-ink-700"
              loading="lazy"
              onError={(e) => {
                e.currentTarget.style.display = 'none'
                const credit = e.currentTarget.nextElementSibling
                if (credit) credit.style.display = 'none'
              }}
            />
            {entry.image_credit && (
              <div className="text-[10px] text-stone-600 mt-1 italic">{tr("图：")}{entry.image_credit}
              </div>
            )}
          </div>
        )}

        <LegalStatusCard status={entry.legal_status} />

        <GemologyCard entry={entry} />

        {entry.provenance_alt?.length > 0 && (
          <div className="mt-3 mx-5 text-xs text-stone-400">
            <span className="text-stone-500">{tr("合规替代产地：")}</span>
            {entry.provenance_alt.join(' · ')}
          </div>
        )}

        <div className="px-5 py-5 space-y-5">
          {entry.stories?.map((story, idx) => (
            <details data-mineral-story key={idx} open={isReviewedStory(story)} className="group space-y-2">
              <summary className="cursor-pointer list-none border-b border-ink-700 pb-2 [&::-webkit-details-marker]:hidden">
                <span className="text-[10px] tracking-widest text-amber-glow/70 uppercase">{story.culture}</span>
                <span className="block font-serif text-lg text-stone-100">{story.title}</span>
                <span className="text-[11px] text-stone-500">{tr(isReviewedStory(story) ? storyKinds[story.kind] : '原图鉴叙述 · 出处尚未核实')}</span>
              </summary>
              <p className="text-sm text-stone-300 leading-relaxed whitespace-pre-line">{story.content}</p>
              {story.source_url && <a href={story.source_url} target="_blank" rel="noreferrer" className="inline-block text-xs text-sky-300 hover:text-sky-100">{tr('核对出处 ↗')}</a>}
              {story.source_author && story.source_title && story.source_edition && story.source_locator && <p className="text-xs text-sky-300">{tr('书目出处：')}{story.source_author}，{story.source_title}，{story.source_edition}，{story.source_locator}</p>}
            </details>
          ))}
        </div>

        <SourcesList sources={entry.sources} />

        {marketplaceEnabled && !entry.science_only && <ListingsByMineral
          key={`${entry.id}-${listingsRefreshKey || 0}`}
          mineralId={entry.id}
          canSell={canSell}
          onSellClick={onSellClick}
          cartIds={cartIds}
          onToggleCart={onToggleCart}
          favoriteListingIds={favoriteListingIds}
          onToggleListingFavorite={onToggleListingFavorite}
          onRequireAuth={onRequireAuth}
          canCart={canCart}
          onOpenSeller={onOpenSeller}
        />}

        {marketplaceEnabled && !entry.science_only && <ExternalReferences mineral={entry} />}
      </div>

      {Array.isArray(entry.coordinates) && entry.coordinates.length === 2 && (
        <footer className="px-5 py-3 border-t border-ink-700 text-xs text-stone-500">{tr("坐标")}{Number(entry.coordinates[0]).toFixed(4)}, {Number(entry.coordinates[1]).toFixed(4)}
        </footer>
      )}
    </aside>
  )
}
