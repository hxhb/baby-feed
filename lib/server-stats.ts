import { getPreloadedBabies, type PreloadedBaby } from '@/lib/server-babies'
import { getServerSession } from '@/lib/server-auth'
import { currentBaby } from './family'
import { getBabyAccess } from '@/lib/baby-access'
import { getBeijingTodayStr, getBeijingDaysAgoStr } from '@/lib/api-helpers'
import { getBabyStatsReport, type FullBabyStatsReport, type StatsReportBaby } from '@/lib/stats-service'
import type { DailyStatsRow } from '@/lib/daily-metrics'

export type PreloadedStatsBaby = StatsReportBaby
export type PreloadedStatsDay = DailyStatsRow
export type PreloadedStatsData = FullBabyStatsReport

export interface PreloadedStatsPageData {
  initialBabies: PreloadedBaby[]
  initialSelectedBabyId: string | null
  initialStats: PreloadedStatsData | null
}

async function getPreloadedStatsForBaby(
  userId: string,
  babyId: string,
  days = 7,
): Promise<PreloadedStatsData | null> {
  const access = await getBabyAccess(userId, babyId)
  if (!access) {
    return null
  }

  const todayStr = getBeijingTodayStr()
  const startDateStr = getBeijingDaysAgoStr(days - 1)

  return getBabyStatsReport(babyId, {
    startDateStr,
    endDateStr: todayStr,
    todayStr,
    includeHistory: true,
  })
}

export async function getPreloadedStatsPageData(): Promise<PreloadedStatsPageData> {
  const session = await getServerSession()
  if (!session?.user?.id) {
    return {
      initialBabies: [],
      initialSelectedBabyId: null,
      initialStats: null,
    }
  }

  const babiesResult = await getPreloadedBabies()
  const initialSelectedBabyId = currentBaby(babiesResult.babies, babiesResult.activeBabyId, 'first')?.id ?? null

  if (!initialSelectedBabyId) {
    return {
      initialBabies: babiesResult.babies,
      initialSelectedBabyId: null,
      initialStats: null,
    }
  }

  const initialStats = await getPreloadedStatsForBaby(session.user.id, initialSelectedBabyId)

  return {
    initialBabies: babiesResult.babies,
    initialSelectedBabyId,
    initialStats,
  }
}
