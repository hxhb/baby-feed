import { NextRequest, NextResponse } from 'next/server'
import { auth } from '@/lib/auth'
import { prisma } from '@/lib/prisma'
import { validateId } from '@/lib/validation'
import { buildUserActionKey, enforceRateLimit } from '@/lib/rate-limit'
import { getRateLimit } from '@/lib/rate-limit-config'
import { noStoreHeaders, getBeijingDateStr, getBeijingDayRange, getBeijingTodayStr, getBeijingDaysAgoStr, buildSleepAwareOrClause, SLEEP_QUERY_PADDING_MS } from '@/lib/api-helpers'
import { buildSleepTrend } from '@/lib/sleep-trend'
import { logError } from '@/lib/logger'
import { requireBabyAccess } from '@/lib/baby-access'

export async function GET(request: NextRequest) {
  try {
    const session = await auth(request)
    if (!session?.user) {
      return NextResponse.json({ error: '未授权' }, { status: 401, headers: noStoreHeaders })
    }

    const statsRateLimit = enforceRateLimit({
      key: buildUserActionKey('stats-query', session.user.id, request),
      ...getRateLimit('stats-query'),
    })
    if (!statsRateLimit.allowed) {
      return NextResponse.json({ error: '请求过于频繁，请稍后再试' }, {
        status: 429,
        headers: {
          ...noStoreHeaders,
          'Retry-After': String(statsRateLimit.retryAfterSeconds),
        },
      })
    }

    const { searchParams } = new URL(request.url)
    const babyId = searchParams.get('babyId')
    const daysRaw = searchParams.get('days')
    const startDateRaw = searchParams.get('startDate')
    const endDateRaw = searchParams.get('endDate')
    const todayStr = getBeijingTodayStr()

    let days = 7
    let startDateStr = getBeijingDaysAgoStr(days - 1)
    let endDateStr = todayStr

    if (startDateRaw !== null || endDateRaw !== null) {
      if (!startDateRaw || !endDateRaw) {
        return NextResponse.json({ error: '自定义日期范围需要同时提供开始和结束日期' }, { status: 400, headers: noStoreHeaders })
      }

      const datePattern = /^\d{4}-\d{2}-\d{2}$/
      const startDate = new Date(`${startDateRaw}T00:00:00Z`)
      const endDate = new Date(`${endDateRaw}T00:00:00Z`)
      const validStart = datePattern.test(startDateRaw) && !Number.isNaN(startDate.getTime()) && startDate.toISOString().slice(0, 10) === startDateRaw
      const validEnd = datePattern.test(endDateRaw) && !Number.isNaN(endDate.getTime()) && endDate.toISOString().slice(0, 10) === endDateRaw

      if (!validStart || !validEnd) {
        return NextResponse.json({ error: '日期范围格式无效' }, { status: 400, headers: noStoreHeaders })
      }
      if (startDate > endDate) {
        return NextResponse.json({ error: '开始日期不能晚于结束日期' }, { status: 400, headers: noStoreHeaders })
      }
      if (endDateRaw > todayStr) {
        return NextResponse.json({ error: '结束日期不能晚于今天' }, { status: 400, headers: noStoreHeaders })
      }

      days = Math.floor((endDate.getTime() - startDate.getTime()) / (24 * 60 * 60 * 1000)) + 1
      if (days > 365) {
        return NextResponse.json({ error: '日期范围不能超过365天' }, { status: 400, headers: noStoreHeaders })
      }

      startDateStr = startDateRaw
      endDateStr = endDateRaw
    } else if (daysRaw !== null) {
      if (!/^\d{1,3}$/.test(daysRaw)) {
        return NextResponse.json({ error: 'days 参数无效' }, { status: 400, headers: noStoreHeaders })
      }

      const parsedDays = Number.parseInt(daysRaw, 10)
      if (parsedDays < 1 || parsedDays > 365) {
        return NextResponse.json({ error: 'days 参数超出范围 (1-365)' }, { status: 400, headers: noStoreHeaders })
      }
      days = parsedDays
      startDateStr = getBeijingDaysAgoStr(days - 1)
    }

    if (!babyId) {
      return NextResponse.json({ error: '缺少babyId参数' }, { status: 400, headers: noStoreHeaders })
    }

    const idCheck = validateId(babyId, 'babyId')
    if (!idCheck.valid) {
      return NextResponse.json({ error: idCheck.error }, { status: 400, headers: noStoreHeaders })
    }

    const access = await requireBabyAccess(session.user.id, babyId)
    if (!access.ok) {
      return NextResponse.json({ error: access.error }, { status: access.status, headers: noStoreHeaders })
    }

    const baby = await prisma.baby.findUnique({
      where: { id: babyId },
      select: {
        id: true,
        name: true,
        birthDate: true,
        gender: true,
        createdAt: true,
        updatedAt: true,
        createdBy: true,
      }
    })

    if (!baby) {
      return NextResponse.json({ error: '婴儿不存在' }, { status: 404, headers: noStoreHeaders })
    }

    const { start: rangeStart } = getBeijingDayRange(startDateStr)
    const { end: rangeEnd } = getBeijingDayRange(endDateStr)

    const [feedingRecords, healthRecords] = await Promise.all([
      prisma.feedingRecord.findMany({
        where: {
          babyId,
          startTime: {
            gte: rangeStart,
            lte: rangeEnd
          }
        },
        orderBy: { startTime: 'asc' }
      }),
      prisma.healthRecord.findMany({
        where: {
          babyId,
          OR: buildSleepAwareOrClause(rangeStart, rangeEnd, SLEEP_QUERY_PADDING_MS),
        },
        orderBy: { recordedAt: 'asc' }
      })
    ])

    const statsMap = new Map()
    const endDateUtc = new Date(`${endDateStr}T00:00:00Z`)

    for (let i = 0; i < days; i++) {
      const date = new Date(endDateUtc.getTime() - i * 24 * 60 * 60 * 1000).toISOString().slice(0, 10)
      statsMap.set(date, {
        date,
        breastFeedingCount: 0,
        totalBreastDuration: 0,
        leftBreastDuration: 0,
        rightBreastDuration: 0,
        breastBottleCount: 0,
        totalBreastMilkAmount: 0,
        formulaCount: 0,
        totalFormulaAmount: 0,
        adGiven: false,
        peeCount: 0,
        poopCount: 0,
        nightFeedingCount: 0,
        sleepDurationMinutes: 0,
        sleepCount: 0,
        daytimeSleepMinutes: 0,
        nightSleepMinutes: 0,
        nightSleepBeforeMidnightMinutes: 0,
        nightSleepAfterMidnightMinutes: 0,
        weight: undefined,
        height: undefined,
        temperature: undefined
      })
    }

    feedingRecords.forEach(record => {
      const date = getBeijingDateStr(new Date(record.startTime))
      const dayStats = statsMap.get(date)
      
      if (dayStats) {
        const leftDur = record.leftBreastDuration || 0
        const rightDur = record.rightBreastDuration || 0

        if (record.type === 'BREAST_MILK') {
          dayStats.breastFeedingCount++
          dayStats.totalBreastDuration += leftDur + rightDur
          dayStats.leftBreastDuration += leftDur
          dayStats.rightBreastDuration += rightDur
        } else if (record.type === 'BREAST_MILK_BOTTLE') {
          dayStats.breastBottleCount++
          dayStats.totalBreastMilkAmount += record.breastMilkAmount || 0
        } else if (record.type === 'FORMULA') {
          dayStats.formulaCount++
          dayStats.totalFormulaAmount += record.formulaAmount || 0
        }

        // Night feeding detection (22:00 - 06:00 Beijing time)
        const bjTime = new Date(new Date(record.startTime).getTime() + 8 * 60 * 60 * 1000)
        const hour = bjTime.getUTCHours()
        if (hour >= 22 || hour < 6) {
          dayStats.nightFeedingCount += 1
        }
      }
    })

    // Calculate feeding intervals (minutes between consecutive feedings)
    const feedingIntervals: number[] = []
    for (let i = 1; i < feedingRecords.length; i++) {
      const prev = new Date(feedingRecords[i - 1].startTime).getTime()
      const curr = new Date(feedingRecords[i].startTime).getTime()
      const intervalMinutes = Math.round((curr - prev) / (60 * 1000))
      if (intervalMinutes > 0 && intervalMinutes < 720) {
        feedingIntervals.push(intervalMinutes)
      }
    }

    healthRecords.forEach(record => {
      const date = getBeijingDateStr(new Date(record.recordedAt))
      const dayStats = statsMap.get(date)

      if (dayStats) {
        if (record.type === 'WEIGHT' && record.weight) {
          dayStats.weight = record.weight
        } else if (record.type === 'HEIGHT' && record.height) {
          dayStats.height = record.height
        } else if (record.type === 'TEMPERATURE' && record.temperature) {
          dayStats.temperature = record.temperature
        } else if (record.type === 'AD_VITAMIN' && record.adGiven) {
          dayStats.adGiven = true
        } else if (record.type === 'DIAPER') {
          if (record.diaperType === 'PEE' || record.diaperType === 'BOTH') {
            dayStats.peeCount += 1
          }
          if (record.diaperType === 'POOP' || record.diaperType === 'BOTH') {
            dayStats.poopCount += 1
          }
        }
      }

    })

    const sleepTrend = buildSleepTrend(
      healthRecords
        .filter((record) => record.type === 'SLEEP' && record.sleepStartTime)
        .map((record) => ({
          id: record.id,
          startTime: record.sleepStartTime as Date,
          endTime: record.sleepEndTime,
          quality: record.sleepQuality,
          notes: record.notes,
        })),
      { startDate: startDateStr, endDate: endDateStr },
    )

    // SLEEP: 自然日总时长保持原口径，同时拆出夜间/白天来源，便于对账。
    sleepTrend.days.forEach((parts) => {
      const targetStats = statsMap.get(parts.date)
      if (!targetStats) {
        return
      }

      targetStats.sleepDurationMinutes = parts.totalMinutes
      targetStats.sleepCount = parts.segments
      targetStats.daytimeSleepMinutes = parts.daytimeMinutes
      targetStats.nightSleepMinutes = parts.nightMinutes
      targetStats.nightSleepBeforeMidnightMinutes = parts.nightBeforeMidnightMinutes
      targetStats.nightSleepAfterMidnightMinutes = parts.nightAfterMidnightMinutes
    })

    const totalStats = {
      totalFeedings: feedingRecords.length,
      totalFormulaAmount: feedingRecords
        .filter(r => r.type === 'FORMULA')
        .reduce((sum, r) => sum + (r.formulaAmount || 0), 0),
      totalBreastDuration: feedingRecords
        .filter(r => r.type === 'BREAST_MILK')
        .reduce((sum, r) => sum + (r.leftBreastDuration || 0) + (r.rightBreastDuration || 0), 0),
      totalBreastMilkAmount: feedingRecords
        .filter(r => r.type === 'BREAST_MILK_BOTTLE')
        .reduce((sum, r) => sum + (r.breastMilkAmount || 0), 0)
    }

    const todayStats = statsMap.get(todayStr)

    const [allWeightRecords, allHeightRecords, vaccineRecords, toothEruptionRecords, medicationRecords, memoRecords] = await Promise.all([
      prisma.healthRecord.findMany({
        where: {
          babyId,
          type: 'WEIGHT',
          weight: { not: null }
        },
        orderBy: { recordedAt: 'asc' },
        select: { weight: true, recordedAt: true }
      }),
      prisma.healthRecord.findMany({
        where: {
          babyId,
          type: 'HEIGHT',
          height: { not: null }
        },
        orderBy: { recordedAt: 'asc' },
        select: { height: true, recordedAt: true }
      }),
      prisma.healthRecord.findMany({
        where: {
          babyId,
          type: 'VACCINE',
          vaccineName: { not: null }
        },
        orderBy: { recordedAt: 'desc' },
        select: {
          id: true,
          vaccineName: true,
          vaccineManufacturer: true,
          recordedAt: true,
          notes: true,
          vaccineDoseNumber: true,
          vaccineTotalDoses: true
        }
      }),
      prisma.healthRecord.findMany({
        where: {
          babyId,
          type: 'TOOTH_ERUPTION',
        },
        orderBy: [{ recordedAt: 'asc' }, { createdAt: 'asc' }],
        select: {
          id: true,
          recordedAt: true,
          createdAt: true,
          notes: true,
          toothEruptions: { select: { toothCode: true } },
        },
      }),
      prisma.healthRecord.findMany({
        where: {
          babyId,
          type: 'MEDICATION',
          medicationName: { not: null },
          recordedAt: {
            gte: rangeStart,
            lte: rangeEnd
          }
        },
        orderBy: { recordedAt: 'desc' },
        select: {
          id: true,
          medicationName: true,
          medicationDose: true,
          recordedAt: true,
          notes: true
        }
      }),
      prisma.memo.findMany({
        where: {
          babyId,
        },
        orderBy: { scheduledAt: 'desc' },
        select: {
          id: true,
          title: true,
          content: true,
          scheduledAt: true,
          completed: true,
          completedAt: true,
        }
      }),
    ])

    const weightTrend = allWeightRecords.flatMap(r => {
      if (r.weight == null) {
        return []
      }

      return {
        date: getBeijingDateStr(new Date(r.recordedAt)),
        recordedAt: r.recordedAt,
        weight: r.weight
      }
    })

    const heightTrend = allHeightRecords.flatMap(r => {
      if (r.height == null) {
        return []
      }

      return {
        date: getBeijingDateStr(new Date(r.recordedAt)),
        recordedAt: r.recordedAt,
        height: r.height
      }
    })

    return NextResponse.json({
      baby,
      todayStats: todayStats || statsMap.values().next().value,
      lastDays: Array.from(statsMap.values()).reverse(),
      totalStats,
      weightTrend,
      heightTrend,
      vaccineRecords: vaccineRecords.flatMap(record => {
        if (!record.vaccineName) {
          return []
        }

        return {
          id: record.id,
          vaccineName: record.vaccineName,
          vaccineManufacturer: record.vaccineManufacturer,
          date: getBeijingDateStr(new Date(record.recordedAt)),
          recordedAt: record.recordedAt,
          notes: record.notes,
          vaccineDoseNumber: record.vaccineDoseNumber,
          vaccineTotalDoses: record.vaccineTotalDoses
        }
      }),
      toothEruptionRecords: toothEruptionRecords.map(record => ({
        id: record.id,
        date: getBeijingDateStr(new Date(record.recordedAt)),
        recordedAt: record.recordedAt.toISOString(),
        createdAt: record.createdAt.toISOString(),
        notes: record.notes,
        toothEruptions: record.toothEruptions,
      })),
      medicationRecords: medicationRecords.flatMap(record => {
        if (!record.medicationName) {
          return []
        }

        return {
          id: record.id,
          medicationName: record.medicationName,
          medicationDose: record.medicationDose,
          date: getBeijingDateStr(new Date(record.recordedAt)),
          recordedAt: record.recordedAt,
          notes: record.notes
        }
      }),
      feedingIntervals,
      feedingHeatmap: (() => {
        const heatmap = new Map<string, number>()
        feedingRecords.forEach((record) => {
          const bjTime = new Date(new Date(record.startTime).getTime() + 8 * 60 * 60 * 1000)
          const date = getBeijingDateStr(new Date(record.startTime))
          const hour = bjTime.getUTCHours()
          const key = `${date}|${hour}`
          heatmap.set(key, (heatmap.get(key) || 0) + 1)
        })
        return Array.from(heatmap.entries()).map(([key, count]) => {
          const [date, hourStr] = key.split('|')
          return { date, hour: Number(hourStr), count }
        })
      })(),
      babyBirthDate: baby.birthDate ? getBeijingDateStr(new Date(baby.birthDate)) : null,
      babyGender: baby.gender || null,
      nightSleepTrend: sleepTrend.nights,
      sleepCycleTrend: sleepTrend.cycles,
      memoRecords: memoRecords.map(record => ({
        id: record.id,
        title: record.title,
        content: record.content,
        scheduledAt: record.scheduledAt.toISOString(),
        completed: record.completed,
        completedAt: record.completedAt?.toISOString() ?? null,
      })),
    }, { headers: noStoreHeaders })
  } catch (error) {
    logError('获取统计数据失败', error)
    return NextResponse.json({ error: '获取失败' }, { status: 500, headers: noStoreHeaders })
  }
}
