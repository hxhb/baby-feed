import { NextRequest, NextResponse } from 'next/server'
import bcrypt from 'bcryptjs'
import { prisma } from '@/lib/prisma'
import { buildIpActionKey, enforceRateLimit } from '@/lib/rate-limit'
import { getRateLimit } from '@/lib/rate-limit-config'
import { safeParseBody } from '@/lib/validation'
import { noStoreHeaders } from '@/lib/api-helpers'
import { issueTokens, verifyBindTicket } from '@/lib/miniprogram-token'
import { getWechatConfig } from '@/lib/wechat'
import { logError } from '@/lib/logger'

const PROVIDER = 'wechat-miniprogram'

// POST /api/auth/wechat/bind-existing - attach a微信 openid to an existing email account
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
    const ticket = verifyBindTicket(typeof body?.bindTicket === 'string' ? body.bindTicket : '')
    if (!ticket || ticket.appId !== config.appId) {
      return NextResponse.json({ error: '绑定凭证已过期，请重新登录' }, { status: 401, headers: noStoreHeaders })
    }

    const email = typeof body?.email === 'string' ? body.email.toLowerCase().trim() : ''
    const password = typeof body?.password === 'string' ? body.password : ''
    if (!email || !password) {
      return NextResponse.json({ error: '请输入账号邮箱和密码' }, { status: 400, headers: noStoreHeaders })
    }

    const user = await prisma.user.findUnique({
      where: { email },
      select: { id: true, name: true, password: true, passwordVersion: true },
    })
    if (!user || !user.password || !(await bcrypt.compare(password, user.password))) {
      return NextResponse.json({ error: '邮箱或密码不正确' }, { status: 401, headers: noStoreHeaders })
    }

    const conflicting = await prisma.authIdentity.findUnique({
      where: { provider_appId_openId: { provider: PROVIDER, appId: ticket.appId, openId: ticket.openId } },
      select: { userId: true },
    })
    if (conflicting && conflicting.userId !== user.id) {
      return NextResponse.json({ error: '该微信已绑定其他账号' }, { status: 409, headers: noStoreHeaders })
    }
    if (!conflicting) {
      await prisma.authIdentity.create({
        data: {
          userId: user.id,
          provider: PROVIDER,
          appId: ticket.appId,
          openId: ticket.openId,
          unionId: ticket.unionId,
        },
      })
    }

    const tokens = await issueTokens(user.id, user.passwordVersion)
    return NextResponse.json({
      status: 'bound',
      user: { id: user.id, name: user.name, email },
      ...tokens,
    }, { headers: noStoreHeaders })
  } catch (error) {
    logError('绑定已有账号失败', error)
    return NextResponse.json({ error: '绑定失败' }, { status: 500, headers: noStoreHeaders })
  }
}

