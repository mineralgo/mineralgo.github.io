import DiagnosticCenter from './components/DiagnosticCenter.jsx'
import {THEME_MAP} from './data/themes.js'
import {track} from './analytics/runtime.js'
import AnalyticsPrivacy from './components/AnalyticsPrivacy.jsx'
import { t as tr } from './lib/i18n.js'
import { lazy, Suspense, useEffect, useMemo, useState } from 'react'
import { readLanguage, setLanguage, localizeMineral } from './lib/i18n.js'
import { useSiteSettings } from './hooks/useSiteSettings.js'
import AdminPanel from './components/AdminPanel.jsx'
import MapView from './components/MapView.jsx'
import SearchBar from './components/SearchBar.jsx'
import DetailPanel from './components/DetailPanel.jsx'
import CategoryFilter from './components/CategoryFilter.jsx'
import UserMenu from './components/UserMenu.jsx'
import AgentDock from './components/AgentDock.jsx'
import { useAppViewport } from './hooks/useAppViewport.js'
import { retrieve } from './agent/catalog.js'
import { useMinerals } from './hooks/useMinerals.js'
import { useFavorites } from './hooks/useFavorites.jsx'
import { useCart } from './hooks/useCart.js'
import { useListingFavorites } from './hooks/useListingFavorites.js'
import { useAuth } from './hooks/useAuth.jsx'
import {
  getContinents,
  CONTINENT_MAP,
} from './data/continents.js'

const AuthModal = lazy(() => import('./components/AuthModal.jsx'))
const SellModal = lazy(() => import('./components/SellModal.jsx'))
const MyListingsModal = lazy(() => import('./components/MyListingsModal.jsx'))
const CartModal = lazy(() => import('./components/CartModal.jsx'))
const FavoriteListingsModal = lazy(() => import('./components/FavoriteListingsModal.jsx'))
const TimelineModal = lazy(() => import('./components/TimelineModal.jsx'))
const ThemesModal = lazy(() => import('./components/ThemesModal.jsx'))
const UserProfileModal = lazy(() => import('./components/UserProfileModal.jsx'))

