import { prisma } from '@/lib/prisma'
import { getBeijingToday } from '@/lib/time'
import { shiftBeijingDate } from '@/lib/beijing-date'
import { selectStatsBaby } from '@/lib/stats-navigation'
import { getBeijingDayRange, buildSleepAwareOrClause, SLEEP_QUERY_PADDING_MS } from '@/lib/api-helpers'
import type { PrimaryToothCode } from '@/lib/tooth-eruptions'
import { getPreloadedBabies, type PreloadedBaby } from '@/lib/server-babies'
import { getServerSession } from '@/lib/server-auth'
import { DEFAULT_QUICK_RECORD_KEYS, parseQuickRecordSettings, type QuickRecordKey } from '@/lib/quick-records'

export interface PreloadedDashboardFeedingRecord {
  id: string
  type: string
  startTime: string
  leftBreastDuration: number | null
  rightBreastDuration: number | null
  breastMilkAmount: number | null
  formulaAmount: number | null
  solidFoodName: string | null
  solidFoodAmount: string | null
  adGiven: boolean | null
  notes: string | null
  recordType: 'feeding'
}

export interface PreloadedDashboardHealthRecord {
  id: string
  type: string
  recordedAt: string
  weight: number | null
  headCircumference: number | null
  height: number | null
  temperature: number | null
  medicationName: string | null
  medicationDose: string | null
  vaccineName: string | null
  vaccineManufacturer: string | null
  vaccineDoseNumber: number | null
  vaccineTotalDoses: number | null
  diaperType: string | null
  diaperStatus: string | null
  adGiven: boolean | null
  vitaminDGiven: boolean | null
  customName: string | null
  sleepStartTime: string | null
  sleepEndTime: string | null
  sleepQuality: string | null
  toothEruptions: { toothCode: PrimaryToothCode }[]
  notes: string | null
  recordType: 'health'
}

export interface PreloadedDashboardMemo {
  id: string
  title: string
  content: string | null
  scheduledAt: string
  completed: boolean
  completedAt: string | null
}

export interface PreloadedDashboardSleepSource {
  id: string
  type: string
  recordedAt: string
  sleepStartTime: string | null
  sleepEndTime: string | null
  sleepQuality: string | null
  notes: string | null
}

export interface PreloadedDashboardData {
  invalidBabySelection?: boolean
  initialBabies: PreloadedBaby[]
  initialSelectedBabyId: string | null
  initialTodayRecords: PreloadedDashboardFeedingRecord[]
  initialTodayHealthRecords: PreloadedDashboardHealthRecord[]
  initialSleepSourceRecords: PreloadedDashboardSleepSource[]
  initialRecentMemos: PreloadedDashboardMemo[]
  initialQuickRecordKeys: QuickRecordKey[]
}

