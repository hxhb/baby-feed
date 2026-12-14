import { NextRequest, NextResponse } from 'next/server'
import { auth } from '@/lib/auth'
import { prisma } from '@/lib/prisma'
import { validateId, validateDateOnlyString } from '@/lib/validation'
import { buildUserActionKey, enforceRateLimit } from '@/lib/rate-limit'
import { getRateLimit } from '@/lib/rate-limit-config'
import { noStoreHeaders, getBeijingDateStr, getBeijingDayRange, buildSleepAwareOrClause, SLEEP_QUERY_PADDING_MS } from '@/lib/api-helpers'
import { summarizeDayMetrics } from '@/lib/daily-metrics'
import { buildMergedDaySleepSegments, parseStatsDayInclude } from '@/lib/stats-query'
import { groupToothEruptionsByRecord } from '@/lib/tooth-eruptions'
import { logError } from '@/lib/logger'
import { requireBabyAccess } from '@/lib/baby-access'

export async function GET(request: NextRequest) {
  try {
    const session = await auth(request)
    if (!session?.user) {
      return NextResponse.json({ error: '未授权' }, { status: 401, headers: noStoreHeaders })
    }

    const dayStatsRateLimit = enforceRateLimit({
      key: buildUserActionKey('stats-day-query', session.user.id, request),
      ...getRateLimit('stats-day-query'),
    })
    if (!dayStatsRateLimit.allowed) {
      return NextResponse.json({ error: '请求过于频繁，请稍后再试' }, {
        status: 429,
        headers: {
          ...noStoreHeaders,
          'Retry-After': String(dayStatsRateLimit.retryAfterSeconds),
        },
      })
    }

    const { searchParams } = new URL(request.url)
    const babyId = searchParams.get('babyId')
    const dateStr = searchParams.get('date')
    const includeRaw = searchParams.get('include')

    if (!babyId || !dateStr) {
      return NextResponse.json({ error: '缺少参数' }, { status: 400, headers: noStoreHeaders })
    }

    const idCheck = validateId(babyId, 'babyId')
    if (!idCheck.valid) {
      return NextResponse.json({ error: idCheck.error }, { status: 400, headers: noStoreHeaders })
    }

    const dateCheck = validateDateOnlyString(dateStr, '日期')
    if (!dateCheck.valid) {
      return NextResponse.json({ error: dateCheck.error }, { status: 400, headers: noStoreHeaders })
    }

    const includeCheck = parseStatsDayInclude(includeRaw)
    if (!includeCheck.valid) {
      return NextResponse.json({ error: includeCheck.error }, { status: 400, headers: noStoreHeaders })
    }
    const includes = includeCheck.includes

    const access = await requireBabyAccess(session.user.id, babyId)
    if (!access.ok) {
      return NextResponse.json({ error: access.error }, { status: access.status, headers: noStoreHeaders })
    }

    const baby = await prisma.baby.findUnique({ where: { id: babyId } })

    if (!baby) {
      return NextResponse.json({ error: '婴儿不存在' }, { status: 404, headers: noStoreHeaders })
    }

    const { start: dayStart, end: dayEnd } = getBeijingDayRange(dateStr)

    const memoRangeStart = new Date(dayStart.getTime() - 24 * 60 * 60 * 1000)
    const memoRangeEnd = new Date(dayEnd.getTime() + 24 * 60 * 60 * 1000)

    const [feedingRecords, healthRecords, sleepCycleRecords, latestWeightRecord, latestHeightRecord, openMemoRecords] = await Promise.all([
      prisma.feedingRecord.findMany({
        where: {
          babyId,
          startTime: {
            gte: dayStart,
            lte: dayEnd,
          },
        },
        orderBy: { startTime: 'desc' },
      }),
      prisma.healthRecord.findMany({
        where: {
          babyId,
          OR: buildSleepAwareOrClause(dayStart, dayEnd),
        },
        orderBy: { recordedAt: 'desc' },
      }),
      includes.has('sleepCycle')
        ? prisma.healthRecord.findMany({
            where: {
              babyId,
              type: 'SLEEP',
              OR: buildSleepAwareOrClause(dayStart, dayEnd, SLEEP_QUERY_PADDING_MS),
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
          })
        : Promise.resolve(null),
      includes.has('growth')
        ? prisma.healthRecord.findFirst({
            where: { babyId, type: 'WEIGHT', weight: { not: null } },
            orderBy: { recordedAt: 'desc' },
            select: { weight: true, recordedAt: true },
          })
        : Promise.resolve(null),
      includes.has('growth')
        ? prisma.healthRecord.findFirst({
            where: { babyId, type: 'HEIGHT', height: { not: null } },
            orderBy: { recordedAt: 'desc' },
            select: { height: true, recordedAt: true },
          })
        : Promise.resolve(null),
      includes.has('memo')
        ? prisma.memo.findMany({
            where: {
              babyId,
              completed: false,
              scheduledAt: {
                gte: memoRangeStart,
                lte: memoRangeEnd,
              },
            },
            orderBy: { scheduledAt: 'asc' },
          })
        : Promise.resolve(null),
    ])

    const summary = summarizeDayMetrics(feedingRecords, healthRecords, dateStr, {
      sleepSourceRecords: sleepCycleRecords ?? healthRecords,
    })

    const dayStats: Record<string, unknown> = {
      date: dateStr,
      breastFeedingCount: summary.breastFeedingCount,
      totalBreastDuration: summary.totalBreastDuration,
      breastBottleCount: summary.breastBottleCount,
      totalBreastMilkAmount: summary.totalBreastMilkAmount,
      formulaCount: summary.formulaCount,
      totalFormulaAmount: summary.totalFormulaAmount,
      solidFoodCount: summary.solidFoodCount,
      adGiven: summary.adGiven,
      vitaminDGiven: summary.vitaminDGiven,
      peeCount: summary.peeCount,
      poopCount: summary.poopCount,
      sleepDurationMinutes: summary.naturalDaySleep.totalMinutes,
      sleepCount: summary.naturalDaySleep.count,
      weight: summary.weight,
      height: summary.height,
      temperature: summary.temperature,
    }

    if (includes.has('feeding')) {
      dayStats.feeding = feedingRecords
    }

    if (includes.has('health')) {
      const toothRecordIds = healthRecords
        .filter((record) => record.type === 'TOOTH_ERUPTION')
        .map((record) => record.id)
      const toothRows = toothRecordIds.length > 0
        ? await prisma.toothEruption.findMany({
            where: { healthRecordId: { in: toothRecordIds } },
            select: { healthRecordId: true, toothCode: true },
          })
        : []
      const toothByRecord = groupToothEruptionsByRecord(toothRows)
      dayStats.health = healthRecords.map((record) => ({
        ...record,
        toothEruptions: toothByRecord.get(record.id) ?? [],
      }))
    }

    if (includes.has('sleepSegments')) {
      const sleepRecords = healthRecords
        .filter((record) => record.type === 'SLEEP' && record.sleepStartTime !== null)
        .sort((a, b) => (a.sleepStartTime?.getTime() ?? 0) - (b.sleepStartTime?.getTime() ?? 0))
      dayStats.sleepSegments = buildMergedDaySleepSegments(sleepRecords, dateStr).segments
    }

    if (includes.has('sleepCycle')) {
      dayStats.sleepCycle = {
        cycle: summary.sleepCycle,
        night: summary.nightSleep,
        activeOngoingSleep: summary.activeOngoingSleep,
      }
    }

    if (includes.has('growth')) {
      dayStats.growth = {
        latestWeight: latestWeightRecord && latestWeightRecord.weight != null
          ? {
              date: getBeijingDateStr(new Date(latestWeightRecord.recordedAt)),
              recordedAt: latestWeightRecord.recordedAt,
              weight: latestWeightRecord.weight,
            }
          : null,
        latestHeight: latestHeightRecord && latestHeightRecord.height != null
          ? {
              date: getBeijingDateStr(new Date(latestHeightRecord.recordedAt)),
              recordedAt: latestHeightRecord.recordedAt,
              height: latestHeightRecord.height,
            }
          : null,
      }
    }

    if (includes.has('memo')) {
      dayStats.memo = openMemoRecords ?? []
    }

    return NextResponse.json(dayStats, { headers: noStoreHeaders })
  } catch (error) {
    logError('获取单日统计失败', error)
    return NextResponse.json({ error: '获取失败' }, { status: 500, headers: noStoreHeaders })
  }
}
