import { NextRequest, NextResponse } from 'next/server'
import { auth } from '@/lib/auth'
import { prisma } from '@/lib/prisma'
import { validateId, validateDateOnlyString } from '@/lib/validation'
import { buildUserActionKey, enforceRateLimit } from '@/lib/rate-limit'
import { getRateLimit } from '@/lib/rate-limit-config'
import { noStoreHeaders, getBeijingDayRange, getBeijingDateStr } from '@/lib/api-helpers'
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

    const dayStartMs = start.getTime()
    const dayEndMs = end.getTime()

    // Build segments: for each record, extract only the portion within the requested day.
    type DayInterval = {
      startMs: number
      endMs: number
      recordStartMs: number
      recordEndMs: number
      record: (typeof records)[number]
    }

    const clipped: DayInterval[] = []

    for (const record of records) {
      if (!record.sleepStartTime || !record.sleepEndTime) continue

      const recordStartMs = record.sleepStartTime.getTime()
      const recordEndMs = record.sleepEndTime.getTime()
      if (recordEndMs <= recordStartMs) continue

      const startMs = Math.max(recordStartMs, dayStartMs)
      const endMs = Math.min(recordEndMs, dayEndMs + 1) // +1 to include 23:59:59.999
      if (endMs <= startMs) continue

      clipped.push({ startMs, endMs, recordStartMs, recordEndMs, record })
    }

    // 同一段睡眠可能被记录两次，或忘记点结束后又补录了一条；先按墙钟时间取并集，
    // 重叠的时间只计一次，否则一天的睡眠时长会翻倍。
    clipped.sort((a, b) => a.startMs - b.startMs || b.endMs - a.endMs)

    const merged: DayInterval[] = []
    for (const interval of clipped) {
      const last = merged[merged.length - 1]
      if (last && interval.startMs <= last.endMs) {
        last.startMs = Math.min(last.startMs, interval.startMs)
        last.endMs = Math.max(last.endMs, interval.endMs)
        last.recordStartMs = Math.min(last.recordStartMs, interval.recordStartMs)
        last.recordEndMs = Math.max(last.recordEndMs, interval.recordEndMs)
        continue
      }
      merged.push({ ...interval })
    }

    const segments: Array<{
      id: string
      sleepStart: string | null
      sleepEnd: string | null
      segmentStart: string
      segmentEnd: string
      segmentMinutes: number
      quality: string | null
      note: string | null
      isFullRecord: boolean
    }> = []

    let totalMinutes = 0
    let count = 0

    for (const interval of merged) {
      const minutes = Math.round((interval.endMs - interval.startMs) / 60000)
      if (minutes <= 0) continue

      segments.push({
        id: interval.record.id,
        sleepStart: new Date(interval.recordStartMs).toISOString(),
        sleepEnd: new Date(interval.recordEndMs).toISOString(),
        segmentStart: new Date(interval.startMs).toISOString(),
        segmentEnd: new Date(interval.endMs).toISOString(),
        segmentMinutes: minutes,
        quality: interval.record.sleepQuality,
        note: interval.record.notes?.trim() || null,
        isFullRecord: getBeijingDateStr(new Date(interval.recordStartMs)) === date
          && getBeijingDateStr(new Date(interval.recordEndMs)) === date,
      })

      totalMinutes += minutes
      count += 1
    }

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
