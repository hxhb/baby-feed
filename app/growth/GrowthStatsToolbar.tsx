'use client'

import type { ReactNode } from 'react'
import { useRouter } from 'next/navigation'
import { StatsToolbar } from '@/components/StatsNavigation'
import { statsHref } from '@/lib/stats-navigation'

export default function GrowthStatsToolbar({ babyId, children }: { babyId?: string; children?: ReactNode }) {
  const router = useRouter()
  return <header id="growth-statistics-toolbar" className="scroll-mt-2 md:scroll-mt-16">
    <StatsToolbar value="growth" onChange={tab => { if (tab !== 'growth') router.push(statsHref(tab, babyId)) }}>
      {children}
    </StatsToolbar>
  </header>
}
