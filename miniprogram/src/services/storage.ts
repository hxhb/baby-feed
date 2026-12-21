import Taro from '@tarojs/taro'

export interface User {
  id: string
  name: string | null
  email: string | null
  activeBabyId?: string | null
  hasPassword?: boolean
  wechatBound?: boolean
}

export interface TokenPair {
  accessToken: string
  refreshToken: string
  expiresIn: number
}

export interface Session extends TokenPair {
  user: User
  activeBabyId: string | null
}

const SESSION_KEY = `baby-feed.session:${__API_BASE_URL__}`
let sessionVersion = 0

export function validTokens(tokens: TokenPair | null | undefined): tokens is TokenPair {
  return typeof tokens?.accessToken === 'string' && Boolean(tokens.accessToken)
    && typeof tokens.refreshToken === 'string' && Boolean(tokens.refreshToken)
    && Number.isFinite(tokens.expiresIn) && tokens.expiresIn > 0
}

export function getSession(): Session | null {
  const session = Taro.getStorageSync<Session | undefined>(SESSION_KEY)
  return validTokens(session) && session.user?.id ? session : null
}

export function getSessionVersion(): number {
  return sessionVersion
}

export function saveSession(tokens: TokenPair, user: User): void {
  if (!validTokens(tokens) || !user?.id) throw new Error('服务端返回的登录信息不完整')
  const session: Session = {
    accessToken: tokens.accessToken,
    refreshToken: tokens.refreshToken,
    expiresIn: tokens.expiresIn,
    user,
    activeBabyId: user.activeBabyId ?? null,
  }
  Taro.setStorageSync(SESSION_KEY, session)
  sessionVersion += 1
}

export function updateTokens(tokens: TokenPair, version: number): boolean {
  const session = getSession()
  if (!session || version !== sessionVersion) return false

  const { accessToken, refreshToken, expiresIn } = tokens
  Taro.setStorageSync(SESSION_KEY, { ...session, accessToken, refreshToken, expiresIn })
  return true
}

export function updateUser(user: User, version: number): void {
  const session = getSession()
  if (!session || version !== sessionVersion || session.user.id !== user.id) return

  Taro.setStorageSync(SESSION_KEY, {
    ...session,
    user,
    activeBabyId: user.activeBabyId ?? null,
  })
}

export function clearSession(): void {
  Taro.removeStorageSync(SESSION_KEY)
  sessionVersion += 1
}
