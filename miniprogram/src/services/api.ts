import Taro from '@tarojs/taro'
import { clearSession, getSession, getSessionVersion, updateTokens, validTokens } from './storage'
import type { TokenPair } from './storage'
import type { RequestOptions } from '@shared/family-client'

export const API_BASE_URL = __API_BASE_URL__

export interface ApiOptions extends RequestOptions {
  skipAuth?: boolean
}

export class ApiError extends Error {
  constructor(
    public readonly status: number,
    public readonly error: string,
  ) {
    super(error)
    this.name = 'ApiError'
  }
}

export function errorMessage(error: unknown): string {
  if (error instanceof Error) return error.message
  if (error && typeof error === 'object' && 'errMsg' in error) {
    return String(error.errMsg)
  }
  return '操作失败，请稍后重试'
}

async function request<T>(path: string, options: ApiOptions, accessToken?: string): Promise<T> {
  const header: Record<string, string> = { 'Content-Type': 'application/json' }
  if (accessToken) header.Authorization = `Bearer ${accessToken}`

  let response: Taro.request.SuccessCallbackResult<T>
  try {
    response = await Taro.request<T>({
      url: `${API_BASE_URL}/${path.replace(/^\/+/, '')}`,
      method: options.method ?? 'GET',
      data: options.data,
      header,
      timeout: 15000,
    })
  } catch (error) {
    throw new ApiError(0, `网络请求失败：${errorMessage(error)}`)
  }

  if (response.statusCode >= 200 && response.statusCode < 300) {
    options.onSuccessStatus?.(response.statusCode)
    return response.data
  }

  const data: unknown = response.data
  const message = data && typeof data === 'object' && 'error' in data && typeof data.error === 'string'
    ? data.error
    : `请求失败（HTTP ${response.statusCode}）`
  throw new ApiError(response.statusCode, message)
}

function expireSession(version: number): void {
  if (version !== getSessionVersion()) return
  clearSession()
  const pages = Taro.getCurrentPages()
  if (pages[pages.length - 1]?.route === 'pages/login/index') return
  void Taro.navigateTo({ url: '/pages/login/index' }).catch(() =>
    Taro.reLaunch({ url: '/pages/login/index' }).catch(() => undefined),
  )
}

let refreshInFlight: { version: number; promise: Promise<void> } | undefined

function refreshSession(version: number): Promise<void> {
  if (refreshInFlight?.version === version) return refreshInFlight.promise

  const refreshToken = getSession()?.refreshToken
  const promise = (async () => {
    try {
      if (!refreshToken) throw new ApiError(401, '登录已失效，请重新登录')
      const tokens = await request<TokenPair>('/api/auth/wechat/refresh', {
        method: 'POST',
        data: { refreshToken },
        skipAuth: true,
      })
      if (!validTokens(tokens)) {
        throw new ApiError(502, '服务端返回的登录凭证不完整')
      }
      if (!updateTokens(tokens, version)) {
        throw new ApiError(401, '登录状态已变更，请重新操作')
      }
    } catch (error) {
      if (error instanceof ApiError && error.status === 401) expireSession(version)
      throw error
    }
  })().finally(() => {
    if (refreshInFlight?.promise === promise) refreshInFlight = undefined
  })
  refreshInFlight = { version, promise }
  return promise
}

export async function apiRequest<T>(path: string, options: ApiOptions = {}): Promise<T> {
  if (options.skipAuth) return request<T>(path, options)

  const version = getSessionVersion()
  const initial = getSession()
  if (!initial) {
    expireSession(version)
    throw new ApiError(401, '请先登录')
  }
  const send = async (accessToken: string) => {
    const result = await request<T>(path, options, accessToken)
    if (version !== getSessionVersion()) throw new ApiError(401, '登录状态已变更，请重新操作')
    return result
  }
  try {
    return await send(initial.accessToken)
  } catch (error) {
    if (!(error instanceof ApiError) || error.status !== 401) throw error
    if (version !== getSessionVersion()) throw error
  }

  if (getSession()?.refreshToken === initial.refreshToken) {
    await refreshSession(version)
  }

  const session = getSession()
  if (version !== getSessionVersion() || !session) {
    throw new ApiError(401, '登录状态已变更，请重新操作')
  }

  try {
    return await send(session.accessToken)
  } catch (error) {
    if (error instanceof ApiError && error.status === 401 && getSession()?.refreshToken === session.refreshToken) {
      expireSession(version)
    }
    throw error
  }
}

export function getPendingSessionRefresh(): Promise<void> | undefined {
  return refreshInFlight?.version === getSessionVersion()
    ? refreshInFlight.promise
    : undefined
}
