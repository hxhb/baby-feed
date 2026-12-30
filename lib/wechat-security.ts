import { getWechatAccessToken, getWechatConfig, isWechatConfigured } from './wechat.ts'
import { logError } from './logger.ts'
import type { HealthType } from './health-records.ts'

const healthTextFields: Partial<Record<HealthType, string[]>> = {
  MEDICATION: ['medicationName', 'medicationDose'],
  VACCINE: ['vaccineName', 'vaccineManufacturer'],
  DIAPER: ['diaperStatus'],
  CUSTOM: ['customName'],
  SLEEP: ['sleepQuality'],
}

export function checkHealthTextContent(userId: string, type: HealthType, body: Record<string, unknown>) {
  const keys = [...(healthTextFields[type] ?? []), 'notes']
  return checkUserTextContent(userId, keys.map(key => body[key]).filter(value => typeof value === 'string'), 2)
}

export type SecurityCheckResult = { ok: true } | { ok: false; reason: string }
export type WechatSecurityScene = 1 | 2 | 3 | 4

export interface CheckTextOptions {
  openId?: string | null
  scene?: WechatSecurityScene
  fetchImpl?: typeof fetch
  accessToken?: string
}

/**
 * Enables WeChat text moderation. Off by default so self-hosted deployments and
 * local development never depend on WeChat availability.
 */
export function isContentSecurityEnabled(): boolean {
  return process.env.WECHAT_CONTENT_SECURITY === 'true' && isWechatConfigured()
}

export async function checkTextContent(
  content: string,
  openIdOrOptions?: string | CheckTextOptions,
): Promise<SecurityCheckResult> {
  if (!isContentSecurityEnabled()) return { ok: true }

  const text = typeof content === 'string' ? content.trim() : ''
  const options = typeof openIdOrOptions === 'string'
    ? { openId: openIdOrOptions }
    : openIdOrOptions ?? {}
  const openId = options.openId?.trim()
  if (!text || !openId) return { ok: true }

  try {
    const accessToken = options.accessToken ?? await getWechatAccessToken()
    const fetchImpl = options.fetchImpl ?? fetch
    const response = await fetchImpl(`https://api.weixin.qq.com/wxa/msg_sec_check?access_token=${encodeURIComponent(accessToken)}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        content: text.slice(0, 2500),
        version: 2,
        scene: options.scene ?? 1,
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

export async function checkUserTextContent(
  userId: string,
  parts: Array<string | null | undefined>,
  scene: WechatSecurityScene = 1,
): Promise<SecurityCheckResult> {
  if (!isContentSecurityEnabled()) return { ok: true }

  const text = parts.map(part => part?.trim()).filter(Boolean).join('\n')
  if (!text) return { ok: true }

  const appId = getWechatConfig()?.appId
  if (!appId) return { ok: true }

  const { prisma } = await import('./prisma.ts')
  const identity = await prisma.authIdentity.findFirst({
    where: { userId, provider: 'wechat-miniprogram', appId },
    select: { openId: true },
  })

  return checkTextContent(text, { openId: identity?.openId, scene })
}