export default function App() {
  useAppViewport()
  const [agentOpen, setAgentOpen] = useState(false)
  const [catalogBrowsing,setCatalogBrowsing]=useState(false)
  const [agentIds, setAgentIds] = useState(null)
  const [mapCommand, setMapCommand] = useState(null)
  const [language, setCurrentLanguage] = useState(readLanguage)
  const { minerals: originalMinerals, source } = useMinerals()
  const minerals = useMemo(() => originalMinerals.map(localizeMineral), [originalMinerals, language])
  const site = useSiteSettings()
  const { marketplaceEnabled } = site
  const [adminOpen, setAdminOpen] = useState(false)

  function switchLanguage() {
    const next = language === 'en' ? 'zh-CN' : 'en'
    setLanguage(next)
    setCurrentLanguage(next)
  }
  const { favoriteIds, toggle } = useFavorites()
  const { cartIds, count: cartCount, toggle: toggleCart, clear: clearCart } = useCart(marketplaceEnabled)
  const {
    favoriteListingIds,
    toggle: toggleListingFavorite,
  } = useListingFavorites(marketplaceEnabled)
  const { user } = useAuth()

  const [query, setQuery] = useState('')
  const [category, setCategory] = useState('all')
  const [selectedId, setSelectedId] = useState(null)
  const [selectionSource,setSelectionSource]=useState('other')
  const [detailExpanded, setDetailExpanded] = useState(false)
  const [selectedContinent, setSelectedContinent] = useState(null)
  const [authOpen, setAuthOpen] = useState(false)
  const [sellOpen, setSellOpen] = useState(false)
  const [myListingsOpen, setMyListingsOpen] = useState(false)
  const [favListingsOpen, setFavListingsOpen] = useState(false)
  const [cartOpen, setCartOpen] = useState(false)
  const [timelineOpen, setTimelineOpen] = useState(false)
  const [themesOpen, setThemesOpen] = useState(false)
  const [themeFilter,setThemeFilter]=useState(null)
  const [themeOrigin,setThemeOrigin]=useState(null)
  const [detailScrollRestore,setDetailScrollRestore]=useState(null)
  const [profileUserId, setProfileUserId] = useState(null)
  const [listingsRefreshKey, setListingsRefreshKey] = useState(0)

  // 类别计数（用于 CategoryFilter）
  const counts = useMemo(() => {
    const acc = {}
    minerals.forEach((m) => {
      const k = m.category || 'other'
      acc[k] = (acc[k] || 0) + 1
    })
    return acc
  }, [minerals])

  // 大洲计数（用于入口徽章）。横跨多洲的矿物在每个所属大洲各计一次。
  const continentCounts = useMemo(() => {
    const acc = {}
    minerals.forEach((m) => {
      getContinents(m.coordinates, m.continent).forEach((cid) => {
        acc[cid] = (acc[cid] || 0) + 1
      })
    })
    return acc
  }, [minerals])

  // 横跨大洲的矿物数量（信息提示用）
  const borderCount = useMemo(
    () => minerals.filter((m) => getContinents(m.coordinates, m.continent).length > 1).length,
    [minerals],
  )

  const hasFilter = !!query.trim() || category !== 'all' || !!agentIds
  // 世界视图 = 没选大洲、没搜、没分类筛选。其他情况都是「展开看点」。
  const viewMode =
    !selectedContinent && !hasFilter ? 'world' : 'continent'

  const filtered = useMemo(() => {
    if (viewMode === 'world') return []
    const q = query.trim().toLowerCase()
    return minerals.filter((m) => {
      if (agentIds) return agentIds.includes(m.id)
      // 大洲过滤（只在选中大洲、且没用搜索 / 分类时启用，否则全局搜）
      if (selectedContinent && !hasFilter) {
        if (!getContinents(m.coordinates, m.continent).includes(selectedContinent))
          return false
      }
      if (category === 'favorites') {
        if (!favoriteIds.has(m.id)) return false
      } else if (category !== 'all' && (m.category || 'other') !== category) {
        return false
      }
      if (!q) return true
      return (
        m.name.toLowerCase().includes(q) ||
        m.name_en?.toLowerCase().includes(q) ||
        m.region.toLowerCase().includes(q) ||
        m.name_zh?.toLowerCase().includes(q) ||
        m.region_zh?.toLowerCase().includes(q) ||
        m.region_en?.toLowerCase().includes(q) ||
        m.mineral_type?.toLowerCase().includes(q)
      )
    })
  }, [
    viewMode,
    query,
    category,
    minerals,
    favoriteIds,
    selectedContinent,
    hasFilter,
    agentIds,
  ])

  useEffect(()=>{if(!query.trim())return;const timer=setTimeout(()=>track('search',{length_bucket:query.trim().length<=5?'1-5':query.trim().length<=20?'6-20':'21+',result_count:Math.min(filtered.length,10000)}),600);return()=>clearTimeout(timer)},[query,filtered.length])
  useEffect(()=>{if(selectedId)track('mineral_view',{mineral_id:selectedId,source:selectionSource})},[selectedId,selectionSource])
  const selected = minerals.find((m) => m.id === selectedId) || null

  function handlePickContinent(id) {
    track('map_explore',{action:'continent',count:Math.min(continentCounts[id]||0,10000)})
    setAgentIds(null)
    setSelectedContinent(id)
    setSelectedId(null)
    setQuery('')
    setCategory('all')
  }

  function handleReturnToWorld() {
    setAgentIds(null)
    setSelectedContinent(null)
    setSelectedId(null)
    setQuery('')
    setCategory('all')
  }

  // 从时间线 / 用户主页里点矿物：确保它一定出现在地图上。
  // 清掉搜索 / 分类筛选，并切到它所属大洲——否则在别的大洲 / 筛选态下
  // 这颗矿物不在 entries 里，标记不渲染、FlyTo 也不触发（空地图 bug）。
  function focusMineral(id,source='other',preserveTheme=false) {
    if(!preserveTheme)setThemeOrigin(null)
    setDetailScrollRestore(null)
    setSelectionSource(source)
    const m = minerals.find((x) => x.id === id)
    setSelectedId(id)
    setDetailExpanded(false)
    if (!m) return
    setAgentIds(null)
    setAgentOpen(false)
    if (query) setQuery('')
    if (category !== 'all') setCategory('all')
    const cs = getContinents(m.coordinates, m.continent)
    if (cs[0]) setSelectedContinent(cs[0])
  }

  function openDetailTheme(key){
    if(!selected||!THEME_MAP[key])return
    setThemeOrigin({id:selectedId,expanded:detailExpanded,continent:selectedContinent,query,category,agentIds,scrollTop:document.querySelector('.detail-scroll')?.scrollTop||0})
    setThemeFilter(key);setThemesOpen(true)
  }
  function returnToThemeOrigin(){
    if(!themeOrigin)return
    setSelectedId(themeOrigin.id);setDetailExpanded(themeOrigin.expanded);setSelectedContinent(themeOrigin.continent)
    setQuery(themeOrigin.query);setCategory(themeOrigin.category);setAgentIds(themeOrigin.agentIds)
    setDetailScrollRestore({id:themeOrigin.id,top:themeOrigin.scrollTop,token:Date.now()})
    setAgentOpen(false);setThemesOpen(false);setThemeOrigin(null)
  }

  const currentContinent = selectedContinent
    ? CONTINENT_MAP[selectedContinent]
    : null

  return (
    <div className="atlas-app h-full w-full flex flex-col bg-ink-950 text-stone-200">
      <header className="atlas-header px-3 py-4 border-b border-ink-700 flex flex-wrap items-center gap-2 sm:px-6 sm:gap-6 bg-ink-900/80 backdrop-blur z-[1000]">
        <div className="flex flex-col">
          <h1 className="text-xl tracking-wide text-amber-glow font-serif">{tr("矿游")}</h1>
          <p className="text-xs text-stone-500 tracking-widest" lang={language === 'en' ? 'zh-CN' : 'en'}>{language === 'en' ? '矿游' : 'MineralGo'}</p>
        </div>
        <div className="order-last w-full min-w-0 sm:order-none sm:w-auto sm:flex-1 sm:max-w-xl">
          <SearchBar
            value={query}
            onChange={value => {setCatalogBrowsing(false);setAgentIds(null);setQuery(value)}}
            results={filtered}
            onSelect={id=>{setCatalogBrowsing(false);focusMineral(id,'search')}}
            visibleResults={query.trim().length > 0||catalogBrowsing}
            browseOpen={catalogBrowsing} onCloseBrowse={()=>setCatalogBrowsing(false)} closeBrowseLabel={language==='en'?'Close catalog':'收起图鉴'}
          />
        </div>
        <div className="text-xs text-stone-500 hidden sm:block">
          {viewMode === 'world'
            ? tr("{0} 条 · 选一片大洲{1}", [minerals.length, borderCount > 0 ? tr("（{0} 条跨边界两边都出现）", [borderCount]) : ''])
            : `${filtered.length} / ${minerals.length}`}
          <span className="ml-1 text-stone-600">{source === 'supabase' ? tr("· 云端") : tr("· 本地")}</span>
        </div>
        <button
          onClick={() => {track('myth_view',{source:'timeline'});setTimelineOpen(true)}}
          className="text-stone-300 hover:text-amber-glow transition-colors"
          aria-label={tr("时间线")}
          title={tr("矿物时间线")}
        >
          <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6">
            <path d="M3 12h18" strokeLinecap="round" />
            <circle cx="6" cy="12" r="1.5" />
            <circle cx="12" cy="12" r="1.5" />
            <circle cx="18" cy="12" r="1.5" />
          </svg>
        </button>
        <button
          onClick={() => {track('myth_view',{source:'themes'});setThemeFilter(null);setThemeOrigin(null);setThemesOpen(true)}}
          className="text-stone-300 hover:text-amber-glow transition-colors"
          aria-label={tr("意象浏览")}
          title={tr("按神话意象浏览")}
        >
          <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6">
            <circle cx="12" cy="12" r="9" />
            <path d="M3 12h18M12 3a14 14 0 010 18M12 3a14 14 0 000 18" strokeLinecap="round" />
          </svg>
        </button>
        <button type="button" onClick={switchLanguage} lang={language === 'en' ? 'zh-CN' : 'en'} className="shrink-0 rounded-full border border-ink-700 px-3 py-1.5 text-sm text-stone-200 hover:text-amber-glow" aria-label={language === 'en' ? tr("切换到中文") : 'Switch to English'}>
          {language === 'en' ? String.fromCharCode(20013, 25991) : 'English'}
        </button>
        {site.isAdmin && (
          <button onClick={() => setAdminOpen(true)} className="rounded-full border border-ink-700 px-3 py-1.5 text-sm text-amber-glow">{tr("管理")}</button>
        )}
        <>{site.isAdmin && <a href="#/admin/billing" className="text-xs text-stone-300 hover:text-amber-glow">{language==='en'?'AI billing':'自动账本'}</a>}</>
        {site.isAdmin && <a href="#/admin/support" className="text-xs text-stone-300 hover:text-amber-glow">{language==='en'?'Agent support':'Agent诊断后台'}</a>}
        {site.isAdmin && <a href="#/admin/analytics" className="text-xs text-stone-300 hover:text-amber-glow">{language==='en'?'Analytics':'数据后台'}</a>}
        <AnalyticsPrivacy language={language}/>
        <UserMenu
          marketplaceEnabled={marketplaceEnabled}
          onSignInClick={() => setAuthOpen(true)}
          onMyListingsClick={() => setMyListingsOpen(true)}
          onFavoriteListingsClick={() => setFavListingsOpen(true)}
          onMyProfileClick={() => user && setProfileUserId(user.id)}
        />
        {user && marketplaceEnabled && (
          <button
            onClick={() => setCartOpen(true)}
            className="relative text-stone-300 hover:text-amber-glow transition-colors"
            aria-label={tr("购物车")}
          >
            <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6">
              <path d="M3 3h2l.6 3M7 13h10l3-8H6" strokeLinecap="round" strokeLinejoin="round" />
              <circle cx="9" cy="20" r="1.4" />
              <circle cx="17" cy="20" r="1.4" />
              <path d="M7 13l-1.4-7" strokeLinecap="round" />
            </svg>
            {cartCount > 0 && (
              <span className="absolute -top-1.5 -right-2 bg-amber-glow text-ink-950 text-[10px] font-medium rounded-full px-1.5 min-w-[18px] h-[18px] flex items-center justify-center">
                {cartCount}
              </span>
            )}
          </button>
        )}
        {user && marketplaceEnabled && (
          <button
            onClick={() => setSellOpen(true)}
            className="hidden sm:inline text-xs px-3 py-1.5 rounded-full bg-amber-glow/15 text-amber-glow border border-amber-glow/40 hover:bg-amber-glow/25 transition-colors"
          >{tr("+ 挂一件")}</button>
        )}
      </header>

      {viewMode !== 'world' && (
        <CategoryFilter
          active={category}
          onChange={value => {track('filter',{kind:value==='favorites'?'favorites':'category'});setAgentIds(null);setCategory(value)}}
          counts={counts}
          showFavorites={!!user}
          favoritesCount={favoriteIds.size}
        />
      )}

      {site.isAdmin && site.preview && <div className="bg-amber-glow/10 px-4 py-2 text-sm text-amber-glow">{tr("管理员草稿预览")}<button onClick={() => site.setPreview(false)} className="ml-4 underline">{tr("退出预览")}</button></div>}
      <DiagnosticCenter records={originalMinerals} language={language}/>
      <main className="min-h-0 flex-1 relative">
        <MapView
          entries={filtered}
          detailExpanded={detailExpanded}
          mapCommand={mapCommand}
          language={language}
          selectedId={selectedId}
          onSelect={id => {setThemeOrigin(null);setDetailScrollRestore(null);setSelectionSource('map');setAgentOpen(false);setDetailExpanded(false);setSelectedId(id)}}
          favoriteIds={favoriteIds}
          viewMode={viewMode}
          selectedContinent={selectedContinent}
          continentCounts={continentCounts}
          onPickContinent={handlePickContinent}
        />

        {viewMode !== 'world' && (
          <button
            onClick={handleReturnToWorld}
            className="atlas-back absolute top-4 z-[1000] flex items-center gap-2 px-3 py-2 rounded-full bg-ink-900/85 border border-ink-700 backdrop-blur text-stone-200 hover:bg-ink-800 transition-colors shadow-lg"
          >
            <span className="text-sm">←</span>
            <span className="text-xs tracking-wide">
              {currentContinent ? tr("{0} · 返回大洲", [tr(currentContinent.label_zh)]) : tr("返回大洲")}
            </span>
          </button>
        )}

        <DetailPanel
          onThemeClick={openDetailTheme}
          scrollRestore={detailScrollRestore}
          themeContext={themeOrigin&&selectedId!==themeOrigin.id?themeFilter:null}
          onReturnToOrigin={returnToThemeOrigin}
          onReturnToTheme={()=>setThemesOpen(true)}
          entry={selected}
          expanded={detailExpanded}
          onToggleExpanded={() => setDetailExpanded(value => !value)}
          marketplaceEnabled={marketplaceEnabled}
          onClose={() => setSelectedId(null)}
          favorited={selected ? favoriteIds.has(selected.id) : false}
          onToggleFavorite={toggle}
          onRequireAuth={() => setAuthOpen(true)}
          canSell={!!user && marketplaceEnabled}
          onSellClick={() => setSellOpen(true)}
          listingsRefreshKey={listingsRefreshKey}
          cartIds={cartIds}
          onToggleCart={toggleCart}
          favoriteListingIds={favoriteListingIds}
          onToggleListingFavorite={toggleListingFavorite}
          canCart={!!user && marketplaceEnabled}
          onOpenSeller={(sid) => setProfileUserId(sid)}
        />
      </main>

      <AgentDock language={language} records={originalMinerals} remoteEnabled={!!user} open={agentOpen} onOpenChange={value => {setAgentOpen(value);if(value)setSelectedId(null)}} toolContext={{
        records:originalMinerals, user, favoriteIds, toggleFavorite:toggle,
        browseCatalog:()=>{setCatalogBrowsing(true);setSelectedId(null);setQuery('');setCategory('all');setSelectedContinent(null);setAgentIds(originalMinerals.map(m=>m.id));setAgentOpen(false)},
        search:text => retrieve(originalMinerals,text),
        openMineral:id=>focusMineral(id,'agent'),
        showOnMap:ids => {track('map_explore',{action:'agent',count:Math.min(ids.length,10000)});setSelectedId(null);setSelectedContinent(null);setQuery('');setCategory('all');setAgentIds(ids);setMapCommand({ids,nonce:Date.now()})},
      }} />

      {adminOpen && <AdminPanel site={site} onClose={() => setAdminOpen(false)} />}

      {authOpen && (
        <Suspense fallback={null}>
          <AuthModal open onClose={() => setAuthOpen(false)} />
        </Suspense>
      )}

      {marketplaceEnabled && sellOpen && (
        <Suspense fallback={null}>
          <SellModal
            open
            onClose={() => setSellOpen(false)}
            minerals={minerals.filter(item => !item.science_only)}
            defaultMineralId={selected?.science_only ? null : selectedId}
            onPublished={() => setListingsRefreshKey((k) => k + 1)}
          />
        </Suspense>
      )}

      {marketplaceEnabled && myListingsOpen && (
        <Suspense fallback={null}>
          <MyListingsModal
            open
            onClose={() => {
              setMyListingsOpen(false)
              setListingsRefreshKey((k) => k + 1)
            }}
          />
        </Suspense>
      )}

      {marketplaceEnabled && cartOpen && (
        <Suspense fallback={null}>
          <CartModal
            open
            onClose={() => setCartOpen(false)}
            cartIds={cartIds}
            onRemove={(id) => toggleCart(id)}
            onClear={clearCart}
            onOpenSeller={(sid) => setProfileUserId(sid)}
          />
        </Suspense>
      )}

      {marketplaceEnabled && favListingsOpen && (
        <Suspense fallback={null}>
          <FavoriteListingsModal
            open
            onClose={() => setFavListingsOpen(false)}
            favoriteListingIds={favoriteListingIds}
            onToggleFavorite={toggleListingFavorite}
            cartIds={cartIds}
            onToggleCart={toggleCart}
            canCart={!!user && marketplaceEnabled}
            onOpenSeller={(sid) => setProfileUserId(sid)}
          />
        </Suspense>
      )}

      {timelineOpen && (
        <Suspense fallback={null}>
          <TimelineModal
            open
            onClose={() => setTimelineOpen(false)}
            minerals={minerals}
            onSelectMineral={focusMineral}
          />
        </Suspense>
      )}

      {themesOpen && (
        <Suspense fallback={null}>
          <ThemesModal
            themeKey={themeFilter}
            onReturnToOrigin={themeOrigin?returnToThemeOrigin:undefined}
            open
            onClose={() => setThemesOpen(false)}
            minerals={minerals}
            onSelectMineral={id=>focusMineral(id,'other',true)}
          />
        </Suspense>
      )}

      {marketplaceEnabled && profileUserId && (
        <Suspense fallback={null}>
          <UserProfileModal
            open
            onClose={() => setProfileUserId(null)}
            userId={profileUserId}
            minerals={minerals}
            onSelectMineral={focusMineral}
            cartIds={cartIds}
            onToggleCart={toggleCart}
            favoriteListingIds={favoriteListingIds}
            onToggleListingFavorite={toggleListingFavorite}
            canCart={!!user && marketplaceEnabled}
          />
        </Suspense>
      )}
    </div>
  )
}
