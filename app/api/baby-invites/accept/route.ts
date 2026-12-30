import { NextRequest, NextResponse } from 'next/server'
import { auth } from '@/lib/auth'
import { prisma } from '@/lib/prisma'
import { noStoreHeaders } from '@/lib/api-helpers'
import { buildUserActionKey, enforceRateLimit } from '@/lib/rate-limit'
import { getRateLimit } from '@/lib/rate-limit-config'
import { safeParseBody, validateSameOrigin } from '@/lib/validation'
import { logError } from '@/lib/logger'

import { FAMILY_INVITE_CODE, joinBabyByInvite } from '@/lib/invite'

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
    if (!FAMILY_INVITE_CODE.test(rawCode)) {
      return NextResponse.json({ error: '邀请码格式不正确' }, { status: 400, headers: noStoreHeaders })
    }

    const result = await prisma.$transaction(tx => joinBabyByInvite(tx, rawCode, session.user.id))
    return NextResponse.json(result, { headers: noStoreHeaders })
  } catch (error) {
    if (error instanceof Error && error.message === 'INVITE_INVALID') {
      return NextResponse.json({ error: '邀请码已失效' }, { status: 404, headers: noStoreHeaders })
    }
    if (error instanceof Error && error.message === 'INVITE_CONFLICT') {
      return NextResponse.json({ error: '邀请码使用次数已达上限' }, { status: 409, headers: noStoreHeaders })
    }

    logError('加入共享宝宝失败', error)
    return NextResponse.json({ error: '加入失败' }, { status: 500, headers: noStoreHeaders })
  }
}

