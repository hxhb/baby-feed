import { NextRequest, NextResponse } from 'next/server'
import { auth } from '@/lib/auth'
import { noStoreHeaders } from '@/lib/api-helpers'
import { buildUserActionKey, enforceRateLimit } from '@/lib/rate-limit'
import { getRateLimit } from '@/lib/rate-limit-config'
import { safeParseBody, validateId, validateSameOrigin, validateString } from '@/lib/validation'
import { BABY_ROLES, requireBabyAccess, withBabyWrite } from '@/lib/baby-access'
import { logError } from '@/lib/logger'
import { checkUserTextContent } from '@/lib/wechat-security'

// PATCH /api/babies/[id]/members/[userId] - change role or relation label
export async function PATCH(
  request: NextRequest,
  { params }: { params: Promise<{ id: string; userId: string }> },
) {
  try {
    const { id, userId } = await params
    const session = await auth(request)
    if (!session?.user?.id) {
      return NextResponse.json({ error: '未授权' }, { status: 401, headers: noStoreHeaders })
    }

    const limit = enforceRateLimit({
      key: buildUserActionKey('baby-members-update', session.user.id, request),
      ...getRateLimit('baby-members-update'),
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

    if (!validateId(id).valid || !validateId(userId).valid) {
      return NextResponse.json({ error: '参数格式不正确' }, { status: 400, headers: noStoreHeaders })
    }

    const access = await requireBabyAccess(session.user.id, id, 'OWNER')
    if (!access.ok) {
      return NextResponse.json({ error: access.error }, { status: access.status, headers: noStoreHeaders })
    }

    const { data: body } = await safeParseBody(request)
    if (!body) {
      return NextResponse.json({ error: '请求体格式不正确' }, { status: 400, headers: noStoreHeaders })
    }

    const updateData: { role?: string; relationLabel?: string | null } = {}

    if (body.role !== undefined) {
      if (typeof body.role !== 'string' || !(BABY_ROLES as readonly string[]).includes(body.role)) {
        return NextResponse.json({ error: '角色无效' }, { status: 400, headers: noStoreHeaders })
      }
      updateData.role = body.role
    }

    if (body.relationLabel !== undefined) {
      if (body.relationLabel === null) {
        updateData.relationLabel = null
      } else {
        const labelCheck = validateString(body.relationLabel, '称谓', 20)
        if (!labelCheck.valid) {
          return NextResponse.json({ error: labelCheck.error }, { status: 400, headers: noStoreHeaders })
        }
        updateData.relationLabel = String(body.relationLabel).trim()
      }
    }

    if (Object.keys(updateData).length === 0) {
      return NextResponse.json({ error: '没有需要更新的字段' }, { status: 400, headers: noStoreHeaders })
    }

    if (updateData.relationLabel) {
      const moderation = await checkUserTextContent(session.user.id, [updateData.relationLabel], 1)
      if (!moderation.ok) {
        return NextResponse.json({ error: moderation.reason }, { status: 400, headers: noStoreHeaders })
      }
    }

    const member = await withBabyWrite(access.access, 'OWNER', async tx => {
      const target = await tx.babyMember.findUnique({
        where: { babyId_userId: { babyId: id, userId } },
        select: { role: true },
      })
      if (!target) throw new Error('MEMBER_NOT_FOUND')

      if (target.role === 'OWNER' && updateData.role && updateData.role !== 'OWNER') {
        const owners = await tx.babyMember.count({ where: { babyId: id, role: 'OWNER' } })
        if (owners <= 1) throw new Error('LAST_OWNER')
        await tx.babyInvite.updateMany({
          where: { babyId: id, createdBy: userId, revokedAt: null },
          data: { revokedAt: new Date() },
        })
      }

      return tx.babyMember.update({
        where: { babyId_userId: { babyId: id, userId } },
        data: updateData,
        select: { id: true, userId: true, role: true, relationLabel: true },
      })
    })

    if (!member) return NextResponse.json({ error: '成员权限已变更' }, { status: 403, headers: noStoreHeaders })
    return NextResponse.json(member, { headers: noStoreHeaders })
  } catch (error) {
    if (error instanceof Error && error.message === 'MEMBER_NOT_FOUND') {
      return NextResponse.json({ error: '成员不存在' }, { status: 404, headers: noStoreHeaders })
    }
    if (error instanceof Error && error.message === 'LAST_OWNER') {
      return NextResponse.json({ error: '至少需要保留一位所有者' }, { status: 409, headers: noStoreHeaders })
    }
    logError('更新家庭成员失败', error)
    return NextResponse.json({ error: '更新失败' }, { status: 500, headers: noStoreHeaders })
  }
}

// DELETE /api/babies/[id]/members/[userId] - remove a member, or leave the baby (self)
export async function DELETE(
  request: NextRequest,
  { params }: { params: Promise<{ id: string; userId: string }> },
) {
  try {
    const { id, userId } = await params
    const session = await auth(request)
    if (!session?.user?.id) {
      return NextResponse.json({ error: '未授权' }, { status: 401, headers: noStoreHeaders })
    }

    const limit = enforceRateLimit({
      key: buildUserActionKey('baby-members-update', session.user.id, request),
      ...getRateLimit('baby-members-update'),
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

    if (!validateId(id).valid || !validateId(userId).valid) {
      return NextResponse.json({ error: '参数格式不正确' }, { status: 400, headers: noStoreHeaders })
    }

    const isSelf = userId === session.user.id
    const access = await requireBabyAccess(session.user.id, id, isSelf ? 'VIEWER' : 'OWNER')
    if (!access.ok) {
      return NextResponse.json({ error: access.error }, { status: access.status, headers: noStoreHeaders })
    }

    const removed = await withBabyWrite(access.access, isSelf ? 'VIEWER' : 'OWNER', async tx => {
      const target = await tx.babyMember.findUnique({
        where: { babyId_userId: { babyId: id, userId } },
        select: { role: true },
      })
      if (!target) throw new Error('MEMBER_NOT_FOUND')

      const totalMembers = await tx.babyMember.count({ where: { babyId: id } })
      if (totalMembers <= 1) throw new Error('LAST_MEMBER')

      if (target.role === 'OWNER') {
        const owners = await tx.babyMember.count({ where: { babyId: id, role: 'OWNER' } })
        if (owners <= 1) throw new Error('LAST_OWNER_LEAVE')
      }

      await tx.babyMember.delete({ where: { babyId_userId: { babyId: id, userId } } })
      await tx.babyInvite.updateMany({
        where: { babyId: id, createdBy: userId, revokedAt: null },
        data: { revokedAt: new Date() },
      })
      await tx.rssSubscription.updateMany({ where: { babyId: id, userId }, data: { active: false } })
      await tx.user.updateMany({ where: { id: userId, activeBabyId: id }, data: { activeBabyId: null } })

      const baby = await tx.baby.findUnique({ where: { id }, select: { createdBy: true } })
      if (baby?.createdBy === userId) {
        const nextOwner = await tx.babyMember.findFirst({
          where: { babyId: id, role: 'OWNER' },
          orderBy: { createdAt: 'asc' },
          select: { userId: true },
        })
        if (nextOwner) {
          await tx.baby.updateMany({ where: { id }, data: { createdBy: nextOwner.userId } })
        }
      }
    })

    if (removed === null) return NextResponse.json({ error: '成员权限已变更' }, { status: 403, headers: noStoreHeaders })
    return NextResponse.json({ success: true }, { headers: noStoreHeaders })
  } catch (error) {
    if (error instanceof Error && error.message === 'MEMBER_NOT_FOUND') {
      return NextResponse.json({ error: '成员不存在' }, { status: 404, headers: noStoreHeaders })
    }
    if (error instanceof Error && error.message === 'LAST_MEMBER') {
      return NextResponse.json({ error: '这是宝宝唯一的成员，请直接删除宝宝' }, { status: 409, headers: noStoreHeaders })
    }
    if (error instanceof Error && error.message === 'LAST_OWNER_LEAVE') {
      return NextResponse.json({ error: '请先转让所有者再退出共享' }, { status: 409, headers: noStoreHeaders })
    }
    logError('移除家庭成员失败', error)
    return NextResponse.json({ error: '操作失败' }, { status: 500, headers: noStoreHeaders })
  }
}

