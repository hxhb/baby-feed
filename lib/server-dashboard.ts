import { getBeijingDayRange, getBeijingTodayStr, shiftBeijingDate } from './beijing-date'
import { dashboardDay, dashboardIncludes, memoDays } from './dashboard'
import { loadDayRecords } from './day-records-service'
import { currentBaby } from './family'
import { prisma } from './prisma'
import { parseQuickRecordSettings } from './quick-records'
import { getServerSession } from './server-auth'
import { getPreloadedBabies } from './server-babies'

export async function getDashboardForBaby(babyId: string, date: string) {
  const [records, memos] = await Promise.all([
    loadDayRecords(babyId, date, new Set(dashboardIncludes)),
    prisma.memo.findMany({
      where: {
        babyId, completed: false,
        scheduledAt: {
          gte: getBeijingDayRange(shiftBeijingDate(date, -memoDays)).start,
          lte: getBeijingDayRange(shiftBeijingDate(date, memoDays)).end,
        },
      },
      orderBy: { scheduledAt: 'asc' },
      select: { id: true, title: true, scheduledAt: true },
    }),
  ])
  return dashboardDay(babyId, records.summary,
    records.feedingRecords.map(record => ({
      ...record, startTime: record.startTime.toISOString(), endTime: record.endTime?.toISOString(),
    })),
    records.healthRecords.map(record => ({
      ...record, recordedAt: record.recordedAt.toISOString(),
      sleepStartTime: record.sleepStartTime?.toISOString(), sleepEndTime: record.sleepEndTime?.toISOString(),
    })),
    memos.map(memo => ({ ...memo, scheduledAt: memo.scheduledAt.toISOString() })),
  )
}

export async function getPreloadedDashboardData() {
  const session = await getServerSession()
  const [household, user] = await Promise.all([
    getPreloadedBabies(),
    session?.user.id ? prisma.user.findUnique({
      where: { id: session.user.id }, select: { quickRecordSettings: true },
    }) : null,
  ])
  const baby = currentBaby(household.babies, household.activeBabyId, 'first')
  return {
    initialBabies: household.babies,
    initialDay: baby ? await getDashboardForBaby(baby.id, getBeijingTodayStr()) : null,
    initialQuickRecordKeys: parseQuickRecordSettings(user?.quickRecordSettings),
  }
}
