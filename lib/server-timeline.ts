import { prisma } from '@/lib/prisma'
import { getPreloadedBabies, type PreloadedBaby } from '@/lib/server-babies'
import { getServerSession } from '@/lib/server-auth'
import { getBabyAccess } from '@/lib/baby-access'
import { getBeijingToday } from '@/lib/time'
import { getBeijingDateStr, getBeijingDayRange, buildSleepAwareOrClause, splitDurationByBeijingDay, SLEEP_QUERY_PADDING_MS } from '@/lib/api-helpers'
import { MAX_SLEEP_MINUTES } from '@/lib/sleep-trend'
import type { PrimaryToothCode } from '@/lib/tooth-eruptions'
import { selectTimelineLocation, type TimelineLocation } from '@/lib/timeline-location'
import { notFound } from 'next/navigation'

export interface PreloadedTimelineBaby {
  id: string
  name: string
}

export interface PreloadedTimelineFeedingRecord {
  id: string
  updatedAt: string
  type: string
  startTime: string
  endTime: string | null
  leftBreastDuration: number | null
  rightBreastDuration: number | null
  breastMilkAmount: number | null
  formulaAmount: number | null
  solidFoodName: string | null
  solidFoodAmount: string | null
  adGiven: boolean | null
  notes: string | null
  babyId: string
  baby?: PreloadedTimelineBaby
  recordType: 'feeding'
}

export interface PreloadedTimelineHealthRecord {
  id: string
  updatedAt: string
  visitKey: string | null
  headCircumference: number | null
  type: string
  recordedAt: string
  weight: number | null
  height: number | null
  temperature: number | null
  medicationName: string | null
  medicationDose: string | null
  vaccineName: string | null
  vaccineProduct: string | null
  vaccineKind: string | null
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
  babyId: string
  baby?: PreloadedTimelineBaby
  recordType: 'health'
}

export type PreloadedTimelineRecord = PreloadedTimelineFeedingRecord | PreloadedTimelineHealthRecord

export interface PreloadedTimelineSleepSource {
  id: string
  type: string
  recordedAt: string
  sleepStartTime: string | null
  sleepEndTime: string | null
  sleepQuality: string | null
  notes: string | null
}

export interface PreloadedTimelinePageData {
  initialBabies: PreloadedBaby[]
  initialSelectedBabyId: string | null
  initialDate: string
  initialDatePinned?: boolean
  initialRecords: PreloadedTimelineRecord[]
  initialSleepSourceRecords: PreloadedTimelineSleepSource[]
  initialValidDates: string[]
}

export async function getTimelineValidDates(userId: string, babyId: string): Promise<string[]> {
  const access = await getBabyAccess(userId, babyId)
  if (!access) return []

  const [feedingDates, healthDates, observations] = await Promise.all([
    prisma.feedingRecord.findMany({
      where: {
        babyId,
      },
      select: {
        startTime: true,
      },
      orderBy: { startTime: 'desc' },
    }),
    prisma.healthRecord.findMany({
      where: {
        babyId,
      },
      select: {
        recordedAt: true,
        type: true,
        sleepStartTime: true,
        sleepEndTime: true,
      },
      orderBy: { recordedAt: 'desc' },
    }),
    prisma.developmentMilestone.findMany({ where: { babyId }, select: { date: true } }),
  ])

  const validDates = new Set(observations.map(record => record.date))

  feedingDates.forEach((record) => {
    validDates.add(getBeijingDateStr(record.startTime))
  })

  healthDates.forEach((record) => {
    validDates.add(getBeijingDateStr(record.recordedAt))
    // For cross-midnight sleep records, also mark the sleep start date as valid
    if (record.type === 'SLEEP' && record.sleepStartTime) {
      validDates.add(getBeijingDateStr(record.sleepStartTime))
      if (record.sleepEndTime) {
        const durationMin = Math.round((record.sleepEndTime.getTime() - record.sleepStartTime.getTime()) / 60_000)
        if (durationMin > 0 && durationMin <= MAX_SLEEP_MINUTES) {
          splitDurationByBeijingDay(record.sleepStartTime.getTime(), record.sleepEndTime.getTime(), date => validDates.add(date))
        }
      }
    }
  })

  return Array.from(validDates).sort((a, b) => b.localeCompare(a))
}

