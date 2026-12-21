import { prisma } from '@/lib/prisma'
import crypto from 'crypto'
import type { Prisma } from '@/app/generated/prisma/client'

type InviteDb = Pick<Prisma.TransactionClient, 'siteSettings'>

const INVITE_PREFIX = 'invite:'
export const FAMILY_INVITE_CODE = /^[a-f0-9]{12}$/

export function isInviteRole(role: unknown): role is 'EDITOR' | 'VIEWER' {
  return role === 'EDITOR' || role === 'VIEWER'
}

export async function joinBabyByInvite(tx: Prisma.TransactionClient, code: string, userId: string) {
  const invite = await tx.babyInvite.findUnique({
    where: { code },
    include: { baby: { select: { id: true, name: true } } },
  })
  const now = new Date()
  if (!invite || invite.revokedAt || (invite.expiresAt && invite.expiresAt <= now) || !isInviteRole(invite.role)) {
    throw new Error('INVITE_INVALID')
  }
  const { babyId, createdBy, role, maxUses } = invite
  const issuer = await tx.babyMember.findUnique({
    where: { babyId_userId: { babyId, userId: createdBy } },
    select: { role: true },
  })
  if (issuer?.role !== 'OWNER') throw new Error('INVITE_INVALID')
  const existing = await tx.babyMember.findUnique({
    where: { babyId_userId: { babyId, userId } },
    select: { id: true },
  })
  if (!existing) {
    const claimed = await tx.babyInvite.updateMany({
      where: {
        id: invite.id, revokedAt: null,
        OR: [{ expiresAt: null }, { expiresAt: { gt: now } }],
        ...(maxUses === 0 ? {} : { usedCount: { lt: maxUses } }),
      },
      data: { usedCount: { increment: 1 } },
    })
    if (claimed.count !== 1) throw new Error('INVITE_CONFLICT')
    await tx.babyMember.create({ data: { babyId, userId, role, invitedBy: createdBy } })
  }
  return { babyId, name: invite.baby.name, role: existing ? null : role, alreadyMember: Boolean(existing) }
}

export async function applyRegistrationInvite(tx: Prisma.TransactionClient, code: string | null, userId: string) {
  if (!code) {
    const setting = await tx.siteSettings.findUnique({ where: { key: 'allowRegistration' } })
    if (setting?.value === 'false') throw new Error('REGISTRATION_CLOSED')
    return null
  }
  if (FAMILY_INVITE_CODE.test(code)) {
    const { babyId } = await joinBabyByInvite(tx, code, userId)
    await tx.user.update({ where: { id: userId }, data: { activeBabyId: babyId } })
    return babyId
  }
  if (!/^[a-f0-9]{32}$/.test(code) || !await consumeInviteCode(code, userId, tx)) {
    throw new Error('INVITE_CONFLICT')
  }
  return null
}

interface InviteData {
  createdBy: string
  createdAt: string
  usedBy: string | null
  usedAt: string | null
}

export function generateInviteCode(): string {
  return crypto.randomBytes(16).toString('hex')
}

export async function createInviteCode(createdBy: string): Promise<string> {
  const code = generateInviteCode()
  await prisma.siteSettings.create({
    data: {
      id: `invite_${code}`,
      key: `${INVITE_PREFIX}${code}`,
      value: JSON.stringify({
        createdBy,
        createdAt: new Date().toISOString(),
        usedBy: null,
        usedAt: null,
      } satisfies InviteData),
    },
  })
  return code
}

export async function consumeInviteCode(
  code: string,
  usedBy: string,
  db: InviteDb = prisma,
): Promise<boolean> {
  const record = await db.siteSettings.findUnique({
    where: { key: `${INVITE_PREFIX}${code}` },
  })
  if (!record) return false
  const data: InviteData = JSON.parse(record.value)
  if (data.usedBy !== null) return false
  data.usedBy = usedBy
  data.usedAt = new Date().toISOString()
  const consumed = await db.siteSettings.updateMany({
    where: { key: `${INVITE_PREFIX}${code}`, value: record.value },
    data: { value: JSON.stringify(data) },
  })
  return consumed.count === 1
}

export async function listInviteCodes(): Promise<Array<{ code: string } & InviteData>> {
  const records = await prisma.siteSettings.findMany({
    where: { key: { startsWith: INVITE_PREFIX } },
  })
  return records.map(r => ({
    code: r.key.slice(INVITE_PREFIX.length),
    ...(JSON.parse(r.value) as InviteData),
  }))
}

export async function deleteInviteCode(code: string): Promise<boolean> {
  try {
    await prisma.siteSettings.delete({
      where: { key: `${INVITE_PREFIX}${code}` },
    })
    return true
  } catch {
    return false
  }
}
