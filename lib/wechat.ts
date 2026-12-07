/**
 * WeChat Mini Program server API helpers.
 *
 * Only `jscode2session` and the access-token endpoint talk to WeChat, so this
 * module stays usable in self-hosted deployments that never enable WeChat.
 */

const API_BASE = 'https://api.weixin.qq.com'
const REQUEST_TIMEOUT_MS = 5000

export interface WechatRuntimeConfig {
  appId: string
  appSecret: string
}

export interface WechatSessionResult {
  openId: string
  unionId: string | null
  sessionKey: string
}

export function getWechatConfig(): WechatRuntimeConfig | null {
  const appId = process.env.WECHAT_MINI_APP_ID
  const appSecret = process.env.WECHAT_MINI_APP_SECRET
  if (!appId || !appSecret) return null
  return { appId, appSecret }
}

export function isWechatConfigured(): boolean {
  return getWechatConfig() !== null
}

async function wechatFetch(url: string, init?: RequestInit): Promise<unknown> {
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS)
  try {
    const response = await fetch(url, { ...init, signal: controller.signal })
    if (!response.ok) {
      throw new Error(`WeChat API responded with HTTP ${response.status}`)
    }
    return await response.json()
  } finally {
    clearTimeout(timer)
  }
}

interface Code2SessionResponse {
  openid?: string
  unionid?: string
  session_key?: string
  errcode?: number
  errmsg?: string
}

/**
 * Exchange a Mini Program login code for the caller's openid.
 * Throws when WeChat is not configured or rejects the code.
 */
export async function code2Session(code: string): Promise<WechatSessionResult> {
  const config = getWechatConfig()
  if (!config) throw new Error('WECHAT_NOT_CONFIGURED')
  if (!code || typeof code !== 'string') throw new Error('INVALID_CODE')

  const url = `${API_BASE}/sns/jscode2session?appid=${encodeURIComponent(config.appId)}&secret=${encodeURIComponent(config.appSecret)}&js_code=${encodeURIComponent(code)}&grant_type=authorization_code`
  const data = await wechatFetch(url) as Code2SessionResponse

  if (!data.openid || data.errcode) {
    throw new Error(data.errmsg || `WeChat login failed (errcode ${data.errcode ?? 'unknown'})`)
  }

  return {
    openId: data.openid,
    unionId: data.unionid ?? null,
    sessionKey: data.session_key ?? '',
  }
}

let cachedAccessToken: { token: string; expiresAt: number } | null = null

/** Fetch (and cache in memory) the app access token required by security APIs. */
export async function getWechatAccessToken(): Promise<string> {
  const config = getWechatConfig()
  if (!config) throw new Error('WECHAT_NOT_CONFIGURED')

  if (cachedAccessToken && cachedAccessToken.expiresAt > Date.now() + 60_000) {
    return cachedAccessToken.token
  }

  const url = `${API_BASE}/cgi-bin/token?grant_type=client_credential&appid=${encodeURIComponent(config.appId)}&secret=${encodeURIComponent(config.appSecret)}`
  const data = await wechatFetch(url) as { access_token?: string; expires_in?: number; errcode?: number; errmsg?: string }
  if (!data.access_token) {
    throw new Error(data.errmsg || `WeChat access token failed (errcode ${data.errcode ?? 'unknown'})`)
  }

  cachedAccessToken = {
    token: data.access_token,
    expiresAt: Date.now() + (data.expires_in ?? 7200) * 1000,
  }
  return cachedAccessToken.token
}

