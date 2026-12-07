import { NextRequest, NextResponse } from 'next/server'
import { auth } from '@/lib/auth'
import { prisma } from '@/lib/prisma'
import { noStoreHeaders } from '@/lib/api-helpers'
import { buildUserActionKey, enforceRateLimit } from '@/lib/rate-limit'
import { getRateLimit } from '@/lib/rate-limit-config'
import { validateId, validateSameOrigin } from '@/lib/validation'
import { requireBabyAccess } from '@/lib/baby-access'
import { logError } from '@/lib/logger'

// DELETE /api/babies/[id]/invites/[inviteId] - revoke an invite code
export async function DELETE(
  request: NextRequest,
  { params }: { params: Promise<{ id: string; inviteId: string }> },
) {
  try {
    const { id, inviteId } = await params
    const session = await auth(request)
    if (!session?.user?.id) {
      return NextResponse.json({ error: '未授权' }, { status: 401, headers: noStoreHeaders })
    }

    const limit = enforceRateLimit({
      key: buildUserActionKey('baby-invite-revoke', session.user.id, request),
      ...getRateLimit('baby-invite-revoke'),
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

    if (!validateId(id).valid || !validateId(inviteId).valid) {
      return NextResponse.json({ error: '参数格式不正确' }, { status: 400, headers: noStoreHeaders })
    }

    const access = await requireBabyAccess(session.user.id, id, 'OWNER')
    if (!access.ok) {
      return NextResponse.json({ error: access.error }, { status: access.status, headers: noStoreHeaders })
    }

    const revoked = await prisma.babyInvite.updateMany({
      where: { id: inviteId, babyId: id, revokedAt: null },
      data: { revokedAt: new Date() },
    })
    if (revoked.count !== 1) {
      return NextResponse.json({ error: '邀请码不存在或已失效' }, { status: 404, headers: noStoreHeaders })
    }

    return NextResponse.json({ success: true }, { headers: noStoreHeaders })
  } catch (error) {
    logError('撤销邀请码失败', error)
    return NextResponse.json({ error: '撤销失败' }, { status: 500, headers: noStoreHeaders })
  }
}

