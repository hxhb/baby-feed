import { getPreloadedBabies } from '@/lib/server-babies'
import { getServerSession } from '@/lib/server-auth'
import { requireBabyAccess } from '@/lib/baby-access'
import { growthReport } from '@/lib/growth-service'
import { prisma } from '@/lib/prisma'
import GrowthCalendar from './GrowthCalendar'
import { normalizeGrowthQuery, type GrowthQuery } from '@/lib/growth-timeline'
import GrowthStatsToolbar from './GrowthStatsToolbar'
import StatsBabyUnavailable from '@/components/StatsBabyUnavailable'
import BabyAccessBoundary from '@/components/BabyAccessBoundary'
import { selectStatsBaby, statsHref } from '@/lib/stats-navigation'
import { redirect } from 'next/navigation'
import { inGrowthPilot } from '@/lib/growth-rollout'

export default async function GrowthPageContent({ query }: { query: GrowthQuery & { babyId?: string | string[] } }) {
  const [session, { babies, activeBabyId }] = await Promise.all([getServerSession(), getPreloadedBabies()])
  const { selected, invalid } = selectStatsBaby(babies, activeBabyId, query.babyId)
  if (invalid) return <div className="mx-auto max-w-4xl space-y-4 px-3 py-4 sm:px-4">
    <GrowthStatsToolbar /><StatsBabyUnavailable tab="growth" babies={babies} />
  </div>
  if (!selected || !session?.user) return <div className="mx-auto max-w-4xl space-y-4 px-3 py-4 sm:px-4">
    <GrowthStatsToolbar /><p className="p-8 text-center">请先登录并选择宝宝</p>
  </div>
  if (!inGrowthPilot(selected)) redirect(statsHref('dashboard', selected))
  const userId = session.user.id
  const access = await requireBabyAccess(userId, selected, 'VIEWER')
  if (!access.ok) return <div className="mx-auto max-w-4xl space-y-4 px-3 py-4 sm:px-4">
    <GrowthStatsToolbar /><StatsBabyUnavailable tab="growth" babies={babies.filter(baby => baby.id !== selected)} />
  </div>
  const initial = await growthReport(prisma, selected, userId).catch(() => null)
  const { month, topic } = normalizeGrowthQuery(query)
  return <BabyAccessBoundary key={selected} babyId={selected}>
    <GrowthCalendar babies={babies} babyId={selected} initial={initial} legacyTopic={topic} start={month} />
  </BabyAccessBoundary>
}
