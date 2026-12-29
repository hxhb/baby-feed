'use client'

import type { ReactNode } from 'react'
import { usePageBabyContext } from './PageBabyContext'

export default function BabyAccessBoundary({ babyId, children }: { babyId: string | null; children: ReactNode }) {
  const denied = usePageBabyContext(babyId)
  if (!denied) return children
  const login = denied === 'session'
  return <section className="mx-auto max-w-md space-y-3 px-4 py-12 text-center" role="alert">
    <h1 className="text-lg font-semibold">{login ? '登录已过期' : '当前无法访问这个宝宝'}</h1>
    <p className="text-sm text-foreground-muted">{login ? '请重新登录后查看家庭记录。' : '宝宝可能已被删除，或家庭访问权限已变更。'}</p>
    <button type="button" className="min-h-11 rounded-xl bg-brand-50 px-4 text-sm font-semibold text-brand-700"
      onClick={() => window.location.replace(login ? '/login' : '/settings')}>{login ? '重新登录' : '查看家庭设置'}</button>
  </section>
}
