import { NextRequest, NextResponse } from 'next/server'
import { buildIpActionKey, enforceRateLimit } from '@/lib/rate-limit'
import { getRateLimit } from '@/lib/rate-limit-config'
import { safeParseBody } from '@/lib/validation'
import { noStoreHeaders } from '@/lib/api-helpers'
import { revokeRefreshToken } from '@/lib/miniprogram-token'
import { logError } from '@/lib/logger'

// POST /api/auth/wechat/logout - revoke a refresh token
export async function POST(request: NextRequest) {
  try {
    const limit = enforceRateLimit({
      key: buildIpActionKey('auth-logout', request),
      ...getRateLimit('auth-logout'),
    })
    if (!limit.allowed) {
      return NextResponse.json({ error: '请求过于频繁，请稍后再试' }, {
        status: 429,
        headers: { ...noStoreHeaders, 'Retry-After': String(limit.retryAfterSeconds) },
      })
    }

    const { data: body } = await safeParseBody(request)
    const raw = typeof body?.refreshToken === 'string' ? body.refreshToken : ''
    await revokeRefreshToken(raw)
    return NextResponse.json({ success: true }, { headers: noStoreHeaders })
  } catch (error) {
    logError('退出登录失败', error)
    return NextResponse.json({ error: '退出失败' }, { status: 500, headers: noStoreHeaders })
  }
}