async function getPreloadedTimelineRecords(userId: string, babyId: string, dateStr: string): Promise<PreloadedTimelineRecord[]> {
  const { start, end } = getBeijingDayRange(dateStr)

  const [feedingRecords, healthRecords] = await Promise.all([
    prisma.feedingRecord.findMany({
      where: {
        babyId,
        startTime: { gte: start, lte: end },
      },
      orderBy: { startTime: 'desc' },
      select: {
        id: true,
        type: true,
        startTime: true,
        updatedAt: true,
        endTime: true,
        leftBreastDuration: true,
        rightBreastDuration: true,
        breastMilkAmount: true,
        formulaAmount: true,
        solidFoodName: true,
        solidFoodAmount: true,
        adGiven: true,
        notes: true,
        babyId: true,
      },
    }),
    // Query health records: include records where recordedAt is in range
    // OR sleep records whose sleepStartTime is in range (cross-midnight sleep)
    prisma.healthRecord.findMany({
      where: {
        babyId,
        OR: buildSleepAwareOrClause(start, end),
      },
      orderBy: { recordedAt: 'desc' },
      select: {
        id: true,
        type: true,
        recordedAt: true,
        updatedAt: true,
        weight: true,
        height: true,
        temperature: true,
        medicationName: true,
        medicationDose: true,
        vaccineName: true,
        vaccineProduct: true,
        vaccineKind: true,
        headCircumference: true,
        visitKey: true,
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
        babyId: true,
      },
    }),
  ])

  const { start: dayStart, end: dayEnd } = getBeijingDayRange(dateStr)
  const dayStartMs = dayStart.getTime()
  const dayEndMs = dayEnd.getTime()

  return [
    ...feedingRecords.map((record) => ({
      ...record,
      updatedAt: record.updatedAt.toISOString(),
      startTime: record.startTime.toISOString(),
      endTime: record.endTime?.toISOString() ?? null,
      recordType: 'feeding' as const,
    })),
    ...healthRecords.map((record) => ({
      ...record,
      updatedAt: record.updatedAt.toISOString(),
      recordedAt: record.recordedAt.toISOString(),
      sleepStartTime: record.sleepStartTime?.toISOString() ?? null,
      sleepEndTime: record.sleepEndTime?.toISOString() ?? null,
      toothEruptions: record.toothEruptions.map(item => ({
        toothCode: item.toothCode as PrimaryToothCode,
      })),
      recordType: 'health' as const,
    })),
  ].sort((a, b) => {
    const getTime = (rec: typeof a) => {
      if (rec.recordType === 'feeding') return new Date(rec.startTime).getTime()
      if (rec.type === 'SLEEP' && rec.sleepStartTime) {
        const startMs = new Date(rec.sleepStartTime).getTime()
        // If sleep started on this date, sort by start time;
        // otherwise it's a cross-midnight record viewed from the end date — sort by wake time
        if (startMs >= dayStartMs && startMs <= dayEndMs) return startMs
        return new Date(rec.sleepEndTime ?? rec.recordedAt).getTime()
      }
      return new Date(rec.recordedAt).getTime()
    }
    return getTime(b) - getTime(a)
  })
}

export async function getPreloadedTimelinePageData(location: TimelineLocation = {}): Promise<PreloadedTimelinePageData> {
  const session = await getServerSession()
  const today = getBeijingToday()
  let initialDate = today

  if (!session?.user?.id) {
    return {
      initialBabies: [],
      initialSelectedBabyId: null,
      initialDate,
      initialRecords: [],
      initialSleepSourceRecords: [],
      initialValidDates: [],
    }
  }

  const babiesResult = await getPreloadedBabies()
  const selected = selectTimelineLocation(location, babiesResult.babies, babiesResult.activeBabyId, today)
  // A dated article must never silently open another baby when the account has no access.
  if (location.babyId !== undefined && location.babyId !== selected.babyId) notFound()
  const initialSelectedBabyId = selected.babyId
  initialDate = selected.date

  if (!initialSelectedBabyId) {
    return {
      initialBabies: babiesResult.babies,
      initialSelectedBabyId: null,
      initialDate,
      initialRecords: [],
      initialSleepSourceRecords: [],
      initialValidDates: [],
    }
  }

  const { start, end } = getBeijingDayRange(initialDate)
  const [initialRecords, sleepSources, initialValidDates] = await Promise.all([
    getPreloadedTimelineRecords(session.user.id, initialSelectedBabyId, initialDate),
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
    getTimelineValidDates(session.user.id, initialSelectedBabyId),
  ])

  return {
    initialBabies: babiesResult.babies,
    initialSelectedBabyId,
    initialDate,
    initialDatePinned: selected.explicitDate,
    initialRecords,
    initialSleepSourceRecords: sleepSources.map(record => ({
      id: record.id,
      type: record.type,
      recordedAt: record.recordedAt.toISOString(),
      sleepStartTime: record.sleepStartTime?.toISOString() ?? null,
      sleepEndTime: record.sleepEndTime?.toISOString() ?? null,
      sleepQuality: record.sleepQuality,
      notes: record.notes,
    })),
    initialValidDates,
  }
}
