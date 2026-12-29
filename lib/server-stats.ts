import { getPreloadedBabies, type PreloadedBaby } from '@/lib/server-babies'
import { getServerSession } from '@/lib/server-auth'
import { getBabyAccess } from '@/lib/baby-access'
import { getBeijingTodayStr, getBeijingDaysAgoStr } from '@/lib/api-helpers'
import { getBabyStatsReport, type FullBabyStatsReport, type StatsReportBaby } from '@/lib/stats-service'
import type { DailyStatsRow } from '@/lib/daily-metrics'
import { selectStatsBaby } from './stats-navigation'

export type PreloadedStatsBaby = StatsReportBaby
export type PreloadedStatsDay = DailyStatsRow
export type PreloadedStatsData = FullBabyStatsReport

export interface PreloadedStatsPageData {
  initialBabies: PreloadedBaby[]
  initialSelectedBabyId: string | null
  initialStats: PreloadedStatsData | null
  invalidBabySelection?: boolean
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

  const now = new Date()
  const todayStr = getBeijingTodayStr(now)
  const startDateStr = getBeijingDaysAgoStr(days - 1, now)

  return getBabyStatsReport(babyId, {
    startDateStr,
    endDateStr: todayStr,
    todayStr,
    includeHistory: true,
    now,
  })
}

export async function getPreloadedStatsPageData(requestedBabyId?: string | string[]): Promise<PreloadedStatsPageData> {
  const session = await getServerSession()
  if (!session?.user?.id) {
    return {
      initialBabies: [],
      initialSelectedBabyId: null,
      initialStats: null,
    }
  }

  const babiesResult = await getPreloadedBabies()
  const { selected: initialSelectedBabyId, invalid } = selectStatsBaby(babiesResult.babies, babiesResult.activeBabyId, requestedBabyId)

  if (!initialSelectedBabyId) {
    return {
      initialBabies: babiesResult.babies,
      initialSelectedBabyId: null,
      initialStats: null,
      invalidBabySelection: invalid,
    }
  }

  const initialStats = await getPreloadedStatsForBaby(session.user.id, initialSelectedBabyId)
  if (requestedBabyId !== undefined && !initialStats) {
    return { initialBabies: babiesResult.babies, initialSelectedBabyId: null, initialStats: null, invalidBabySelection: true }
  }

  return {
    initialBabies: babiesResult.babies,
    initialSelectedBabyId,
    initialStats,
  }
}
