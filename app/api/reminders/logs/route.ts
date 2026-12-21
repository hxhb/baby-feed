import { NextRequest, NextResponse } from 'next/server'
import { auth } from '@/lib/auth'
import { prisma } from '@/lib/prisma'
import { getAccessibleBabyIds, requireBabyAccess } from '@/lib/baby-access'
import { buildUserActionKey, enforceRateLimit } from '@/lib/rate-limit'
import { getRateLimit } from '@/lib/rate-limit-config'
import { noStoreHeaders } from '@/lib/api-helpers'
import { validateSameOrigin } from '@/lib/validation'
import { logError } from '@/lib/logger'

/**
 * GET /api/reminders/logs
 * Query durable reminder execution logs.
 *
 * Query params:
 *   ruleId? - filter by specific reminder rule ID
 *   limit?  - max entries (default 50, max 100)
 *   offset? - pagination offset (default 0)
 */
export async function GET(request: NextRequest) {
  try {
    const session = await auth(request)
    if (!session?.user?.id) {
      return NextResponse.json({ error: '未授权' }, { status: 401, headers: noStoreHeaders })
    }

    const listRateLimit = enforceRateLimit({
      key: buildUserActionKey('reminder-logs-list', session.user.id, request),
      ...getRateLimit('reminder-logs-list'),
    })
    if (!listRateLimit.allowed) {
      return NextResponse.json(
        { error: '请求过于频繁，请稍后再试' },
        {
          status: 429,
          headers: {
            ...noStoreHeaders,
            'Retry-After': String(listRateLimit.retryAfterSeconds),
          },
        }
      )
    }

    const { searchParams } = new URL(request.url)
    const ruleId = searchParams.get('ruleId') || undefined
    const limit = Math.max(1, Math.min(Number.parseInt(searchParams.get('limit') || '50', 10) || 50, 100))
    const offset = Math.max(Number.parseInt(searchParams.get('offset') || '0', 10) || 0, 0)

    let where: Record<string, unknown>
    if (ruleId) {
      const rule = await prisma.reminderRule.findUnique({
        where: { id: ruleId },
        select: { babyId: true },
      })
      if (!rule) {
        return NextResponse.json({ logs: [], total: 0, offset, limit }, { headers: noStoreHeaders })
      }
      const access = await requireBabyAccess(session.user.id, rule.babyId)
      if (!access.ok) {
        return NextResponse.json({ error: access.error }, { status: access.status, headers: noStoreHeaders })
      }
      where = {
        ruleId,
        archivedAt: null,
      }
    } else {
      const babyIds = await getAccessibleBabyIds(session.user.id)
      where = {
        archivedAt: null,
        rule: { babyId: { in: babyIds } },
      }
    }
    const [rows, total] = await Promise.all([
      prisma.reminderExecution.findMany({
        where,
        include: { rule: { select: { name: true, triggerType: true, babyId: true } } },
        orderBy: { evaluatedAt: 'desc' },
        skip: offset,
        take: limit,
      }),
      prisma.reminderExecution.count({ where }),
    ])
    const logs = rows.map(row => ({
      id: row.id,
      timestamp: row.evaluatedAt.getTime(),
      source: 'reminder',
      userId: row.userId,
      groupKey: row.ruleId,
      groupLabel: row.rule.name,
      status: row.status === 'DISPATCHED' ? 'success' : row.status === 'FAILED' ? 'failed' : 'pending',
      summary: row.title ? `${row.rule.name} · ${row.title}` : row.rule.name,
      meta: {
        ruleId: row.ruleId,
        triggerType: row.rule.triggerType,
        babyId: row.rule.babyId,
        title: row.title,
        body: row.body,
        eventId: row.eventId,
        context: JSON.parse(row.context),
        error: row.errorMessage,
      },
    }))

    return NextResponse.json({
      logs,
      total,
      offset,
      limit,
    }, { headers: noStoreHeaders })
  } catch (error) {
    logError('获取提醒日志失败', error)
    return NextResponse.json({ error: '获取失败' }, { status: 500, headers: noStoreHeaders })
  }
}

/**
 * DELETE /api/reminders/logs
 * Clear reminder execution logs.
 *
 * Query params:
 *   ruleId? - clear logs for specific rule only; omit to clear all
 */
export async function DELETE(request: NextRequest) {
  try {
    const session = await auth(request)
    if (!session?.user?.id) {
      return NextResponse.json({ error: '未授权' }, { status: 401, headers: noStoreHeaders })
    }

    const originCheck = validateSameOrigin(request)
    if (!originCheck.valid) {
      return NextResponse.json({ error: originCheck.error }, { status: 403, headers: noStoreHeaders })
    }

    const deleteRateLimit = enforceRateLimit({
      key: buildUserActionKey('reminder-logs-delete', session.user.id, request),
      ...getRateLimit('reminder-logs-delete'),
    })
    if (!deleteRateLimit.allowed) {
      return NextResponse.json(
        { error: '操作过于频繁，请稍后再试' },
        {
          status: 429,
          headers: {
            ...noStoreHeaders,
            'Retry-After': String(deleteRateLimit.retryAfterSeconds),
          },
        }
      )
    }

    const { searchParams } = new URL(request.url)
    const ruleId = searchParams.get('ruleId') || undefined

    let deleteWhere: Record<string, unknown>
    if (ruleId) {
      const rule = await prisma.reminderRule.findUnique({
        where: { id: ruleId },
        select: { babyId: true },
      })
      if (!rule) {
        return NextResponse.json({ success: true, deleted: 0 }, { headers: noStoreHeaders })
      }
      const access = await requireBabyAccess(session.user.id, rule.babyId, 'EDITOR')
      if (!access.ok) {
        return NextResponse.json({ error: access.error }, { status: access.status, headers: noStoreHeaders })
      }
      deleteWhere = { ruleId, archivedAt: null }
    } else {
      const babyIds = await getAccessibleBabyIds(session.user.id, 'EDITOR')
      deleteWhere = { userId: session.user.id, archivedAt: null, rule: { babyId: { in: babyIds } } }
    }

    const result = await prisma.reminderExecution.updateMany({
      where: deleteWhere,
      data: { archivedAt: new Date() },
    })

    return NextResponse.json({ success: true, deleted: result.count }, { headers: noStoreHeaders })
  } catch (error) {
    logError('清理提醒日志失败', error)
    return NextResponse.json({ error: '清理失败' }, { status: 500, headers: noStoreHeaders })
  }
}
