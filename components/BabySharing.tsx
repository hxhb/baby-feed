'use client'

import { useCallback, useEffect, useState } from 'react'
import { Check, Copy, Link2, Loader2, Trash2, UserPlus, Users } from 'lucide-react'
import { useCopyToast } from '@/components/CopyToast'

export interface ShareBaby {
  id: string
  name: string
  role?: string
  memberCount?: number
}

interface MemberRow {
  id: string
  userId: string
  name: string
  email: string | null
  role: string
  relationLabel: string | null
  createdAt: string
  isMe: boolean
}

interface InviteRow {
  id: string
  code: string
  role: string
  expiresAt: string | null
  maxUses: number
  usedCount: number
  createdAt: string
}

const ROLE_LABELS: Record<string, string> = {
  OWNER: '所有者',
  EDITOR: '可记录',
  VIEWER: '只读',
}

interface Props {
  babies: ShareBaby[]
  onChanged?: () => void
}

export default function BabySharing({ babies, onChanged }: Props) {
  const [selectedId, setSelectedId] = useState<string>(babies[0]?.id ?? '')
  const [members, setMembers] = useState<MemberRow[]>([])
  const [invites, setInvites] = useState<InviteRow[]>([])
  const [myRole, setMyRole] = useState<string>('VIEWER')
  const [loading, setLoading] = useState(false)
  const [busy, setBusy] = useState(false)
  const [message, setMessage] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [joinCode, setJoinCode] = useState('')
  const [inviteRole, setInviteRole] = useState<'EDITOR' | 'VIEWER'>('EDITOR')
  const { copyToClipboard } = useCopyToast()

  useEffect(() => {
    if (!selectedId && babies[0]) setSelectedId(babies[0].id)
    if (selectedId && !babies.some(baby => baby.id === selectedId)) {
      setSelectedId(babies[0]?.id ?? '')
    }
  }, [babies, selectedId])

  const load = useCallback(async () => {
    if (!selectedId) return
    setLoading(true)
    setError(null)
    try {
      const response = await fetch(`/api/babies/${selectedId}/members`)
      const data = await response.json().catch(() => null)
      if (!response.ok) throw new Error(data?.error || '加载失败')
      setMembers(Array.isArray(data?.members) ? data.members : [])
      setInvites(Array.isArray(data?.invites) ? data.invites : [])
      setMyRole(typeof data?.role === 'string' ? data.role : 'VIEWER')
    } catch (loadError) {
      setError(loadError instanceof Error ? loadError.message : '加载失败')
    } finally {
      setLoading(false)
    }
  }, [selectedId])

  useEffect(() => {
    void load()
  }, [load])

  const runAction = async (action: () => Promise<string | void>) => {
    if (busy) return
    setBusy(true)
    setError(null)
    setMessage(null)
    try {
      const result = await action()
      if (typeof result === 'string') setMessage(result)
    } catch (actionError) {
      setError(actionError instanceof Error ? actionError.message : '操作失败')
    } finally {
      setBusy(false)
    }
  }

  const createInvite = () => runAction(async () => {
    const response = await fetch(`/api/babies/${selectedId}/invites`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ role: inviteRole }),
    })
    const data = await response.json().catch(() => null)
    if (!response.ok) throw new Error(data?.error || '创建邀请码失败')
    await load()
    return `${ROLE_LABELS[inviteRole] ?? inviteRole}邀请码已生成，有效期 7 天`
  })

  const revokeInvite = (inviteId: string) => runAction(async () => {
    const response = await fetch(`/api/babies/${selectedId}/invites/${inviteId}`, { method: 'DELETE' })
    const data = await response.json().catch(() => null)
    if (!response.ok) throw new Error(data?.error || '撤销失败')
    await load()
    return '邀请码已失效'
  })

  const removeMember = (userId: string, isMe: boolean) => {
    const text = isMe ? '确定退出这个宝宝的共享吗？' : '确定移除这位家庭成员吗？'
    if (!confirm(text)) return
    const targetBabyId = selectedId
    void runAction(async () => {
      const response = await fetch(`/api/babies/${targetBabyId}/members/${userId}`, { method: 'DELETE' })
      const data = await response.json().catch(() => null)
      if (!response.ok) throw new Error(data?.error || '操作失败')
      if (isMe) {
        setMembers([])
        setInvites([])
        window.dispatchEvent(new CustomEvent('baby-feed:access-revoked', { detail: { babyId: targetBabyId, status: 403 } }))
        window.dispatchEvent(new CustomEvent('baby-feed:records-updated'))
        onChanged?.()
        return '已退出共享'
      }
      await load()
      return '成员已移除'
    })
  }

  const changeRole = (userId: string, role: string) => {
    const member = members.find(m => m.userId === userId)
    if (member?.isMe && member.role === 'OWNER' && role !== 'OWNER') {
      if (!confirm('降低自己的角色后将失去管理成员和邀请码的权限，确定继续吗？')) return
    }
    void runAction(async () => {
      const response = await fetch(`/api/babies/${selectedId}/members/${userId}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ role }),
      })
      const data = await response.json().catch(() => null)
      if (!response.ok) throw new Error(data?.error || '修改失败')
      await load()
      onChanged?.()
      return '角色已更新'
    })
  }

  const acceptInvite = () => runAction(async () => {
    const code = joinCode.trim().toLowerCase()
    if (!code) throw new Error('请输入邀请码')
    const response = await fetch('/api/baby-invites/accept', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ code }),
    })
    const data = await response.json().catch(() => null)
    if (!response.ok) throw new Error(data?.error || '加入失败')
    setJoinCode('')
    onChanged?.()
    return data?.alreadyMember ? '你已经是该宝宝的成员' : `已加入「${data?.name ?? '宝宝'}」`
  })

  const isOwner = myRole === 'OWNER'

  return (
    <div className="rounded-xl border border-border-strong bg-surface-muted p-4 shadow-card">
      <div className="flex items-center gap-2">
        <Users size={18} className="text-brand-600" />
        <h3 className="text-sm font-semibold text-foreground">家庭共享</h3>
      </div>
      <p className="mt-1 text-[11px] text-foreground-muted">
        邀请家人共同记录同一个宝宝。所有者可管理成员与邀请码，其他成员按角色读写记录。
      </p>

      {babies.length === 0 ? (
        <p className="mt-3 text-xs text-foreground-muted">先添加宝宝，才能邀请家人一起记录。</p>
      ) : (
        <>
          {babies.length > 1 && (
            <div className="mt-3 flex flex-wrap gap-1.5">
              {babies.map(baby => (
                <button
                  key={baby.id}
                  type="button"
                  onClick={() => setSelectedId(baby.id)}
                  className={`rounded-full px-2.5 py-1 text-xs font-medium transition ${selectedId === baby.id ? 'bg-brand-600 text-white' : 'bg-white text-foreground-soft hover:bg-surface-sunken'}`}
                >
                  {baby.name}
                </button>
              ))}
            </div>
          )}

          {error && (
            <div role="alert" className="mt-3 rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-700">
              {error}
            </div>
          )}
          {message && (
            <div className="mt-3 rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-2 text-xs text-emerald-700">
              {message}
            </div>
          )}

          <div className="mt-3 space-y-1.5">
            {loading ? (
              <div className="flex items-center gap-2 py-2 text-xs text-foreground-muted">
                <Loader2 size={14} className="animate-spin" /> 加载成员…
              </div>
            ) : (
              members.map(member => (
                <div key={member.id} className="flex items-center gap-2 rounded-lg bg-white px-2.5 py-2">
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-xs font-semibold text-foreground">
                      {member.name}
                      {member.isMe && <span className="ml-1 text-[10px] text-foreground-muted">(我)</span>}
                    </p>
                    <p className="truncate text-[10px] text-foreground-muted">
                      {member.relationLabel ? `${member.relationLabel} · ` : ''}
                      {ROLE_LABELS[member.role] ?? member.role}
                    </p>
                  </div>
                  {isOwner && (
                    <select
                      value={member.role}
                      onChange={event => void changeRole(member.userId, event.target.value)}
                      disabled={busy}
                      className="rounded-md border border-border-strong bg-white px-1.5 py-1 text-[11px] text-foreground-soft"
                      aria-label="修改成员角色"
                    >
                      <option value="OWNER">所有者</option>
                      <option value="EDITOR">可记录</option>
                      <option value="VIEWER">只读</option>
                    </select>
                  )}
                  {(isOwner || member.isMe) && (
                    <button
                      type="button"
                      onClick={() => removeMember(member.userId, member.isMe)}
                      disabled={busy}
                      className="rounded-md p-1.5 text-foreground-muted transition hover:bg-red-50 hover:text-red-600"
                      aria-label={member.isMe ? '退出共享' : '移除成员'}
                    >
                      <Trash2 size={13} />
                    </button>
                  )}
                </div>
              ))
            )}
          </div>

          {isOwner && (
            <div className="mt-3 space-y-2">
              <div className="flex flex-wrap items-center gap-2">
                <select
                  value={inviteRole}
                  onChange={event => setInviteRole(event.target.value as 'EDITOR' | 'VIEWER')}
                  disabled={busy}
                  aria-label="邀请码权限"
                  className="rounded-lg border border-border-strong bg-white px-2.5 py-1.5 text-xs text-foreground-soft"
                >
                  <option value="EDITOR">可记录</option>
                  <option value="VIEWER">只读</option>
                </select>
                <button
                  type="button"
                  onClick={() => void createInvite()}
                  disabled={busy || !selectedId}
                  className="mobile-touch-target inline-flex items-center gap-1.5 rounded-lg bg-brand-600 px-3 py-1.5 text-xs font-semibold text-white transition hover:bg-brand-700 disabled:opacity-50"
                >
                  <UserPlus size={13} /> 生成邀请码
                </button>
              </div>

              {invites.length > 0 && (
                <div className="space-y-1.5">
                  {invites.map(invite => (
                    <div key={invite.id} className="flex items-center gap-2 rounded-lg bg-white px-2.5 py-1.5">
                      <code className="flex-1 truncate font-mono text-xs text-foreground">{invite.code}</code>
                      <span className="shrink-0 rounded-full bg-surface-muted px-1.5 py-0.5 text-[10px] font-medium text-foreground-muted">
                        {ROLE_LABELS[invite.role] ?? invite.role}
                      </span>
                      <button
                        type="button"
                        onClick={() => void copyToClipboard(invite.code, '邀请码已复制')}
                        className="rounded-md p-1 text-foreground-muted transition hover:bg-surface-sunken"
                        aria-label="复制邀请码"
                      >
                        <Copy size={13} />
                      </button>
                      <button
                        type="button"
                        onClick={() => void revokeInvite(invite.id)}
                        disabled={busy}
                        className="rounded-md p-1 text-foreground-muted transition hover:bg-red-50 hover:text-red-600"
                        aria-label="撤销邀请码"
                      >
                        <Trash2 size={13} />
                      </button>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}
        </>
      )}

      <div className="mt-4 border-t border-border-strong pt-3">
        <label htmlFor="baby-invite-code" className="flex items-center gap-1.5 text-xs font-semibold text-foreground">
          <Link2 size={13} /> 使用邀请码加入
        </label>
        <div className="mt-1.5 flex gap-2">
          <input
            id="baby-invite-code"
            value={joinCode}
            onChange={event => setJoinCode(event.target.value)}
            placeholder="输入 12 位邀请码"
            className="min-w-0 flex-1 rounded-lg border border-border-strong bg-white px-2.5 py-1.5 text-xs text-foreground placeholder:text-foreground-subtle focus:border-brand-400 focus:outline-none"
          />
          <button
            type="button"
            onClick={() => void acceptInvite()}
            disabled={busy || !joinCode.trim()}
            className="inline-flex items-center gap-1 rounded-lg bg-orange-50 px-3 py-1.5 text-xs font-semibold text-brand-700 transition hover:bg-orange-100 disabled:opacity-50"
          >
            {busy ? <Loader2 size={13} className="animate-spin" /> : <Check size={13} />}
            加入
          </button>
        </div>
      </div>
    </div>
  )
}

