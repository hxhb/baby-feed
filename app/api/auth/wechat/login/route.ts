import { NextRequest, NextResponse } from 'next/server'
import { prisma } from '@/lib/prisma'
import { buildIpActionKey, enforceRateLimit } from '@/lib/rate-limit'
import { getRateLimit } from '@/lib/rate-limit-config'
import { safeParseBody } from '@/lib/validation'
import { noStoreHeaders } from '@/lib/api-helpers'
import { getWechatConfig, code2Session } from '@/lib/wechat'
import { issueTokens, signBindTicket } from '@/lib/miniprogram-token'
import { logError } from '@/lib/logger'

const PROVIDER = 'wechat-miniprogram'

// POST /api/auth/wechat/login - exchange wx.login() code for API tokens
export async function POST(request: NextRequest) {
  try {
    const config = getWechatConfig()
    if (!config) {
      return NextResponse.json({ error: '当前部署未启用微信登录' }, { status: 503, headers: noStoreHeaders })
    }

    const limit = enforceRateLimit({
      key: buildIpActionKey('auth-login', request),
      ...getRateLimit('auth-login'),
    })
    if (!limit.allowed) {
      return NextResponse.json({ error: '请求过于频繁，请稍后再试' }, {
        status: 429,
        headers: { ...noStoreHeaders, 'Retry-After': String(limit.retryAfterSeconds) },
      })
    }

    const { data: body } = await safeParseBody(request)
    const code = typeof body?.code === 'string' ? body.code : ''
    if (!code) {
      return NextResponse.json({ error: '缺少 code 参数' }, { status: 400, headers: noStoreHeaders })
    }

    const session = await code2Session(code)

    let identity = await prisma.authIdentity.findUnique({
      where: { provider_appId_openId: { provider: PROVIDER, appId: config.appId, openId: session.openId } },
      select: { id: true, userId: true },
    })

    // A unionId match means the same WeChat account already signed in elsewhere;
    // bind this Mini Program openid to that user instead of creating a new one.
    if (!identity && session.unionId) {
      const unionMatch = await prisma.authIdentity.findFirst({
        where: { provider: PROVIDER, unionId: session.unionId },
        select: { userId: true },
      })
      if (unionMatch) {
        identity = await prisma.authIdentity.create({
          data: {
            userId: unionMatch.userId,
            provider: PROVIDER,
            appId: config.appId,
            openId: session.openId,
            unionId: session.unionId,
          },
          select: { id: true, userId: true },
        })
      }
    }

    if (identity) {
      const identityId = identity.id
      const result = await prisma.$transaction(async tx => {
        const user = await tx.user.findFirst({
          where: { authIdentities: { some: { id: identityId } } },
          select: { id: true, name: true, email: true, passwordVersion: true, activeBabyId: true },
        })
        if (!user) return null
        const { passwordVersion, ...profile } = user
        return { user: profile, ...await issueTokens(user.id, passwordVersion, tx) }
      })
      if (!result) {
        return NextResponse.json({ error: '账号不存在' }, { status: 404, headers: noStoreHeaders })
      }
      return NextResponse.json({ status: 'logged-in', ...result }, { headers: noStoreHeaders })
    }

    return NextResponse.json({
      status: 'bind-required',
      bindTicket: signBindTicket({ appId: config.appId, openId: session.openId, unionId: session.unionId }),
    }, { headers: noStoreHeaders })
  } catch (error) {
    if (error instanceof Error && error.message === 'WECHAT_NOT_CONFIGURED') {
      return NextResponse.json({ error: '当前部署未启用微信登录' }, { status: 503, headers: noStoreHeaders })
    }
    logError('微信登录失败', error)
    return NextResponse.json({ error: '微信登录失败' }, { status: 500, headers: noStoreHeaders })
  }
}

