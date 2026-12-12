import { NextRequest, NextResponse } from 'next/server'
import { auth } from '@/lib/auth'
import { prisma } from '@/lib/prisma'
import { validateId, validateDateOnlyString } from '@/lib/validation'
import { buildUserActionKey, enforceRateLimit } from '@/lib/rate-limit'
import { getRateLimit } from '@/lib/rate-limit-config'
import { noStoreHeaders, getBeijingDayRange, buildSleepAwareOrClause } from '@/lib/api-helpers'
import { calculateMergedDaySleep } from '@/lib/sleep-trend'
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

    const access = await requireBabyAccess(session.user.id, babyId)
    if (!access.ok) {
      return NextResponse.json({ error: access.error }, { status: access.status, headers: noStoreHeaders })
    }

    const baby = await prisma.baby.findUnique({ where: { id: babyId } })

    if (!baby) {
      return NextResponse.json({ error: '婴儿不存在' }, { status: 404, headers: noStoreHeaders })
    }

    const { start: dayStart, end: dayEnd } = getBeijingDayRange(dateStr)

    const feedingRecords = await prisma.feedingRecord.findMany({
      where: {
        babyId,
        startTime: {
          gte: dayStart,
          lte: dayEnd
        }
      }
    })

    const healthRecords = await prisma.healthRecord.findMany({
      where: {
        babyId,
        OR: buildSleepAwareOrClause(dayStart, dayEnd),
      },
      orderBy: { recordedAt: 'desc' },
    })

    const breastRecords = feedingRecords.filter(r => r.type === 'BREAST_MILK')
    const breastBottleRecords = feedingRecords.filter(r => r.type === 'BREAST_MILK_BOTTLE')
    const formulaRecords = feedingRecords.filter(r => r.type === 'FORMULA')
    const solidFoodRecords = feedingRecords.filter(r => r.type === 'SOLID_FOOD')
    const dayScopedHealth = healthRecords.filter(r => {
      const t = r.recordedAt.getTime()
      return t >= dayStart.getTime() && t <= dayEnd.getTime()
    })
    const mergedDaySleep = calculateMergedDaySleep(
      healthRecords
        .filter((record): record is typeof record & { sleepStartTime: Date } => record.type === 'SLEEP' && record.sleepStartTime !== null)
        .map((record) => ({
          id: record.id,
          startTime: record.sleepStartTime,
          endTime: record.sleepEndTime,
          quality: record.sleepQuality,
          notes: record.notes,
        })),
      dateStr,
    )
    const sleepDurationMinutes = mergedDaySleep.totalMinutes
    const sleepCount = mergedDaySleep.count

    const dayStats = {
      date: dateStr,
      breastFeedingCount: breastRecords.length,
      totalBreastDuration: breastRecords.reduce(
        (sum, r) => sum + (r.leftBreastDuration || 0) + (r.rightBreastDuration || 0),
        0
      ),
      breastBottleCount: breastBottleRecords.length,
      totalBreastMilkAmount: breastBottleRecords.reduce(
        (sum, r) => sum + (r.breastMilkAmount || 0),
        0
      ),
      formulaCount: formulaRecords.length,
      totalFormulaAmount: formulaRecords.reduce(
        (sum, r) => sum + (r.formulaAmount || 0),
        0
      ),
      solidFoodCount: solidFoodRecords.length,
      adGiven: dayScopedHealth.some(r => r.type === 'AD_VITAMIN' && r.adGiven),
      vitaminDGiven: dayScopedHealth.some(r => r.type === 'AD_VITAMIN' && r.vitaminDGiven),
      peeCount: dayScopedHealth.filter(r => r.type === 'DIAPER' && (r.diaperType === 'PEE' || r.diaperType === 'BOTH')).length,
      poopCount: dayScopedHealth.filter(r => r.type === 'DIAPER' && (r.diaperType === 'POOP' || r.diaperType === 'BOTH')).length,
      sleepDurationMinutes,
      sleepCount,
      weight: dayScopedHealth.find(r => r.type === 'WEIGHT' && typeof r.weight === 'number')?.weight,
      height: dayScopedHealth.find(r => r.type === 'HEIGHT' && typeof r.height === 'number')?.height,
      temperature: dayScopedHealth.find(r => r.type === 'TEMPERATURE' && typeof r.temperature === 'number')?.temperature
    }

    return NextResponse.json(dayStats, { headers: noStoreHeaders })
  } catch (error) {
    logError('获取单日统计失败', error)
    return NextResponse.json({ error: '获取失败' }, { status: 500, headers: noStoreHeaders })
  }
}
