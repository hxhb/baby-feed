import { NextRequest, NextResponse } from 'next/server'
import { auth } from '@/lib/auth'
import { prisma } from '@/lib/prisma'
import { noStoreHeaders } from '@/lib/api-helpers'
import { buildUserActionKey, enforceRateLimit } from '@/lib/rate-limit'
import { getRateLimit } from '@/lib/rate-limit-config'
import { validateId } from '@/lib/validation'
import { requireBabyAccess } from '@/lib/baby-access'
import { logError } from '@/lib/logger'

// GET /api/babies/[id]/members - list family members and active invites
export async function GET(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> },
) {
  try {
    const { id } = await params
    const session = await auth(request)
    if (!session?.user?.id) {
      return NextResponse.json({ error: '未授权' }, { status: 401, headers: noStoreHeaders })
    }

    const listRateLimit = enforceRateLimit({
      key: buildUserActionKey('baby-members-list', session.user.id, request),
      ...getRateLimit('baby-members-list'),
    })
    if (!listRateLimit.allowed) {
      return NextResponse.json({ error: '请求过于频繁，请稍后再试' }, {
        status: 429,
        headers: { ...noStoreHeaders, 'Retry-After': String(listRateLimit.retryAfterSeconds) },
      })
    }

    const idCheck = validateId(id, '婴儿ID')
    if (!idCheck.valid) {
      return NextResponse.json({ error: idCheck.error }, { status: 400, headers: noStoreHeaders })
    }

    const access = await requireBabyAccess(session.user.id, id)
    if (!access.ok) {
      return NextResponse.json({ error: access.error }, { status: access.status, headers: noStoreHeaders })
    }

    // Only owners may hand out invite codes: a member who can read an EDITOR
    // invite could re-share the baby and escalate someone else's access.
    const canManage = access.access.role === 'OWNER'

    const [members, invites] = await Promise.all([
      prisma.babyMember.findMany({
        where: { babyId: id },
        orderBy: [{ role: 'asc' }, { createdAt: 'asc' }],
        select: {
          id: true,
          userId: true,
          role: true,
          relationLabel: true,
          createdAt: true,
          user: { select: { name: true, email: true } },
        },
      }),
      canManage
        ? prisma.babyInvite.findMany({
          where: { babyId: id, revokedAt: null },
          orderBy: { createdAt: 'desc' },
          select: { id: true, code: true, role: true, expiresAt: true, maxUses: true, usedCount: true, createdAt: true },
        })
        : Promise.resolve([]),
    ])

    return NextResponse.json({
      babyId: id,
      role: access.access.role,
      canManage,
      members: members.map(member => ({
        id: member.id,
        userId: member.userId,
        name: member.user.name,
        email: member.user.email,
        role: member.role,
        relationLabel: member.relationLabel,
        createdAt: member.createdAt.toISOString(),
        isMe: member.userId === session.user.id,
      })),
      invites: invites.map(invite => ({
        ...invite,
        expiresAt: invite.expiresAt?.toISOString() ?? null,
        createdAt: invite.createdAt.toISOString(),
      })),
    }, { headers: noStoreHeaders })
  } catch (error) {
    logError('获取宝宝成员失败', error)
    return NextResponse.json({ error: '获取失败' }, { status: 500, headers: noStoreHeaders })
  }
}

