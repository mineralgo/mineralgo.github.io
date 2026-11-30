import { t as tr } from '../lib/i18n.js'
import { t } from '../lib/i18n.js'
import { useEffect, useState } from 'react'

export default function AdminPanel({ site, onClose }) {
  const { settings, isAdmin, save, saving, error, preview, setPreview } = site
  const [enabled, setEnabled] = useState(!!settings?.draft_marketplace)
  const [message, setMessage] = useState('')
  useEffect(() => {
    setEnabled(!!settings?.draft_marketplace)
  }, [settings?.version])
  useEffect(() => {
    function onKey(event) { if (event.key === 'Escape') onClose() }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [onClose])

  async function handleSave(publish) {
    setMessage('')
    if (await save(enabled, publish)) {
      setMessage(publish ? t(tr("已发布，全站访客将使用这项设置。")) : t(tr("草稿已保存，可以预览或稍后发布。")))
    }
  }

  return (
    <div className="fixed inset-0 z-[2500] flex items-center justify-center bg-black/70 p-4" onClick={onClose}>
      <section role="dialog" aria-modal="true" aria-labelledby="admin-heading" className="w-full max-w-lg rounded-lg border border-ink-700 bg-ink-900 p-6 text-stone-200 shadow-xl" onClick={event => event.stopPropagation()}>
        <div className="flex items-center justify-between gap-4">
          <h2 id="admin-heading" className="text-xl text-amber-glow">{t(tr("功能管理"))}</h2>
          <button onClick={onClose} aria-label={t(tr("关闭"))}>×</button>
        </div>
        {error && <p role="alert" className="mt-4 text-sm text-rose-300">{error}</p>}
        {isAdmin && settings && (
          <>
            <div className="my-5 space-y-3 rounded-md border border-ink-700 p-4">
              <h3 className="text-lg">{t(tr("购买与市集"))}</h3>
              <p className="text-sm text-stone-400">{t(tr("商品、购物车、卖家联系与发布功能。"))}</p>
              <p className="text-sm">{t(tr("线上状态"))}{settings.published_marketplace ? t(tr("已上架")) : t(tr("已下架"))}</p>
              <label className="flex items-center gap-3">
                <input type="checkbox" checked={enabled} disabled={saving} onChange={event => { setEnabled(event.target.checked); setMessage('') }} />{t(tr("草稿中启用购买与市集"))}</label>
            </div>
            <div className="flex flex-wrap gap-3">
              <button disabled={saving} onClick={() => handleSave(false)} className="rounded-md border border-ink-700 px-4 py-2 disabled:opacity-50">{t(tr("保存草稿"))}</button>
              <button disabled={saving} onClick={() => handleSave(true)} className="rounded-md bg-amber-glow px-4 py-2 text-ink-950 disabled:opacity-50">{saving ? t(tr("保存中…")) : t(tr("发布到网站"))}</button>
            </div>
            <label className="mt-5 flex items-center gap-3 text-sm">
              <input type="checkbox" checked={preview} onChange={event => setPreview(event.target.checked)} />{t(tr("在当前页面预览已保存的草稿"))}</label>
            <p className="mt-3 text-sm text-stone-400">{t(tr("发布后其他已打开的页面会在约 30 秒内更新。"))}</p>
            {message && <p role="status" className="mt-3 text-sm text-emerald-300">{message}</p>}
          </>
        )}
      </section>
    </div>
  )
}
