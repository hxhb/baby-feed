import { NextRequest, NextResponse } from 'next/server'
import { prisma } from '@/lib/prisma'
import { buildIpActionKey, enforceRateLimit } from '@/lib/rate-limit'
import { getRateLimit } from '@/lib/rate-limit-config'
import { safeParseBody, validateString } from '@/lib/validation'
import { noStoreHeaders } from '@/lib/api-helpers'
import { issueTokens, verifyBindTicket } from '@/lib/miniprogram-token'
import { getWechatConfig } from '@/lib/wechat'
import { getAllowRegistration } from '@/lib/site-settings'
import { applyRegistrationInvite } from '@/lib/invite'
import { Prisma } from '@/app/generated/prisma/client'
import { logError } from '@/lib/logger'
import { checkTextContent } from '@/lib/wechat-security'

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

    if (body?.inviteCode !== undefined && typeof body.inviteCode !== 'string') {
      return NextResponse.json({ error: '邀请码格式不正确' }, { status: 400, headers: noStoreHeaders })
    }
    const url = new URL(request.url)
    const rawInvite = typeof body?.inviteCode === 'string'
      ? body.inviteCode
      : url.searchParams.get('code')
    const inviteCode = rawInvite?.trim().toLowerCase() || null

    if (!inviteCode && !await getAllowRegistration()) {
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

    const moderation = await checkTextContent(rawName, { openId: ticket.openId, scene: 1 })
    if (!moderation.ok) {
      return NextResponse.json({ error: moderation.reason }, { status: 400, headers: noStoreHeaders })
    }

    const result = await prisma.$transaction(async tx => {
      const user = await tx.user.create({
        data: {
          name: rawName || '微信用户',
        },
        select: { id: true, name: true, passwordVersion: true },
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
      const activeBabyId = await applyRegistrationInvite(tx, inviteCode, user.id)
      const tokens = await issueTokens(user.id, user.passwordVersion, tx)
      return { user: { id: user.id, name: user.name, email: null, activeBabyId }, ...tokens }
    })

    return NextResponse.json({ status: 'registered', ...result }, { status: 201, headers: noStoreHeaders })
  } catch (error) {
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002') {
      return NextResponse.json({ error: '该微信已注册，请直接登录' }, { status: 409, headers: noStoreHeaders })
    }
    if (error instanceof Error && error.message === 'REGISTRATION_CLOSED') {
      return NextResponse.json({ error: '管理员已关闭注册功能' }, { status: 403, headers: noStoreHeaders })
    }
    if (error instanceof Error && ['INVITE_CONFLICT', 'INVITE_INVALID'].includes(error.message)) {
      return NextResponse.json({ error: '邀请码已失效或已被使用' }, { status: 409, headers: noStoreHeaders })
    }
    logError('微信注册失败', error)
    return NextResponse.json({ error: '微信注册失败' }, { status: 500, headers: noStoreHeaders })
  }
}

