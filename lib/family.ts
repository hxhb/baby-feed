export const BABY_ROLES = ['OWNER', 'EDITOR', 'VIEWER'] as const
export type Role = typeof BABY_ROLES[number]
export type InviteRole = Exclude<Role, 'OWNER'>
export const roleLabels: Record<Role, string> = { OWNER: '所有者', EDITOR: '可记录', VIEWER: '只读' }

export interface User {
  id: string
  name: string
  email: string | null
  activeBabyId: string | null
  hasPassword?: boolean
  wechatBound?: boolean
}

export type BabyInput = { name: string; birthDate: string; gender: 'MALE' | 'FEMALE' }
export type Baby = BabyInput & {
  id: string
  createdAt: string
  role: Role
  memberCount: number
  relationLabel: string | null
}
export interface Member {
  id: string
  userId: string
  name: string
  email: string | null
  role: Role
  relationLabel: string | null
  createdAt: string
  isMe: boolean
}
export interface Invite {
  id: string
  code: string
  role: InviteRole
  expiresAt: string | null
  maxUses: number
  usedCount: number
}
export type Family = { babyId: string; role: Role; canManage: boolean; members: Member[]; invites: Invite[] }
export type Household = { user: User; babies: Baby[]; current?: Baby }
export const FAMILY_INVITE_CODE = /^[a-f0-9]{12}$/

export function isInviteRole(role: unknown): role is InviteRole {
  return role === 'EDITOR' || role === 'VIEWER'
}

export function familyCode(value?: string) {
  const code = value?.trim().toLowerCase() ?? ''
  return FAMILY_INVITE_CODE.test(code) ? code : ''
}

export function inviteAvailable(invite: Invite, now = Date.now()) {
  return Boolean(familyCode(invite.code)) && (!invite.expiresAt || Date.parse(invite.expiresAt) > now)
    && (invite.maxUses === 0 || invite.usedCount < invite.maxUses)
}

export function currentBaby<T extends { id: string }>(
  babies: readonly T[], activeBabyId?: string | null, fallback: 'only' | 'first' = 'only',
): T | undefined {
  return babies.find(baby => baby.id === activeBabyId)
    ?? (fallback === 'first' || babies.length === 1 ? babies[0] : undefined)
}
