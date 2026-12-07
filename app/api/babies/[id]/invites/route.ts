import { NextRequest, NextResponse } from 'next/server'
import crypto from 'crypto'
import { auth } from '@/lib/auth'
import { prisma } from '@/lib/prisma'
import { noStoreHeaders } from '@/lib/api-helpers'
import { buildUserActionKey, enforceRateLimit } from '@/lib/rate-limit'
import { getRateLimit } from '@/lib/rate-limit-config'
import { safeParseBody, validateId, validateSameOrigin } from '@/lib/validation'
import { requireBabyAccess } from '@/lib/baby-access'
import { logError } from '@/lib/logger'

const INVITE_ROLES = ['EDITOR', 'VIEWER'] as const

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

    const { data: body } = await safeParseBody(request)
    const requestedRole = typeof body?.role === 'string' ? body.role : 'EDITOR'
    const role = (INVITE_ROLES as readonly string[]).includes(requestedRole) ? requestedRole : 'EDITOR'
    const expiresInDays = typeof body?.expiresInDays === 'number' && body.expiresInDays > 0
      ? Math.min(body.expiresInDays, 30)
      : 7

    const invite = await prisma.babyInvite.create({
      data: {
        babyId: id,
        code: crypto.randomBytes(6).toString('hex'),
        role,
        createdBy: session.user.id,
        expiresAt: new Date(Date.now() + expiresInDays * 24 * 60 * 60 * 1000),
        maxUses: 0,
      },
      select: { id: true, code: true, role: true, expiresAt: true, maxUses: true, usedCount: true },
    })

    return NextResponse.json({
      ...invite,
      expiresAt: invite.expiresAt?.toISOString() ?? null,
    }, { status: 201, headers: noStoreHeaders })
  } catch (error) {
    logError('创建邀请码失败', error)
    return NextResponse.json({ error: '创建失败' }, { status: 500, headers: noStoreHeaders })
  }
}

