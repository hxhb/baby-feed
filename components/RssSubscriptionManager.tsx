'use client'

import { useEffect, useState, type FormEvent } from 'react'
import Link from 'next/link'
import { ArrowLeft, Copy, Loader2, LockKeyhole, Rss } from 'lucide-react'
import { useCopyToast } from '@/components/CopyToast'
import { webFamily } from '@/lib/web-family-client'
import { RSS_DEFAULTS, type RssConfig } from '@/lib/rss-config'

interface Subscription extends RssConfig {
  id: string
  babyId: string
  baby: { name: string }
}
interface Baby { id: string; name: string }

const inputClass = 'mt-1 w-full rounded-lg border border-border-strong bg-white px-3 py-2.5 text-foreground outline-none focus:border-brand-500 focus:ring-2 focus:ring-brand-100'
const buttonClass = 'rounded-lg px-3 py-2 text-sm font-medium transition focus-visible:outline focus-visible:outline-2 focus-visible:outline-brand-500 disabled:opacity-50'

async function requestJson(url: string, init?: RequestInit) {
  const response = await fetch(url, { cache: 'no-store', ...init })
  const data = await response.json().catch(() => null)
  if (!response.ok) throw new Error(data?.error || '请求失败，请重试')
  return data
}

export default function RssSubscriptionManager() {
  const [subscriptions, setSubscriptions] = useState<Subscription[]>([])
  const [babies, setBabies] = useState<Baby[]>([])
  const [loading, setLoading] = useState(true)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const [editingId, setEditingId] = useState<string | null>(null)
  const [babyId, setBabyId] = useState('')
  const [config, setConfig] = useState<RssConfig>({ ...RSS_DEFAULTS, name: '' })
  const [secret, setSecret] = useState<{ id: string; url: string } | null>(null)
  const { copyToClipboard } = useCopyToast()

  useEffect(() => {
    let active = true
    Promise.all([requestJson('/api/rss-subscriptions'), webFamily.listBabies()])
      .then(([items, loadedBabies]) => {
        if (!active) return
        setSubscriptions(items)
        setBabies(loadedBabies)
        setBabyId(loadedBabies[0]?.id || '')
      })
      .catch(reason => { if (active) setError(reason instanceof Error ? reason.message : '加载失败') })
      .finally(() => { if (active) setLoading(false) })
    return () => { active = false }
  }, [])

  function showSecret(item: Subscription & { token: string }) {
    const url = new URL(`/api/rss/feeding/${item.id}`, window.location.origin)
    url.searchParams.set('token', item.token)
    setSecret({ id: item.id, url: url.toString() })
  }

  function resetForm() {
    setEditingId(null)
    setConfig({ ...RSS_DEFAULTS, name: '' })
    setBabyId(babies[0]?.id || '')
  }

  async function copySecret(url: string) {
    try {
      await copyToClipboard(url, '订阅链接已复制')
    } catch {
      setError('自动复制失败，请选中并手动复制完整订阅地址。')
    }
  }

  async function save(event: FormEvent) {
    event.preventDefault()
    if (busy) return
    if (!editingId && secret && !window.confirm('当前订阅链接只显示一次。请确认已保存，再创建新的订阅。')) return
    setBusy(true)
    setError('')
    setNotice('')
    try {
      const item = await requestJson(editingId ? `/api/rss-subscriptions/${editingId}` : '/api/rss-subscriptions', {
        method: editingId ? 'PUT' : 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ ...config, ...(!editingId ? { babyId } : {}) }),
      })
      const { token, ...metadata } = item
      setSubscriptions(current => editingId ? current.map(row => row.id === editingId ? metadata : row) : [metadata, ...current])
      if (!editingId) showSecret({ ...metadata, token })
      setNotice(editingId ? '配置已保存，阅读器下次抓取时生效，无需更换链接。' : '订阅已创建，请保存下方私密链接。')
      resetForm()
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : '保存失败')
    } finally { setBusy(false) }
  }

  async function act(item: Subscription, action: 'toggle' | 'rotate' | 'delete') {
    if (busy) return
    if (action === 'rotate' && !window.confirm('重置后旧订阅链接立即失效，需要在阅读器中替换为新链接。继续重置？')) return
    if (action === 'delete' && !window.confirm(`删除“${item.name}”订阅？删除后订阅链接立即失效。`)) return
    setBusy(true)
    setError('')
    setNotice('')
    try {
      const result = await requestJson(`/api/rss-subscriptions/${item.id}`, {
        method: action === 'delete' ? 'DELETE' : action === 'rotate' ? 'POST' : 'PUT',
        headers: { 'Content-Type': 'application/json' },
        ...(action === 'toggle' ? { body: JSON.stringify({ ...item, active: !item.active }) } : {}),
      })
      const { token, ...metadata } = result
      setSubscriptions(current => action === 'delete' ? current.filter(row => row.id !== item.id) : current.map(row => row.id === item.id ? metadata : row))
      if (action === 'rotate') showSecret({ ...metadata, token })
      else if (secret?.id === item.id && action === 'delete') setSecret(null)
      if (editingId === item.id) resetForm()
      setNotice(action === 'delete' ? '订阅已删除。' : action === 'rotate' ? '密钥已重置，请保存新链接并更新阅读器。' : item.active ? '订阅已停用，链接暂时无法访问。' : '订阅已启用。')
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : '操作失败')
    } finally { setBusy(false) }
  }

  return (
    <div className="mx-auto max-w-3xl space-y-5 p-4 pb-24 sm:p-6">
      <div className="flex items-center gap-3">
        <Link href="/settings" aria-label="返回设置" className="rounded-lg p-2 text-foreground-soft hover:bg-surface-sunken"><ArrowLeft size={22} /></Link>
        <div><h1 className="flex items-center gap-2 text-2xl font-bold text-foreground"><Rss className="text-orange-500" size={24} />宝宝日报 RSS</h1>
          <p className="mt-1 text-sm text-foreground-muted">在阅读器中查看喂养、健康与照护总结</p></div>
      </div>
      <div className="flex gap-3 rounded-2xl border border-orange-100 bg-orange-50 p-4 text-sm text-brand-700">
        <LockKeyhole size={20} className="shrink-0" />
        <div><p className="font-medium">每条订阅均需专用密钥访问</p><p className="mt-1 leading-6">私密链接只在创建或重置时显示一次，持有链接即可读取该宝宝的喂养、健康与照护日报。请妥善保存，并仅添加到信任的阅读器；丢失后可重置密钥。</p></div>
      </div>
      {error && <p role="alert" className="rounded-xl bg-red-50 p-4 text-sm text-red-700">{error}</p>}
      {notice && <p role="status" className="rounded-xl bg-emerald-50 p-4 text-sm text-emerald-800">{notice}</p>}
      {secret && (
        <section className="space-y-3 rounded-2xl border border-amber-200 bg-amber-50 p-4">
          <h2 className="font-bold text-foreground">保存私密订阅链接</h2>
          <p className="text-sm text-amber-900">复制完整地址，在 RSS 阅读器中添加订阅。离开页面后无法再次查看此链接。</p>
          <label htmlFor="rss-secret" className="sr-only">私密订阅地址</label>
          <textarea id="rss-secret" readOnly value={secret.url} rows={3} spellCheck={false} className={`${inputClass} break-all font-mono text-xs`} />
          <div className="flex flex-wrap gap-2">
            <button type="button" onClick={() => copySecret(secret.url)} className={`${buttonClass} flex items-center gap-2 bg-brand-600 text-white hover:bg-brand-700`}><Copy size={16} />复制订阅链接</button>
            <a href={secret.url} target="_blank" rel="noopener noreferrer" className={`${buttonClass} bg-white text-brand-700 hover:bg-orange-50`}>预览日报页面 ↗</a>
            <button type="button" onClick={() => { if (window.confirm('确认已保存链接？关闭后无法再次查看，可通过重置密钥获取新链接。')) setSecret(null) }} className={`${buttonClass} bg-white text-foreground-soft hover:bg-surface-sunken`}>我已保存，隐藏链接</button>
          </div>
        </section>
      )}
      {loading ? <p role="status" className="flex items-center gap-2 py-8 text-foreground-muted"><Loader2 size={18} className="animate-spin" />加载订阅中…</p> : (
        <>
          <form onSubmit={save} className="space-y-4 rounded-2xl bg-white p-4 shadow-sm sm:p-5">
            <h2 className="text-lg font-bold text-foreground">{editingId ? '编辑订阅' : '创建订阅'}</h2>
            {!babies.length && <p className="text-sm text-foreground-soft">请先在<Link href="/settings" className="text-brand-600 underline">设置</Link>中添加宝宝。</p>}
            <fieldset disabled={busy || !babies.length} className="space-y-4 disabled:opacity-60">
              <div className="grid gap-4 sm:grid-cols-2">
                <label className="text-sm font-medium text-foreground-soft">订阅名称<input required maxLength={100} value={config.name} onChange={event => setConfig({ ...config, name: event.target.value })} placeholder="例如：宝宝每日喂养" className={inputClass} /></label>
                <label className="text-sm font-medium text-foreground-soft">宝宝<select required disabled={!!editingId} value={babyId} onChange={event => setBabyId(event.target.value)} className={inputClass}>{babies.map(baby => <option key={baby.id} value={baby.id}>{baby.name}</option>)}</select></label>
                <label className="text-sm font-medium text-foreground-soft">返回日报天数（1–60）<input required type="number" min={1} max={60} step={1} value={config.feedDays} onChange={event => setConfig({ ...config, feedDays: Number(event.target.value) })} className={inputClass} /></label>
                <label className="text-sm font-medium text-foreground-soft">与此前几天对比（1–30）<input required type="number" min={1} max={30} step={1} value={config.compareDays} onChange={event => setConfig({ ...config, compareDays: Number(event.target.value) })} className={inputClass} /></label>
              </div>
              <label className="flex min-h-11 items-center gap-2 text-sm text-foreground-soft"><input type="checkbox" checked={config.includeToday} onChange={event => setConfig({ ...config, includeToday: event.target.checked })} className="h-4 w-4" />包含今天的累计记录（当天尚未结束）</label>
              <label className="flex min-h-11 items-center gap-2 text-sm text-foreground-soft"><input type="checkbox" checked={config.active} onChange={event => setConfig({ ...config, active: event.target.checked })} className="h-4 w-4" />启用订阅</label>
              <p className="text-xs leading-6 text-foreground-muted">按北京时间生成日报。对比窗口为每篇日报之前的完整日期，均值仅统计有记录的天数。修改配置后原链接继续有效，阅读器下次抓取时生效。</p>
              <div className="flex gap-2"><button type="submit" className={`${buttonClass} bg-brand-600 text-white hover:bg-brand-700`}>{busy ? '处理中…' : editingId ? '保存配置' : '创建私密订阅'}</button>{editingId && <button type="button" onClick={resetForm} className={`${buttonClass} bg-surface-sunken text-foreground-soft`}>取消编辑</button>}</div>
            </fieldset>
          </form>
          <section className="space-y-3" aria-label="我的 RSS 订阅">
            <h2 className="text-lg font-bold text-foreground">我的订阅（{subscriptions.length}/20）</h2>
            {!subscriptions.length && <p className="rounded-2xl bg-white p-5 text-sm text-foreground-muted">暂无订阅。创建后可将私密链接添加到 RSS 阅读器。</p>}
            {subscriptions.map(item => (
              <article key={item.id} className="space-y-3 rounded-2xl bg-white p-4 shadow-sm sm:p-5">
                <div className="flex items-start justify-between gap-3"><div className="min-w-0"><h3 className="break-words font-bold text-foreground">{item.name}</h3><p className="mt-1 text-sm text-foreground-muted">{item.baby.name} · {item.feedDays} 天日报 · 对比此前 {item.compareDays} 天{item.includeToday ? ' · 含今天' : ''}</p></div><span className={`shrink-0 rounded-full px-2 py-1 text-xs ${item.active ? 'bg-emerald-50 text-emerald-700' : 'bg-surface-sunken text-foreground-muted'}`}>{item.active ? '已启用' : '已停用'}</span></div>
                <div className="flex flex-wrap gap-2">
                  <button disabled={busy} type="button" className={`${buttonClass} bg-surface-sunken text-foreground-soft hover:bg-surface-deep`} onClick={() => { setEditingId(item.id); setBabyId(item.babyId); setConfig({ name: item.name, feedDays: item.feedDays, compareDays: item.compareDays, includeToday: item.includeToday, active: item.active }); window.scrollTo({ top: 0, behavior: 'smooth' }) }}>编辑配置</button>
                  <button disabled={busy} type="button" onClick={() => act(item, 'toggle')} className={`${buttonClass} bg-surface-sunken text-foreground-soft hover:bg-surface-deep`}>{item.active ? '停用' : '启用'}</button>
                  <button disabled={busy} type="button" onClick={() => act(item, 'rotate')} className={`${buttonClass} bg-amber-50 text-amber-800 hover:bg-amber-100`}>重置密钥</button>
                  <button disabled={busy} type="button" onClick={() => act(item, 'delete')} className={`${buttonClass} text-red-600 hover:bg-red-50`}>删除</button>
                </div>
              </article>
            ))}
          </section>
        </>
      )}
    </div>
  )
}
