import { NextRequest, NextResponse } from 'next/server'
import { auth } from './auth'
import { noStoreHeaders } from './api-helpers'
import { requireBabyAccess } from './baby-access'
import { logError } from './logger'
import { buildUserActionKey, enforceRateLimit } from './rate-limit'
import { getRateLimit } from './rate-limit-config'
import { safeParseBody, validateId, validateSameOrigin } from './validation'

export function growthError(message: string, status = 400, extraHeaders?: Record<string, string>) {
  return NextResponse.json({ error: message }, { status, headers: { ...noStoreHeaders, ...extraHeaders } })
}

export async function authorizeGrowth(request: NextRequest, write: boolean) {
  const session = await auth(request)
  if (!session?.user) return growthError('未授权', 401)
  const userId = session.user.id
  const resource = request.nextUrl.pathname === '/api/age-guide' ? 'age-guide'
    : request.nextUrl.pathname === '/api/checkups' ? 'checkups'
    : request.nextUrl.pathname === '/api/milestones' ? 'milestones'
    : request.nextUrl.pathname === '/api/visit-summary' ? 'visit-summary' : 'growth'
  const rate = enforceRateLimit({
    key: buildUserActionKey(`${resource}-${write ? 'write' : 'read'}`, userId, request),
    ...getRateLimit(write ? 'memo-update' : 'stats-query'),
  })
  if (!rate.allowed) return growthError('操作过于频繁', 429, { 'Retry-After': String(rate.retryAfterSeconds) })
  if (write && !validateSameOrigin(request).valid) return growthError('来源无效', 403)
  const babyId = request.nextUrl.searchParams.get('babyId')
  if (!babyId || !validateId(babyId).valid) return growthError('宝宝 ID 无效')
  return { userId, babyId }
}

export function careEndpoint<Input, Output>(
  role: 'EDITOR' | 'VIEWER',
  parse: (data: Record<string, unknown>) => Input | null,
  execute: (babyId: string, userId: string, input: Input) => Promise<Output>,
) {
  return async (request: NextRequest) => {
    try {
      const write = request.method !== 'GET'
      const caller = await authorizeGrowth(request, write)
      if (caller instanceof NextResponse) return caller
      const { userId, babyId } = caller
      const body = write ? (await safeParseBody(request)).data : Object.fromEntries(request.nextUrl.searchParams)
      const input = body && parse(body)
      if (input == null) return growthError('请核对日期、项目和字段格式')
      const access = await requireBabyAccess(userId, babyId, role)
      if (!access.ok) return growthError(access.error, access.status)
      const result = await execute(babyId, userId, input)
      if (result instanceof NextResponse) return result
      return NextResponse.json(result, { headers: noStoreHeaders })
    } catch (error) {
      logError(`成长接口异常 (${request.nextUrl.pathname})`, error)
      return growthError('成长资料暂不可用，请重试', 500)
    }
  }
}
