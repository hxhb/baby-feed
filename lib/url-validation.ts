export interface UrlValidationResult {
  valid: boolean
  error?: string
}

function isPrivateIpv4(ip: string): boolean {
  const match = ip.match(/^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/)
  if (!match) return false
  const parts = match.slice(1).map(Number)
  if (parts.some(part => part < 0 || part > 255)) return false
  const [a, b] = parts
  return (
    a === 0 ||
    a === 10 ||
    a === 127 ||
    (a === 100 && b >= 64 && b <= 127) ||
    (a === 169 && b === 254) ||
    (a === 172 && b >= 16 && b <= 31) ||
    (a === 192 && b === 168)
  )
}

function isPrivateIpv6(rawHost: string): boolean {
  const host = rawHost.toLowerCase()
  if (host === '::1' || host === '::' || /^0(:0){6}:0?[01]$/.test(host)) {
    return true
  }
  if (/^(fc|fd)[0-9a-f]{2}:/.test(host) || /^fe[89ab][0-9a-f]:/.test(host)) {
    return true
  }

  const mappedDotted = host.match(/^::ffff:(\d{1,3}\.\d{1,3}\.\d{1,3}\.\d{1,3})$/)
  if (mappedDotted) {
    return isPrivateIpv4(mappedDotted[1])
  }
  const mappedHex = host.match(/^::ffff:([0-9a-f]{1,4}):([0-9a-f]{1,4})$/)
  if (mappedHex) {
    const hi = Number.parseInt(mappedHex[1], 16)
    const lo = Number.parseInt(mappedHex[2], 16)
    const ipv4 = `${(hi >> 8) & 0xff}.${hi & 0xff}.${(lo >> 8) & 0xff}.${lo & 0xff}`
    return isPrivateIpv4(ipv4)
  }

  return false
}

export function validateUrl(value: unknown, fieldName: string = 'URL'): UrlValidationResult {
  if (typeof value !== 'string') {
    return { valid: false, error: `${fieldName} 必须是字符串` }
  }

  try {
    const url = new URL(value)
    if (!['http:', 'https:'].includes(url.protocol)) {
      return { valid: false, error: `${fieldName} 必须使用 HTTP 或 HTTPS 协议` }
    }

    const hostname = url.hostname.toLowerCase().replace(/^\[|\]$/g, '').replace(/\.+$/, '')
    if (!hostname) {
      return { valid: false, error: `${fieldName} 格式不正确` }
    }

    if (
      hostname === 'localhost' ||
      hostname.endsWith('.localhost') ||
      hostname.endsWith('.local') ||
      hostname.endsWith('.internal') ||
      hostname === 'host.docker.internal' ||
      isPrivateIpv4(hostname) ||
      isPrivateIpv6(hostname)
    ) {
      return { valid: false, error: `${fieldName} 不能指向内部网络地址` }
    }

    return { valid: true }
  } catch {
    return { valid: false, error: `${fieldName} 格式不正确` }
  }
}
