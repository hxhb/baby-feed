import Taro from '@tarojs/taro'
import { apiRequest, ApiError, getPendingSessionRefresh } from './api'
import { clearSession, getSession, getSessionVersion, saveSession } from './storage'
import type { TokenPair, User } from './storage'

type Authenticated<TStatus extends string> = TokenPair & {
  status: TStatus
  user: User
}

export type WechatLoginResult =
  | Authenticated<'logged-in'>
  | { status: 'bind-required'; bindTicket: string }

function acceptLogin(result: Authenticated<string>, version: number, expectedStatus: string) {
  if (version !== getSessionVersion()) throw new ApiError(409, '登录状态已变更，请重新操作')
  if (result?.status !== expectedStatus) throw new ApiError(502, '服务端返回的登录信息不正确')
  saveSession(result, result.user)
}

export async function wechatLogin(): Promise<WechatLoginResult> {
  const version = getSessionVersion()
  const { code } = await Taro.login()
  if (!code) throw new ApiError(0, '微信登录未返回授权码，请重试')

  const result = await apiRequest<WechatLoginResult>('/api/auth/wechat/login', {
    method: 'POST',
    data: { code },
    skipAuth: true,
  })
  if (result?.status === 'bind-required') {
    if (!result.bindTicket) throw new ApiError(502, '服务端未返回绑定凭证')
    if (version !== getSessionVersion()) throw new ApiError(409, '登录状态已变更，请重新操作')
  } else {
    acceptLogin(result, version, 'logged-in')
  }
  return result
}

export async function wechatRegister(input: {
  bindTicket: string
  name: string
  inviteCode?: string
}): Promise<Authenticated<'registered'>> {
  const version = getSessionVersion()
  const result = await apiRequest<Authenticated<'registered'>>('/api/auth/wechat/register', {
    method: 'POST',
    data: input,
    skipAuth: true,
  })
  acceptLogin(result, version, 'registered')
  return result
}

export async function wechatBindExisting(input: {
  bindTicket: string
  email: string
  password: string
}): Promise<Authenticated<'bound'>> {
  const version = getSessionVersion()
  const result = await apiRequest<Authenticated<'bound'>>('/api/auth/wechat/bind-existing', {
    method: 'POST',
    data: input,
    skipAuth: true,
  })
  acceptLogin(result, version, 'bound')
  return result
}

export async function wechatLogout(): Promise<void> {
  const version = getSessionVersion()
  const refresh = getPendingSessionRefresh()
  if (refresh) await refresh.catch(() => undefined)

  if (version !== getSessionVersion()) return
  const refreshToken = getSession()?.refreshToken
  clearSession()

  if (refreshToken) {
    await apiRequest<{ success: boolean }>('/api/auth/wechat/logout', {
      method: 'POST',
      data: { refreshToken },
      skipAuth: true,
    })
  }
}
