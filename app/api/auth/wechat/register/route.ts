import { NextRequest, NextResponse } from 'next/server'
import { prisma } from '@/lib/prisma'
import { buildIpActionKey, enforceRateLimit } from '@/lib/rate-limit'
import { getRateLimit } from '@/lib/rate-limit-config'
import { safeParseBody, validateString } from '@/lib/validation'
import { noStoreHeaders } from '@/lib/api-helpers'
import { issueTokens, verifyBindTicket } from '@/lib/miniprogram-token'
import { getWechatConfig } from '@/lib/wechat'
import { getAllowRegistration } from '@/lib/site-settings'
import { validateInviteCode, consumeInviteCode } from '@/lib/invite'
import { BABY_ROLES } from '@/lib/baby-access'
import { logError } from '@/lib/logger'

const PROVIDER = 'wechat-miniprogram'

// POST /api/auth/wechat/register - create a WeChat-only account from a bind ticket
export async function POST(request: NextRequest) {
  try {
    const config = getWechatConfig()
    if (!config) {
      return NextResponse.json({ error: '当前部署未启用微信登录' }, { status: 503, headers: noStoreHeaders })
    }

    const limit = enforceRateLimit({
      key: buildIpActionKey('auth-register', request),
      ...getRateLimit('auth-register'),
    })
    if (!limit.allowed) {
      return NextResponse.json({ error: '请求过于频繁，请稍后再试' }, {
        status: 429,
        headers: { ...noStoreHeaders, 'Retry-After': String(limit.retryAfterSeconds) },
      })
    }

    const { data: body } = await safeParseBody(request)
    const ticket = verifyBindTicket(typeof body?.bindTicket === 'string' ? body.bindTicket : '')
    if (!ticket || ticket.appId !== config.appId) {
      return NextResponse.json({ error: '绑定凭证已过期，请重新登录' }, { status: 401, headers: noStoreHeaders })
    }

    const url = new URL(request.url)
    const rawInvite = typeof body?.inviteCode === 'string'
      ? body.inviteCode
      : url.searchParams.get('code')
    const inviteCode = rawInvite?.trim().toLowerCase() || null

    const allowRegistration = await getAllowRegistration()
    const inviteRequired = !allowRegistration
    let adminInvite = false
    let babyInvite: {
      id: string
      babyId: string
      role: string
      createdBy: string
      maxUses: number
      usedCount: number
    } | null = null

    if (inviteCode) {
      if (await validateInviteCode(inviteCode)) {
        adminInvite = true
      } else {
        const candidate = await prisma.babyInvite.findUnique({ where: { code: inviteCode } })
        const now = new Date()
        const usable = candidate
          && !candidate.revokedAt
          && (!candidate.expiresAt || candidate.expiresAt > now)
          && (candidate.maxUses === 0 || candidate.usedCount < candidate.maxUses)
        if (usable && candidate) {
          babyInvite = candidate
        } else if (inviteRequired) {
          return NextResponse.json({ error: '管理员已关闭注册功能' }, { status: 403, headers: noStoreHeaders })
        }
      }
    } else if (inviteRequired) {
      return NextResponse.json({ error: '管理员已关闭注册功能' }, { status: 403, headers: noStoreHeaders })
    }

    const rawName = typeof body?.name === 'string' ? body.name.trim() : ''
    const nameCheck = validateString(rawName || '微信用户', '昵称', 50)
    if (!nameCheck.valid) {
      return NextResponse.json({ error: nameCheck.error }, { status: 400, headers: noStoreHeaders })
    }

    const existing = await prisma.authIdentity.findUnique({
      where: { provider_appId_openId: { provider: PROVIDER, appId: ticket.appId, openId: ticket.openId } },
      select: { id: true },
    })
    if (existing) {
      return NextResponse.json({ error: '该微信已注册，请直接登录' }, { status: 409, headers: noStoreHeaders })
    }

    const result = await prisma.$transaction(async tx => {
      const user = await tx.user.create({
        data: {
          name: rawName || '微信用户',
          activeBabyId: babyInvite?.babyId ?? null,
        },
        select: { id: true, name: true, passwordVersion: true, activeBabyId: true },
      })
      await tx.authIdentity.create({
        data: {
          userId: user.id,
          provider: PROVIDER,
          appId: ticket.appId,
          openId: ticket.openId,
          unionId: ticket.unionId,
        },
      })
      if (babyInvite) {
        const now = new Date()
        const claimed = await tx.babyInvite.updateMany({
          where: {
            id: babyInvite.id,
            revokedAt: null,
            OR: [
              { expiresAt: null },
              { expiresAt: { gt: now } },
            ],
            AND: [
              { OR: [{ maxUses: 0 }, { usedCount: { lt: babyInvite.maxUses } }] },
            ],
          },
          data: { usedCount: { increment: 1 } },
        })
        if (claimed.count !== 1) throw new Error('INVITE_CONFLICT')
        await tx.babyMember.create({
          data: {
            babyId: babyInvite.babyId,
            userId: user.id,
            role: (BABY_ROLES as readonly string[]).includes(babyInvite.role) ? babyInvite.role : 'EDITOR',
            invitedBy: babyInvite.createdBy,
          },
        })
      } else if (adminInvite && inviteCode) {
        const consumed = await consumeInviteCode(inviteCode, user.id, tx)
        if (inviteRequired && !consumed) throw new Error('INVITE_CONFLICT')
      }
      return user
    })

    const tokens = await issueTokens(result.id, result.passwordVersion)
    return NextResponse.json({
      status: 'registered',
      user: { id: result.id, name: result.name, email: null, activeBabyId: result.activeBabyId },
      ...tokens,
    }, { status: 201, headers: noStoreHeaders })
  } catch (error) {
    if (error instanceof Error && error.message === 'INVITE_CONFLICT') {
      return NextResponse.json({ error: '邀请码已失效或已被使用' }, { status: 409, headers: noStoreHeaders })
    }
    logError('微信注册失败', error)
    return NextResponse.json({ error: '微信注册失败' }, { status: 500, headers: noStoreHeaders })
  }
}

