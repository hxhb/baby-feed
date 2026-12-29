import { Suspense } from 'react'
import StatsPageClient from './StatsPageClient'
import { getPreloadedStatsPageData } from '@/lib/server-stats'
import { normalizeStatsTab } from '@/lib/stats-navigation'
import type { GrowthQuery } from '@/lib/growth-timeline'
import StatsBabyUnavailable from '@/components/StatsBabyUnavailable'

export default async function StatsPage({ searchParams }: { searchParams: Promise<GrowthQuery & { tab?: string; babyId?: string | string[] }> }) {
  const query = await searchParams
  if (normalizeStatsTab(query.tab, process.env.GROWTH_ENTRY_ENABLED !== 'false') === 'growth') {
    const { default: GrowthPageContent } = await import('../growth/GrowthPageContent')
    return <GrowthPageContent query={query} />
  }
  const {
    initialBabies,
    initialSelectedBabyId,
    initialStats,
    invalidBabySelection,
  } = await getPreloadedStatsPageData(query.babyId)

  if (invalidBabySelection) return <div className="max-w-4xl mx-auto px-3 sm:px-4 py-4 space-y-4">
    <StatsBabyUnavailable tab={normalizeStatsTab(query.tab, false)} babies={initialBabies} />
  </div>
  return (
    <Suspense fallback={
      <div className="max-w-4xl mx-auto px-3 sm:px-4 py-4 space-y-4">
        <div className="flex items-center justify-center min-h-[60vh]">
          <div className="animate-spin rounded-full h-12 w-12 border-b-2 border-brand-600" />
        </div>
      </div>
    }>
      <StatsPageClient
        key={initialSelectedBabyId ?? ''}
        initialBabies={initialBabies}
        initialSelectedBabyId={initialSelectedBabyId}
        initialStats={initialStats}
      />
    </Suspense>
  )
}
