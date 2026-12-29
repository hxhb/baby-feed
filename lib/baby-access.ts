/**
 * Central authorization layer for baby-scoped data.
 *
 * A baby is shared through BabyMember rows. Every read/write path that touches
 * a baby or its records must resolve access here instead of filtering by
 * Baby.createdBy, so family members can collaborate on the same baby.
 */

import { prisma } from '@/lib/prisma'
import { inGrowthPilot } from '@/lib/growth-rollout'

export const BABY_ROLES = ['OWNER', 'EDITOR', 'VIEWER'] as const
export type BabyRole = (typeof BABY_ROLES)[number]

const ROLE_RANK: Record<BabyRole, number> = {
  VIEWER: 1,
  EDITOR: 2,
  OWNER: 3,
}

export interface BabyAccess {
  babyId: string
  userId: string
  role: BabyRole
  relationLabel: string | null
}

export type BabyAccessDenied = { ok: false; status: 403 | 404; error: string }
export type BabyAccessResult = { ok: true; access: BabyAccess } | BabyAccessDenied

export function normalizeBabyRole(value: unknown): BabyRole {
  return typeof value === 'string' && (BABY_ROLES as readonly string[]).includes(value)
    ? (value as BabyRole)
    : 'VIEWER'
}

export function roleAtLeast(role: BabyRole, minimum: BabyRole): boolean {
  return ROLE_RANK[role] >= ROLE_RANK[minimum]
}

/**
 * Resolve the caller's membership for a baby.
 *
 * Falls back to Baby.createdBy so databases created before the sharing feature
 * (or through `prisma db push` in development) keep working; the missing
 * membership row is healed on first access.
 */
export async function getBabyAccess(userId: string, babyId: string): Promise<BabyAccess | null> {
  const membership = await prisma.babyMember.findUnique({
    where: { babyId_userId: { babyId, userId } },
    select: { role: true, relationLabel: true },
  })

  if (membership) {
    return { babyId, userId, role: normalizeBabyRole(membership.role), relationLabel: membership.relationLabel }
  }

  const baby = await prisma.baby.findFirst({
    where: { id: babyId, createdBy: userId },
    select: { id: true },
  })
  if (!baby) return null

  await prisma.babyMember.upsert({
    where: { babyId_userId: { babyId, userId } },
    create: { babyId, userId, role: 'OWNER' },
    update: {},
  })

  return { babyId, userId, role: 'OWNER', relationLabel: null }
}

export async function requireBabyAccess(
  userId: string,
  babyId: string,
  minimum: BabyRole = 'VIEWER',
): Promise<BabyAccessResult> {
  const access = await getBabyAccess(userId, babyId)
  if (!access) {
    return { ok: false, status: 404, error: '婴儿不存在' }
  }
  if (!roleAtLeast(access.role, minimum)) {
    return { ok: false, status: 403, error: '没有权限执行此操作' }
  }
  return { ok: true, access }
}

export interface AccessibleBaby {
  id: string
  name: string
  birthDate: Date
  gender: string
  createdAt: Date
  updatedAt: Date
  createdBy: string
  role: BabyRole
  relationLabel: string | null
  memberCount: number
  growthEnabled: boolean
}

export async function getBabyForUser(userId: string, babyId: string): Promise<AccessibleBaby | null> {
  const access = await getBabyAccess(userId, babyId)
  if (!access) return null
  const baby = await prisma.baby.findUnique({
    where: { id: babyId },
    select: {
      id: true,
      name: true,
      birthDate: true,
      gender: true,
      createdAt: true,
      updatedAt: true,
      createdBy: true,
      _count: { select: { members: true } },
    },
  })
  if (!baby) return null
  return {
    id: baby.id,
    name: baby.name,
    birthDate: baby.birthDate,
    gender: baby.gender,
    createdAt: baby.createdAt,
    updatedAt: baby.updatedAt,
    createdBy: baby.createdBy,
    role: access.role,
    relationLabel: access.relationLabel,
    memberCount: baby._count.members,
    growthEnabled: inGrowthPilot(baby.id),
  }
}

export async function getBabiesForUser(userId: string): Promise<AccessibleBaby[]> {
  const babies = await prisma.baby.findMany({
    where: {
      OR: [
        { members: { some: { userId } } },
        { createdBy: userId },
      ],
    },
    orderBy: { createdAt: 'asc' },
    select: {
      id: true,
      name: true,
      birthDate: true,
      gender: true,
      createdAt: true,
      updatedAt: true,
      createdBy: true,
      members: { where: { userId }, select: { role: true, relationLabel: true } },
      _count: { select: { members: true } },
    },
  })

  const unhealed = babies.filter(baby => baby.members.length === 0)
  for (const baby of unhealed) {
    await prisma.babyMember.upsert({
      where: { babyId_userId: { babyId: baby.id, userId } },
      create: { babyId: baby.id, userId, role: 'OWNER' },
      update: {},
    })
  }

  return babies.map(baby => {
    const membership = baby.members[0]
    return {
      id: baby.id,
      name: baby.name,
      birthDate: baby.birthDate,
      gender: baby.gender,
      createdAt: baby.createdAt,
      updatedAt: baby.updatedAt,
      createdBy: baby.createdBy,
      role: normalizeBabyRole(membership?.role ?? 'OWNER'),
      relationLabel: membership?.relationLabel ?? null,
      memberCount: baby._count.members + (membership ? 0 : 1),
      growthEnabled: inGrowthPilot(baby.id),
    }
  })
}

export async function getAccessibleBabyIds(userId: string): Promise<string[]> {
  const babies = await getBabiesForUser(userId)
  return babies.map(baby => baby.id)
}

export async function getBabyMemberUserIds(babyId: string): Promise<string[]> {
  const members = await prisma.babyMember.findMany({ where: { babyId }, select: { userId: true } })
  return members.map(member => member.userId)
}

export async function countBabyOwners(babyId: string): Promise<number> {
  return prisma.babyMember.count({ where: { babyId, role: 'OWNER' } })
}

