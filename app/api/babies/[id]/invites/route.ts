import { NextRequest, NextResponse } from 'next/server'
import crypto from 'crypto'
import { auth } from '@/lib/auth'
import { noStoreHeaders } from '@/lib/api-helpers'
import { buildUserActionKey, enforceRateLimit } from '@/lib/rate-limit'
import { getRateLimit } from '@/lib/rate-limit-config'
import { safeParseBody, validateId, validateSameOrigin } from '@/lib/validation'
import { requireBabyAccess, withBabyWrite } from '@/lib/baby-access'
import { logError } from '@/lib/logger'

import { isInviteRole } from '@/lib/invite'

// POST /api/babies/[id]/invites - create a share code
export async function POST(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> },
) {
  try {
    const { id } = await params
    const session = await auth(request)
    if (!session?.user?.id) {
      return NextResponse.json({ error: '未授权' }, { status: 401, headers: noStoreHeaders })
    }

    const createRateLimit = enforceRateLimit({
      key: buildUserActionKey('baby-invite-create', session.user.id, request),
      ...getRateLimit('baby-invite-create'),
    })
    if (!createRateLimit.allowed) {
      return NextResponse.json({ error: '操作过于频繁，请稍后再试' }, {
        status: 429,
        headers: { ...noStoreHeaders, 'Retry-After': String(createRateLimit.retryAfterSeconds) },
      })
    }

    const originCheck = validateSameOrigin(request)
    if (!originCheck.valid) {
      return NextResponse.json({ error: originCheck.error }, { status: 403, headers: noStoreHeaders })
    }

    const idCheck = validateId(id, '婴儿ID')
    if (!idCheck.valid) {
      return NextResponse.json({ error: idCheck.error }, { status: 400, headers: noStoreHeaders })
    }

    const access = await requireBabyAccess(session.user.id, id, 'OWNER')
    if (!access.ok) {
      return NextResponse.json({ error: access.error }, { status: access.status, headers: noStoreHeaders })
    }

    const { data: body, error } = await safeParseBody(request)
    if (!body) return NextResponse.json({ error }, { status: 400, headers: noStoreHeaders })
    const { role = 'EDITOR', expiresInDays = 7 } = body
    if (!isInviteRole(role)) {
      return NextResponse.json({ error: '邀请角色必须为 EDITOR 或 VIEWER' }, { status: 400, headers: noStoreHeaders })
    }
    if (typeof expiresInDays !== 'number' || !Number.isInteger(expiresInDays) || expiresInDays < 1 || expiresInDays > 30) {
      return NextResponse.json({ error: '有效期必须为 1 至 30 天的整数' }, { status: 400, headers: noStoreHeaders })
    }

    const invite = await withBabyWrite(access.access, 'OWNER', tx => tx.babyInvite.create({
      data: {
        babyId: id,
        code: crypto.randomBytes(6).toString('hex'),
        role,
        createdBy: session.user.id,
        expiresAt: new Date(Date.now() + expiresInDays * 24 * 60 * 60 * 1000),
        maxUses: 0,
      },
      select: { id: true, code: true, role: true, expiresAt: true, maxUses: true, usedCount: true },
    }))
    if (!invite) return NextResponse.json({ error: '成员权限已变更' }, { status: 403, headers: noStoreHeaders })

    return NextResponse.json({
      ...invite,
      expiresAt: invite.expiresAt?.toISOString() ?? null,
    }, { status: 201, headers: noStoreHeaders })
  } catch (error) {
    logError('创建邀请码失败', error)
    return NextResponse.json({ error: '创建失败' }, { status: 500, headers: noStoreHeaders })
  }
}

