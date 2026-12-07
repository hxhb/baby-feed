import { NextRequest, NextResponse } from 'next/server'
import { prisma } from '@/lib/prisma'
import { hashRssToken, isRssToken } from '@/lib/rss-token'
import { renderFeedingRss, rssDateRange } from '@/lib/feeding-rss'
import { noStoreHeaders } from '@/lib/api-helpers'
import { buildIpActionKey, enforceRateLimit } from '@/lib/rate-limit'
import { validateId } from '@/lib/validation'
import { logError } from '@/lib/logger'
import { getRateLimit } from '@/lib/rate-limit-config'
import { renderFeedingRssPage } from '@/lib/feeding-rss-page'
import { rssResponseFormat } from '@/lib/rss-format'
import { groupToothEruptionsByRecord } from '@/lib/tooth-eruptions'

export const dynamic = 'force-dynamic'
export const runtime = 'nodejs'

const headers = {
  ...noStoreHeaders,
  'Cache-Control': 'private, no-store, max-age=0',
  'Referrer-Policy': 'no-referrer',
  'X-Robots-Tag': 'noindex, nofollow, noarchive',
  'X-Content-Type-Options': 'nosniff',
  'Vary': 'Accept, Origin',
}

export async function GET(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const limit = enforceRateLimit({ key: buildIpActionKey('rss-read', request), ...getRateLimit('rss-read') })
  if (!limit.allowed) {
    return new NextResponse('请求过于频繁', { status: 429, headers: { ...headers, 'Retry-After': String(limit.retryAfterSeconds) } })
  }
  try {
    const { id } = await params
    const token = request.nextUrl.searchParams.get('token')
    // Authentication is mandatory even for an otherwise logged-in browser.
    if (!isRssToken(token) || !validateId(id).valid) return new NextResponse('订阅不可用或密钥无效', { status: 401, headers })
    const subscription = await prisma.rssSubscription.findFirst({
      where: { id, tokenHash: hashRssToken(token), active: true },
      include: { baby: { select: { id: true, name: true, createdBy: true } } },
    })
    if (!subscription) {
      return new NextResponse('订阅不可用或密钥无效', { status: 401, headers })
    }
    const membership = await prisma.babyMember.findUnique({
      where: { babyId_userId: { babyId: subscription.babyId, userId: subscription.userId } },
      select: { id: true },
    })
    if (!membership && subscription.baby.createdBy !== subscription.userId) {
      return new NextResponse('订阅不可用或密钥无效', { status: 401, headers })
    }
    const now = new Date()
    const { rangeStart, rangeEnd } = rssDateRange(subscription, now)
    const [records, healthRecords, toothRows] = await Promise.all([prisma.feedingRecord.findMany({
      where: { babyId: subscription.babyId, startTime: { gte: rangeStart, lt: rangeEnd } },
      select: { type: true, startTime: true, leftBreastDuration: true, rightBreastDuration: true, breastMilkAmount: true, formulaAmount: true, solidFoodName: true, solidFoodAmount: true, adGiven: true, notes: true },
      orderBy: [{ startTime: 'asc' }, { id: 'asc' }],
    }), prisma.healthRecord.findMany({
      where: {
        babyId: subscription.babyId,
        OR: [
          { recordedAt: { gte: rangeStart, lt: rangeEnd } },
          { type: 'SLEEP', sleepStartTime: { lt: rangeEnd }, OR: [{ sleepEndTime: { gt: rangeStart } }, { sleepEndTime: null }] },
          // Growth is measured irregularly; keep dated context without borrowing future values.
          { type: { in: ['WEIGHT', 'HEIGHT'] }, recordedAt: { lt: rangeEnd } },
        ],
      },
      select: {
        id: true,
        type: true, recordedAt: true, weight: true, height: true, temperature: true,
        diaperType: true, diaperStatus: true, sleepStartTime: true, sleepEndTime: true, sleepQuality: true,
        adGiven: true, vitaminDGiven: true, medicationName: true, medicationDose: true,
        vaccineName: true, vaccineManufacturer: true, vaccineDoseNumber: true, vaccineTotalDoses: true,
        customName: true, notes: true,
      },
      orderBy: [{ recordedAt: 'asc' }, { id: 'asc' }],
    }), prisma.toothEruption.findMany({
      where: { babyId: subscription.babyId },
      select: { healthRecordId: true, toothCode: true },
    })])
    const toothByRecord = groupToothEruptionsByRecord(toothRows)
    const healthRecordsWithTeeth = healthRecords.map(record => ({
      ...record,
      toothEruptions: toothByRecord.get(record.id) ?? [],
    }))
    const options = { subscription, baby: subscription.baby, records, healthRecords: healthRecordsWithTeeth, siteUrl: process.env.NEXTAUTH_URL || request.nextUrl.origin, now }
    const format = rssResponseFormat(request.nextUrl.searchParams.get('format'), request.headers.get('accept'))
    const body = format === 'html' ? renderFeedingRssPage(options) : renderFeedingRss(options)
    return new NextResponse(body, { headers: { ...headers, 'Content-Type': format === 'html' ? 'text/html; charset=utf-8' : 'application/rss+xml; charset=utf-8' } })
  } catch (error) {
    logError('生成喂养 RSS 失败', error instanceof Error ? error.name : 'UnknownError')
    return new NextResponse('生成订阅失败', { status: 500, headers })
  }
}
