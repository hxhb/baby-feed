import { getWechatAccessToken, isWechatConfigured } from './wechat'
import { logError } from './logger'

export type SecurityCheckResult = { ok: true } | { ok: false; reason: string }

/**
 * Enables WeChat text moderation. Off by default so self-hosted deployments and
 * local development never depend on WeChat availability.
 */
export function isContentSecurityEnabled(): boolean {
  return process.env.WECHAT_CONTENT_SECURITY === 'true' && isWechatConfigured()
}

export async function checkTextContent(content: string, openId?: string): Promise<SecurityCheckResult> {
  if (!isContentSecurityEnabled()) return { ok: true }

  const text = typeof content === 'string' ? content.trim() : ''
  if (!text) return { ok: true }

  try {
    const accessToken = await getWechatAccessToken()
    const response = await fetch(`https://api.weixin.qq.com/wxa/msg_sec_check?access_token=${accessToken}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        content: text.slice(0, 2500),
        version: 2,
        scene: 1,
        openid: openId,
      }),
      signal: AbortSignal.timeout(5000),
    })

    const data = await response.json() as {
      errcode?: number
      errmsg?: string
      result?: { suggest?: string; label?: number }
    }

    if (data.errcode === 87014 || data.result?.suggest === 'risky') {
      return { ok: false, reason: '内容未通过微信安全校验，请修改后重试' }
    }
    if (data.errcode && data.errcode !== 0) {
      // Fail open on transient platform errors: moderation must not block records.
      logError('微信内容安全校验返回错误', new Error(data.errmsg || String(data.errcode)))
    }
    return { ok: true }
  } catch (error) {
    logError('微信内容安全校验失败', error)
    return { ok: true }
  }
}

