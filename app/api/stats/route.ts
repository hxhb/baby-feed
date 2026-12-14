import { NextRequest, NextResponse } from 'next/server'
import { auth } from '@/lib/auth'
import { validateId } from '@/lib/validation'
import { buildUserActionKey, enforceRateLimit } from '@/lib/rate-limit'
import { getRateLimit } from '@/lib/rate-limit-config'
import { noStoreHeaders, getBeijingTodayStr, getBeijingDaysAgoStr } from '@/lib/api-helpers'
import { parseIncludeHistory } from '@/lib/stats-query'
import { getBabyStatsReport } from '@/lib/stats-service'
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
    const includeHistoryCheck = parseIncludeHistory(searchParams.get('includeHistory'))
    if (!includeHistoryCheck.valid) {
      return NextResponse.json({ error: includeHistoryCheck.error }, { status: 400, headers: noStoreHeaders })
    }
    const includeHistory = includeHistoryCheck.includeHistory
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

    const report = await getBabyStatsReport(babyId, {
      startDateStr,
      endDateStr,
      todayStr,
      includeHistory,
    })

    if (!report) {
      return NextResponse.json({ error: '婴儿不存在' }, { status: 404, headers: noStoreHeaders })
    }

    return NextResponse.json(report, { headers: noStoreHeaders })
  } catch (error) {
    logError('获取统计数据失败', error)
    return NextResponse.json({ error: '获取失败' }, { status: 500, headers: noStoreHeaders })
  }
}
