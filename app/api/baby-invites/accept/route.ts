import { NextRequest, NextResponse } from 'next/server'
import { auth } from '@/lib/auth'
import { prisma } from '@/lib/prisma'
import { noStoreHeaders } from '@/lib/api-helpers'
import { buildUserActionKey, enforceRateLimit } from '@/lib/rate-limit'
import { getRateLimit } from '@/lib/rate-limit-config'
import { safeParseBody, validateSameOrigin } from '@/lib/validation'
import { logError } from '@/lib/logger'

const INVITE_CODE_REGEX = /^[a-f0-9]{12}$/

// POST /api/baby-invites/accept - join a baby through a share code
export async function POST(request: NextRequest) {
  try {
    const session = await auth(request)
    if (!session?.user?.id) {
      return NextResponse.json({ error: '未授权' }, { status: 401, headers: noStoreHeaders })
    }

    const limit = enforceRateLimit({
      key: buildUserActionKey('baby-invite-accept', session.user.id, request),
      ...getRateLimit('baby-invite-accept'),
    })
    if (!limit.allowed) {
      return NextResponse.json({ error: '操作过于频繁，请稍后再试' }, {
        status: 429,
        headers: { ...noStoreHeaders, 'Retry-After': String(limit.retryAfterSeconds) },
      })
    }

    const originCheck = validateSameOrigin(request)
    if (!originCheck.valid) {
      return NextResponse.json({ error: originCheck.error }, { status: 403, headers: noStoreHeaders })
    }

    const { data: body } = await safeParseBody(request)
    const rawCode = typeof body?.code === 'string' ? body.code.trim().toLowerCase() : ''
    if (!INVITE_CODE_REGEX.test(rawCode)) {
      return NextResponse.json({ error: '邀请码格式不正确' }, { status: 400, headers: noStoreHeaders })
    }

    const invite = await prisma.babyInvite.findUnique({
      where: { code: rawCode },
      include: { baby: { select: { id: true, name: true } } },
    })

    if (!invite || invite.revokedAt || (invite.expiresAt && invite.expiresAt < new Date())) {
      return NextResponse.json({ error: '邀请码已失效' }, { status: 404, headers: noStoreHeaders })
    }
    if (invite.maxUses > 0 && invite.usedCount >= invite.maxUses) {
      return NextResponse.json({ error: '邀请码使用次数已达上限' }, { status: 409, headers: noStoreHeaders })
    }

    const existing = await prisma.babyMember.findUnique({
      where: { babyId_userId: { babyId: invite.babyId, userId: session.user.id } },
      select: { id: true },
    })

    if (!existing) {
      await prisma.$transaction(async tx => {
        await tx.babyMember.create({
          data: {
            babyId: invite.babyId,
            userId: session.user.id,
            role: invite.role,
            invitedBy: invite.createdBy,
          },
        })
        await tx.babyInvite.update({
          where: { id: invite.id },
          data: { usedCount: { increment: 1 } },
        })
      })
    }

    return NextResponse.json({
      babyId: invite.baby.id,
      name: invite.baby.name,
      role: existing ? null : invite.role,
      alreadyMember: Boolean(existing),
    }, { headers: noStoreHeaders })
  } catch (error) {
    logError('加入共享宝宝失败', error)
    return NextResponse.json({ error: '加入失败' }, { status: 500, headers: noStoreHeaders })
  }
}

