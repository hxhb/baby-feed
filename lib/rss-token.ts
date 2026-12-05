import { createHash, randomBytes } from 'node:crypto'

export function hashRssToken(token: string): string {
  return createHash('sha256').update(token).digest('hex')
}

export function isRssToken(token: string | null): token is string {
  return token !== null && /^bfr_[a-f0-9]{64}$/.test(token)
}

export function generateRssToken() {
  const token = `bfr_${randomBytes(32).toString('hex')}`
  return { token, tokenHash: hashRssToken(token) }
}
