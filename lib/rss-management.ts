import { NextRequest, NextResponse } from 'next/server'
import { auth } from '@/lib/auth'
import { noStoreHeaders } from '@/lib/api-helpers'
import { buildUserActionKey, enforceRateLimit } from '@/lib/rate-limit'
import { validateSameOrigin } from '@/lib/validation'
import { getRateLimit } from '@/lib/rate-limit-config'

export const rssMetadataSelect = {
  id: true, name: true, babyId: true, active: true, feedDays: true,
  compareDays: true, includeToday: true, createdAt: true, updatedAt: true,
  baby: { select: { name: true } },
} as const

export function rssJson(data: unknown, status = 200) {
  return NextResponse.json(data, { status, headers: noStoreHeaders })
}

export async function authorizeRssManagement(request: NextRequest) {
  const session = await auth(request)
  if (!session?.user?.id) return { response: rssJson({ error: '未授权' }, 401) }
  if (request.method !== 'GET') {
    const origin = validateSameOrigin(request)
    if (!origin.valid) return { response: rssJson({ error: origin.error }, 403) }
  }
  const limit = enforceRateLimit({
    key: buildUserActionKey('rss-management', session.user.id, request),
    ...getRateLimit('rss-management'),
  })
  if (!limit.allowed) {
    return { response: NextResponse.json({ error: '操作过于频繁，请稍后再试' }, {
      status: 429, headers: { ...noStoreHeaders, 'Retry-After': String(limit.retryAfterSeconds) },
    }) }
  }
  return { userId: session.user.id }
}
