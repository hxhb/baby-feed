import { guideForMonth, guideVersion } from './age-guidance'
import { calendarAge, getBeijingDateStr, getBeijingTodayStr, shiftBeijingDate } from './beijing-date'
import { getBabyStatsReport } from './stats-service'
import { prisma } from './prisma'

export async function guideReport(babyId: string, userId: string, selected?: number, now = new Date()) {
  const membership = await prisma.babyMember.findUniqueOrThrow({
    where: { babyId_userId: { babyId, userId } },
    select: {
      baby: { select: { birthDate: true, careProfile: true } },
      guideStates: { where: { guideKey: { startsWith: `${guideVersion}:` } },
        select: { guideKey: true, starred: true, read: true, deferred: true } },
    },
  })
  const birth = getBeijingDateStr(membership.baby.birthDate)
  const today = getBeijingTodayStr(now)
  const current = calendarAge(birth, today)?.months
  const month = selected ?? current ?? -1
  const guide = guideForMonth(month, birth, today, membership.baby.careProfile)
  const base = { babyId, today, month, guide, states: membership.guideStates }
  if (!guide || current !== month) return { ...base, recent: null }
  const start = shiftBeijingDate(today, -6)
  const [stats, solid, tooth] = await Promise.all([
    getBabyStatsReport(babyId, { startDateStr: start, endDateStr: today, todayStr: today, includeHistory: false, now }),
    prisma.feedingRecord.findFirst({ where: { babyId, type: 'SOLID_FOOD', startTime: { lte: now } },
      select: { startTime: true, solidFoodName: true }, orderBy: { startTime: 'desc' } }),
    prisma.toothEruption.findFirst({ where: { babyId, healthRecord: { recordedAt: { lte: now } } }, select: { id: true } }),
  ])
  if (!stats) throw new Error('无法读取近期记录')
  return { ...base, recent: { ...stats.summary, start, hasTooth: !!tooth,
    lastSolid: solid ? { date: getBeijingDateStr(solid.startTime), name: solid.solidFoodName } : null } }
}

export type GuideReport = Awaited<ReturnType<typeof guideReport>>
