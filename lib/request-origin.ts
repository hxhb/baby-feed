export interface OriginConfiguration {
  nextAuthUrl?: string
  corsAllowedOrigin?: string
  trustedOrigins?: string
}

function configuredOrigin(value: string): string | null {
  try {
    const url = new URL(value.trim())
    if (!['http:', 'https:'].includes(url.protocol) || url.username || url.password) return null
    return url.origin
  } catch {
    return null
  }
}

export function getTrustedOrigins(configuration: OriginConfiguration): Set<string> {
  const values = [configuration.nextAuthUrl, configuration.corsAllowedOrigin,
    ...(configuration.trustedOrigins || '').split(',')].filter((value): value is string => !!value?.trim())
  // An invalid explicit configuration must fail closed, rather than trusting request headers.
  if (!values.length) return new Set(['http://localhost:3000'])
  return new Set(values.flatMap(value => {
    const origin = configuredOrigin(value)
    return origin ? [origin] : []
  }))
}

export function validateRequestOrigin(request: Request, configuration: OriginConfiguration): { valid: boolean; error?: string } {
  const trusted = getTrustedOrigins(configuration)
  const origin = request.headers.get('origin')
  const invalid = {
    valid: false,
    error: '非法请求来源：请检查容器的 NEXTAUTH_URL 是否与当前访问地址一致（协议、域名和端口），修改后重新创建容器；多个访问域名可配置 TRUSTED_ORIGINS。',
  }
  if (origin !== null) {
    // Origin must be a serialized origin. Never derive trust from Host or forwarded headers.
    return trusted.has(origin) ? { valid: true } : invalid
  }
  const referer = request.headers.get('referer')
  if (referer) {
    const source = configuredOrigin(referer)
    return source && trusted.has(source) ? { valid: true } : invalid
  }
  return { valid: false, error: '缺少合法的请求来源，请从网站页面重新操作。' }
}
