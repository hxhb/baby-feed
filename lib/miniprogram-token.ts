/**
 * Token helpers for non-cookie clients (WeChat Mini Program).
 *
 * Access tokens are short-lived HMAC-signed JWTs so API routes can authenticate
 * them without a database round-trip beyond the existing user checks. Refresh
 * tokens are opaque random strings stored as SHA-256 hashes, which makes them
 * revocable.
 */

import crypto from 'crypto'
import { prisma } from './prisma'

export const ACCESS_TOKEN_TTL_SECONDS = 15 * 60
export const REFRESH_TOKEN_TTL_SECONDS = 30 * 24 * 60 * 60
const BIND_TICKET_TTL_SECONDS = 10 * 60

interface BaseTokenPayload {
  iat: number
  exp: number
}

export interface AccessTokenPayload extends BaseTokenPayload {
  purpose: 'access'
  sub: string
  pv: number
}

export interface BindTicketPayload extends BaseTokenPayload {
  purpose: 'bind'
  appId: string
  openId: string
  unionId: string | null
}

function getSecret(): string {
  const secret = process.env.NEXTAUTH_SECRET
  if (!secret) throw new Error('NEXTAUTH_SECRET is required to sign tokens')
  return secret
}

function base64UrlEncode(value: Buffer | string): string {
  return Buffer.from(value).toString('base64url')
}

function sign(payload: BaseTokenPayload): string {
  const header = base64UrlEncode(JSON.stringify({ alg: 'HS256', typ: 'JWT' }))
  const body = base64UrlEncode(JSON.stringify(payload))
  const signature = crypto
    .createHmac('sha256', getSecret())
    .update(`${header}.${body}`)
    .digest('base64url')
  return `${header}.${body}.${signature}`
}

function verify<T extends BaseTokenPayload>(token: string): T | null {
  const parts = token.split('.')
  if (parts.length !== 3) return null

  const [header, body, signature] = parts
  const expected = crypto
    .createHmac('sha256', getSecret())
    .update(`${header}.${body}`)
    .digest('base64url')

  const provided = Buffer.from(signature)
  const computed = Buffer.from(expected)
  if (provided.length !== computed.length || !crypto.timingSafeEqual(provided, computed)) {
    return null
  }

  try {
    const payload = JSON.parse(Buffer.from(body, 'base64url').toString('utf8')) as T
    if (typeof payload.exp !== 'number' || payload.exp * 1000 < Date.now()) return null
    return payload
  } catch {
    return null
  }
}

export function signAccessToken(userId: string, passwordVersion: number): string {
  const now = Math.floor(Date.now() / 1000)
  return sign({
    purpose: 'access',
    sub: userId,
    pv: passwordVersion,
    iat: now,
    exp: now + ACCESS_TOKEN_TTL_SECONDS,
  } as BaseTokenPayload)
}

export function verifyAccessToken(token: string): AccessTokenPayload | null {
  const payload = verify<AccessTokenPayload>(token)
  if (!payload || payload.purpose !== 'access' || typeof payload.sub !== 'string') return null
  return payload
}

export function signBindTicket(identity: { appId: string; openId: string; unionId?: string | null }): string {
  const now = Math.floor(Date.now() / 1000)
  return sign({
    purpose: 'bind',
    appId: identity.appId,
    openId: identity.openId,
    unionId: identity.unionId ?? null,
    iat: now,
    exp: now + BIND_TICKET_TTL_SECONDS,
  } as BaseTokenPayload)
}

export function verifyBindTicket(token: string): BindTicketPayload | null {
  const payload = verify<BindTicketPayload>(token)
  if (!payload || payload.purpose !== 'bind' || typeof payload.openId !== 'string') return null
  return payload
}

export function hashRefreshToken(token: string): string {
  return crypto.createHash('sha256').update(token).digest('hex')
}

export interface IssuedTokens {
  accessToken: string
  refreshToken: string
  expiresIn: number
}

export async function issueTokens(userId: string, passwordVersion: number): Promise<IssuedTokens> {
  const refreshToken = crypto.randomBytes(32).toString('hex')
  await prisma.refreshToken.create({
    data: {
      userId,
      tokenHash: hashRefreshToken(refreshToken),
      expiresAt: new Date(Date.now() + REFRESH_TOKEN_TTL_SECONDS * 1000),
    },
  })

  return {
    accessToken: signAccessToken(userId, passwordVersion),
    refreshToken,
    expiresIn: ACCESS_TOKEN_TTL_SECONDS,
  }
}

export async function rotateRefreshToken(rawToken: string): Promise<{ userId: string; passwordVersion: number; tokens: IssuedTokens } | null> {
  if (typeof rawToken !== 'string' || rawToken.length !== 64) return null
  const tokenHash = hashRefreshToken(rawToken)
  const stored = await prisma.refreshToken.findUnique({
    where: { tokenHash },
    select: { id: true, userId: true, expiresAt: true, revokedAt: true },
  })
  if (!stored || stored.revokedAt || stored.expiresAt < new Date()) return null

  // Consume the token with a conditional write so two concurrent refreshes
  // cannot both succeed; only the first rotation wins.
  const consumed = await prisma.refreshToken.updateMany({
    where: { id: stored.id, revokedAt: null },
    data: { revokedAt: new Date(), lastUsedAt: new Date() },
  })
  if (consumed.count !== 1) return null

  const user = await prisma.user.findUnique({
    where: { id: stored.userId },
    select: { id: true, passwordVersion: true },
  })
  if (!user) return null

  return {
    userId: user.id,
    passwordVersion: user.passwordVersion,
    tokens: await issueTokens(user.id, user.passwordVersion),
  }
}

export async function revokeRefreshToken(rawToken: string): Promise<void> {
  if (typeof rawToken !== 'string' || rawToken.length !== 64) return
  await prisma.refreshToken.updateMany({
    where: { tokenHash: hashRefreshToken(rawToken), revokedAt: null },
    data: { revokedAt: new Date() },
  })
}

export async function revokeAllRefreshTokens(userId: string): Promise<void> {
  await prisma.refreshToken.updateMany({
    where: { userId, revokedAt: null },
    data: { revokedAt: new Date() },
  })
}

