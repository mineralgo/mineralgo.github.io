import { useCallback, useEffect, useState } from 'react'
import { supabase } from '../lib/supabase.js'
import { useAuth } from './useAuth.jsx'

export function useSiteSettings() {
  const { user } = useAuth()
  const [settings, setSettings] = useState(null)
  const [adminId, setAdminId] = useState(null)
  const [preview, setPreview] = useState(false)
  const [error, setError] = useState(null)
  const [saving, setSaving] = useState(false)
  const isAdmin = !!user && adminId === user.id

  useEffect(() => {
    let active = true
    setAdminId(null)
    setPreview(false)
    async function refresh() {
      const [{ data, error: readError }, admin] = await Promise.all([
        supabase.from('atlas_settings').select('*').eq('id', true).single(),
        user ? supabase.rpc('is_atlas_admin') : Promise.resolve({ data: false }),
      ])
      if (!active) return
      setSettings(current => {
        if (readError) return null
        return current && current.version > data.version ? current : data
      })
      setAdminId(admin.data === true ? user?.id : null)
      setError(readError ? '管理员设置尚未启用，请完成数据库初始化。' : null)
    }
    refresh().catch(() => { if (active) setError('设置加载失败，请稍后重试。') })
    const timer = setInterval(() => { refresh().catch(() => {}) }, 30000)
    function onFocus() { refresh().catch(() => {}) }
    window.addEventListener('focus', onFocus)
    return () => {
      active = false
      clearInterval(timer)
      window.removeEventListener('focus', onFocus)
    }
  }, [user?.id])

  const save = useCallback(async (enabled, publish) => {
    if (!isAdmin || !settings || saving) return false
    setSaving(true)
    setError(null)
    try {
      const { data, error: saveError } = await supabase.rpc('save_atlas_marketplace', {
        p_enabled: enabled,
        p_publish: publish,
        p_expected_version: settings.version,
      })
      if (saveError) throw saveError
      setSettings(current => current && current.version > data.version ? current : data)
      return true
    } catch (err) {
      setError(err.message || '保存失败，请刷新后重试。')
      return false
    } finally {
      setSaving(false)
    }
  }, [isAdmin, settings, saving])

  return {
    settings, isAdmin, preview, setPreview, save, saving, error,
    marketplaceEnabled: isAdmin && preview ? !!settings?.draft_marketplace : !!settings?.published_marketplace,
  }
}
