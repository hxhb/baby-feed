export const RSS_DEFAULTS = { feedDays: 14, compareDays: 7, includeToday: false, active: true }

export interface RssConfig {
  name: string
  feedDays: number
  compareDays: number
  includeToday: boolean
  active: boolean
}

export function validateRssConfig(body: Record<string, unknown>): string | null {
  if (typeof body.name !== 'string' || !body.name.trim() || body.name.trim().length > 100) {
    return '订阅名称须为 1-100 个字符'
  }
  if (typeof body.feedDays !== 'number' || !Number.isInteger(body.feedDays) || body.feedDays < 1 || body.feedDays > 60) {
    return '日报天数须为 1-60 的整数'
  }
  if (typeof body.compareDays !== 'number' || !Number.isInteger(body.compareDays) || body.compareDays < 1 || body.compareDays > 30) {
    return '对比天数须为 1-30 的整数'
  }
  if (typeof body.includeToday !== 'boolean' || typeof body.active !== 'boolean') {
    return '包含今天和启用状态须为布尔值'
  }
  return null
}

// Pick fields explicitly: a management request can never overwrite ownership or a token hash.
export function pickRssConfig(body: Record<string, unknown>): RssConfig {
  return {
    name: (body.name as string).trim(),
    feedDays: body.feedDays as number,
    compareDays: body.compareDays as number,
    includeToday: body.includeToday as boolean,
    active: body.active as boolean,
  }
}
