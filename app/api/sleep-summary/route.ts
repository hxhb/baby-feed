import { NextRequest, NextResponse } from 'next/server'
import { auth } from '@/lib/auth'
import { prisma } from '@/lib/prisma'
import { validateId, validateDateOnlyString } from '@/lib/validation'
import { buildUserActionKey, enforceRateLimit } from '@/lib/rate-limit'
import { getRateLimit } from '@/lib/rate-limit-config'
import { noStoreHeaders, getBeijingDayRange } from '@/lib/api-helpers'
import { buildMergedDaySleepSegments } from '@/lib/stats-query'
import { logError } from '@/lib/logger'
import { requireBabyAccess } from '@/lib/baby-access'

export async function GET(request: NextRequest) {
  try {
    const session = await auth(request)
    if (!session?.user) {
      return NextResponse.json({ error: '未授权' }, { status: 401, headers: noStoreHeaders })
    }

    const rateLimit = enforceRateLimit({
      key: buildUserActionKey('sleep-summary', session.user.id, request),
      ...getRateLimit('sleep-summary'),
    })
    if (!rateLimit.allowed) {
      return NextResponse.json({ error: '请求过于频繁，请稍后再试' }, {
        status: 429,
        headers: {
          ...noStoreHeaders,
          'Retry-After': String(rateLimit.retryAfterSeconds),
        },
      })
    }

    const { searchParams } = new URL(request.url)
    const babyId = searchParams.get('babyId')
    const date = searchParams.get('date')

    if (!babyId || !date) {
      return NextResponse.json({ error: '缺少必要参数 babyId 和 date' }, { status: 400, headers: noStoreHeaders })
    }

    const idCheck = validateId(babyId, 'babyId')
    if (!idCheck.valid) {
      return NextResponse.json({ error: idCheck.error }, { status: 400, headers: noStoreHeaders })
    }

    const dateCheck = validateDateOnlyString(date, '日期')
    if (!dateCheck.valid) {
      return NextResponse.json({ error: dateCheck.error }, { status: 400, headers: noStoreHeaders })
    }

    const access = await requireBabyAccess(session.user.id, babyId)
    if (!access.ok) {
      return NextResponse.json({ error: access.error }, { status: access.status, headers: noStoreHeaders })
    }
    const { start, end } = getBeijingDayRange(date)

    // Query all SLEEP records that touch this day:
    // - recordedAt (=sleepEndTime) falls in range → record ends on this day
    // - sleepStartTime falls in range → record starts on this day
    const records = await prisma.healthRecord.findMany({
      where: {
        babyId,
        type: 'SLEEP',
        OR: [
          { recordedAt: { gte: start, lte: end } },
          { sleepStartTime: { gte: start, lte: end } },
          { sleepStartTime: { lte: end }, sleepEndTime: { gt: start } },
        ],
      },
      orderBy: { sleepStartTime: 'asc' },
      select: {
        id: true,
        sleepStartTime: true,
        sleepEndTime: true,
        sleepQuality: true,
        notes: true,
      },
    })

    const { totalMinutes, count, segments } = buildMergedDaySleepSegments(records, date)

    return NextResponse.json({
      date,
      totalMinutes,
      count,
      segments,
    }, { headers: noStoreHeaders })
  } catch (error) {
    logError('获取睡眠摘要失败', error)
    return NextResponse.json({ error: '获取失败' }, { status: 500, headers: noStoreHeaders })
  }
}
