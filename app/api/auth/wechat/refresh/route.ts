import { NextRequest, NextResponse } from 'next/server'
import { buildIpActionKey, enforceRateLimit } from '@/lib/rate-limit'
import { getRateLimit } from '@/lib/rate-limit-config'
import { safeParseBody } from '@/lib/validation'
import { noStoreHeaders } from '@/lib/api-helpers'
import { rotateRefreshToken } from '@/lib/miniprogram-token'
import { logError } from '@/lib/logger'

// POST /api/auth/wechat/refresh - rotate a refresh token into a new token pair
export async function POST(request: NextRequest) {
  try {
    const limit = enforceRateLimit({
      key: buildIpActionKey('auth-refresh', request),
      ...getRateLimit('auth-refresh'),
    })
    if (!limit.allowed) {
      return NextResponse.json({ error: '请求过于频繁，请稍后再试' }, {
        status: 429,
        headers: { ...noStoreHeaders, 'Retry-After': String(limit.retryAfterSeconds) },
      })
    }

    const { data: body } = await safeParseBody(request)
    const raw = typeof body?.refreshToken === 'string' ? body.refreshToken : ''
    const rotated = await rotateRefreshToken(raw)
    if (!rotated) {
      return NextResponse.json({ error: '登录已失效，请重新登录' }, { status: 401, headers: noStoreHeaders })
    }
    return NextResponse.json(rotated.tokens, { headers: noStoreHeaders })
  } catch (error) {
    logError('刷新登录凭证失败', error)
    return NextResponse.json({ error: '刷新失败' }, { status: 500, headers: noStoreHeaders })
  }
}