export async function getPreloadedDashboardData(requestedBabyId?: string | string[]): Promise<PreloadedDashboardData> {
  const session = await getServerSession()
  if (!session?.user?.id) {
    return {
      initialBabies: [],
      initialSelectedBabyId: null,
      initialTodayRecords: [],
      initialTodayHealthRecords: [],
      initialSleepSourceRecords: [],
      initialRecentMemos: [],
      initialQuickRecordKeys: [...DEFAULT_QUICK_RECORD_KEYS],
    }
  }

  const [initialBabies, user] = await Promise.all([
    getPreloadedBabies(),
    prisma.user.findUnique({
      where: { id: session.user.id },
      select: { quickRecordSettings: true },
    }),
  ])
  const { selected: initialSelectedBabyId, invalid } = selectStatsBaby(initialBabies.babies, initialBabies.activeBabyId, requestedBabyId)
  const initialQuickRecordKeys = parseQuickRecordSettings(user?.quickRecordSettings)

  if (!initialSelectedBabyId) {
    return {
      invalidBabySelection: invalid,
      initialBabies: initialBabies.babies,
      initialSelectedBabyId: null,
      initialTodayRecords: [],
      initialTodayHealthRecords: [],
      initialSleepSourceRecords: [],
      initialRecentMemos: [],
      initialQuickRecordKeys,
    }
  }

  const today = getBeijingToday()
  const { start, end } = getBeijingDayRange(today)

  const threeDaysAgo = getBeijingDayRange(shiftBeijingDate(today, -3)).start
  const threeDaysFromNow = getBeijingDayRange(shiftBeijingDate(today, 3)).end

  const [feedingRecords, healthRecords, sleepSourceRecords, recentMemos] = await Promise.all([
    prisma.feedingRecord.findMany({
      where: {
        babyId: initialSelectedBabyId,
        startTime: { gte: start, lte: end },
      },
      orderBy: { startTime: 'desc' },
      select: {
        id: true,
        type: true,
        startTime: true,
        leftBreastDuration: true,
        rightBreastDuration: true,
        breastMilkAmount: true,
        formulaAmount: true,
        solidFoodName: true,
        solidFoodAmount: true,
        adGiven: true,
        notes: true,
      },
    }),
    prisma.healthRecord.findMany({
      where: {
        babyId: initialSelectedBabyId,
        OR: buildSleepAwareOrClause(start, end),
      },
      orderBy: { recordedAt: 'desc' },
      select: {
        id: true,
        type: true,
        recordedAt: true,
        weight: true,
        headCircumference: true,
        height: true,
        temperature: true,
        medicationName: true,
        medicationDose: true,
        vaccineName: true,
        vaccineManufacturer: true,
        vaccineDoseNumber: true,
        vaccineTotalDoses: true,
        diaperType: true,
        diaperStatus: true,
        adGiven: true,
        vitaminDGiven: true,
        customName: true,
        sleepStartTime: true,
        sleepEndTime: true,
        sleepQuality: true,
        toothEruptions: { select: { toothCode: true } },
        notes: true,
      },
    }),
    prisma.healthRecord.findMany({
      where: {
        babyId: initialSelectedBabyId,
        type: 'SLEEP',
        OR: buildSleepAwareOrClause(start, end, SLEEP_QUERY_PADDING_MS),
      },
      orderBy: { sleepStartTime: 'asc' },
      select: {
        id: true,
        type: true,
        recordedAt: true,
        sleepStartTime: true,
        sleepEndTime: true,
        sleepQuality: true,
        notes: true,
      },
    }),
    // 获取近3天内的备忘（未完成的过期备忘 + 未来3天内到期的备忘）
    prisma.memo.findMany({
      where: {
        babyId: initialSelectedBabyId,
        completed: false,
        scheduledAt: {
          gte: threeDaysAgo,
          lte: threeDaysFromNow,
        },
      },
      orderBy: { scheduledAt: 'asc' },
      select: {
        id: true,
        title: true,
        content: true,
        scheduledAt: true,
        completed: true,
        completedAt: true,
      },
    }),
  ])

  return {
    initialBabies: initialBabies.babies,
    initialSelectedBabyId,
    initialTodayRecords: feedingRecords.map((record) => ({
      id: record.id,
      type: record.type,
      startTime: record.startTime.toISOString(),
      leftBreastDuration: record.leftBreastDuration,
      rightBreastDuration: record.rightBreastDuration,
      breastMilkAmount: record.breastMilkAmount,
      formulaAmount: record.formulaAmount,
      solidFoodName: record.solidFoodName,
      solidFoodAmount: record.solidFoodAmount,
      adGiven: record.adGiven,
      notes: record.notes,
      recordType: 'feeding',
    })),
    initialTodayHealthRecords: healthRecords.map((record) => ({
      id: record.id,
      type: record.type,
      recordedAt: record.recordedAt.toISOString(),
      weight: record.weight,
      headCircumference: record.headCircumference,
      height: record.height,
      temperature: record.temperature,
      medicationName: record.medicationName,
      medicationDose: record.medicationDose,
      vaccineName: record.vaccineName,
      vaccineManufacturer: record.vaccineManufacturer,
      vaccineDoseNumber: record.vaccineDoseNumber,
      vaccineTotalDoses: record.vaccineTotalDoses,
      diaperType: record.diaperType,
      diaperStatus: record.diaperStatus,
      adGiven: record.adGiven,
      vitaminDGiven: record.vitaminDGiven,
      customName: record.customName,
      sleepStartTime: record.sleepStartTime?.toISOString() ?? null,
      sleepEndTime: record.sleepEndTime?.toISOString() ?? null,
      sleepQuality: record.sleepQuality,
      toothEruptions: record.toothEruptions.map(item => ({
        toothCode: item.toothCode as PrimaryToothCode,
      })),
      notes: record.notes,
      recordType: 'health',
    })),
    initialSleepSourceRecords: sleepSourceRecords.map((record) => ({
      id: record.id,
      type: record.type,
      recordedAt: record.recordedAt.toISOString(),
      sleepStartTime: record.sleepStartTime?.toISOString() ?? null,
      sleepEndTime: record.sleepEndTime?.toISOString() ?? null,
      sleepQuality: record.sleepQuality,
      notes: record.notes,
    })),
    initialRecentMemos: recentMemos.map((memo) => ({
      id: memo.id,
      title: memo.title,
      content: memo.content,
      scheduledAt: memo.scheduledAt.toISOString(),
      completed: memo.completed,
      completedAt: memo.completedAt?.toISOString() ?? null,
    })),
    initialQuickRecordKeys,
  }
}
