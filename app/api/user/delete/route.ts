import { NextRequest, NextResponse } from 'next/server'
import bcrypt from 'bcryptjs'
import { auth, invalidateUserCache } from '@/lib/auth'
import { prisma } from '@/lib/prisma'
import { buildUserActionKey, enforceRateLimit } from '@/lib/rate-limit'
import { getRateLimit } from '@/lib/rate-limit-config'
import { safeParseBody, validateSameOrigin } from '@/lib/validation'
import { noStoreHeaders } from '@/lib/api-helpers'
import { logError } from '@/lib/logger'

// DELETE /api/user/delete - 注销账户（删除用户及所有关联数据）
export async function DELETE(request: NextRequest) {
  try {
    const session = await auth(request)
    if (!session) {
      return NextResponse.json({ error: '未授权' }, { status: 401, headers: noStoreHeaders })
    }

    const originCheck = validateSameOrigin(request)
    if (!originCheck.valid) {
      return NextResponse.json({ error: originCheck.error }, { status: 403, headers: noStoreHeaders })
    }

    const deleteAccountRateLimit = enforceRateLimit({
      key: buildUserActionKey('user-delete-account', session.user.id, request),
      ...getRateLimit('user-delete-account'),
    })
    if (!deleteAccountRateLimit.allowed) {
      return NextResponse.json(
        { error: '请求过于频繁，请稍后再试' },
        {
          status: 429,
          headers: {
            ...noStoreHeaders,
            'Retry-After': String(deleteAccountRateLimit.retryAfterSeconds),
          },
        }
      )
    }

    const { data: body, error: parseError } = await safeParseBody(request)
    if (parseError || !body) {
      return NextResponse.json({ error: parseError || '请求体格式不正确' }, { status: 400, headers: noStoreHeaders })
    }

    const { password } = body

    const user = await prisma.user.findUnique({
      where: { id: session.user.id },
      select: { id: true, password: true }
    })

    if (!user) {
      return NextResponse.json({ error: '用户不存在' }, { status: 404, headers: noStoreHeaders })
    }

    if (user.password) {
      if (!password || typeof password !== 'string') {
        return NextResponse.json({ error: '请输入密码以确认注销' }, { status: 400, headers: noStoreHeaders })
      }
      const isPasswordValid = await bcrypt.compare(password, user.password)
      if (!isPasswordValid) {
        return NextResponse.json({ error: '密码不正确' }, { status: 400, headers: noStoreHeaders })
      }
    } else if (session.viaApiKey) {
      return NextResponse.json({ error: '注销无密码账号请使用微信登录' }, { status: 403, headers: noStoreHeaders })
    } else if (body.confirm !== true) {
      // 纯微信账号没有密码，小程序端需要显式二次确认
      return NextResponse.json({ error: '请确认注销操作' }, { status: 400, headers: noStoreHeaders })
    }

    const userId = session.user.id

    await prisma.$transaction(async (tx) => {
      const memberships = await tx.babyMember.findMany({
        where: { userId },
        select: { babyId: true, role: true },
      })
      const ownedIds = new Set(memberships.filter(m => m.role === 'OWNER').map(m => m.babyId))
      const legacyOwned = await tx.baby.findMany({
        where: { createdBy: userId },
        select: { id: true },
      })
      for (const baby of legacyOwned) ownedIds.add(baby.id)

      for (const babyId of ownedIds) {
        const others = await tx.babyMember.count({
          where: { babyId, userId: { not: userId } },
        })
        if (others === 0) {
          // 没有其他成员：连同宝宝与全部记录一起删除
          await tx.baby.deleteMany({ where: { id: babyId } })
          continue
        }

        const otherOwners = await tx.babyMember.findMany({
          where: { babyId, userId: { not: userId }, role: 'OWNER' },
          select: { userId: true },
        })
        if (otherOwners.length === 0) {
          throw new Error('OWNER_TRANSFER_REQUIRED')
        }
        // 有另一位所有者：把归属转移给他，宝宝与历史记录保留
        await tx.baby.updateMany({ where: { id: babyId }, data: { createdBy: otherOwners[0].userId } })
      }

      // 其余共享宝宝只解除成员关系，历史记录保留（createdBy 由外键置空）
      await tx.babyMember.deleteMany({ where: { userId } })
      await tx.apiKey.deleteMany({ where: { userId } })
      const deleted = await tx.user.deleteMany({ where: { id: userId, password: user.password } })
      if (deleted.count !== 1) throw new Error('PASSWORD_UPDATE_CONFLICT')
    })

    // 清除缓存，使 JWT 立即失效
    invalidateUserCache(userId)

    return NextResponse.json({ message: '账户已注销' }, { headers: noStoreHeaders })
  } catch (error) {
    if (error instanceof Error && error.message === 'PASSWORD_UPDATE_CONFLICT') {
      return NextResponse.json({ error: '密码已发生变化，请重新登录后重试' }, { status: 409, headers: noStoreHeaders })
    }
    if (error instanceof Error && error.message === 'OWNER_TRANSFER_REQUIRED') {
      return NextResponse.json(
        { error: '你仍是共享宝宝的唯一所有者，请先转让所有权或删除该宝宝后再注销' },
        { status: 409, headers: noStoreHeaders }
      )
    }
    logError('注销账户失败', error)
    return NextResponse.json({ error: '注销账户失败' }, { status: 500, headers: noStoreHeaders })
  }
}

