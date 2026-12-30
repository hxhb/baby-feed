import { revalidatePath } from 'next/cache'
import { careEndpoint, growthError } from '@/lib/growth-api'
import { abilities, observations } from '@/lib/milestones'
import { calendarAge, getBeijingDateStr, getBeijingTodayStr } from '@/lib/beijing-date'
import { validateId } from '@/lib/validation'
import { prisma } from '@/lib/prisma'
import { withBabyWrite } from '@/lib/baby-access'
import { familyAudit, familyAuditSelection } from '@/lib/family-audit'
import { isWriteVersion, nextWriteVersion } from '@/lib/write-version'

export const GET = careEndpoint('VIEWER', () => true, async babyId => {
  const baby = await prisma.baby.findUniqueOrThrow({ where: { id: babyId }, select: {
    ...familyAuditSelection,
    birthDate: true, milestones: { select: { id: true, skill: true, date: true, description: true, updatedBy: true, updatedAt: true } },
  } })
  return { babyId, records: observations(getBeijingDateStr(baby.birthDate), getBeijingTodayStr(), baby.milestones.map(familyAudit(baby))) }
})

export const PUT = careEndpoint('EDITOR', ({ action, id, skill, date, description = '', expectedUpdatedAt }) => {
  if (id !== undefined && !validateId(id).valid) return null
  if (expectedUpdatedAt !== undefined && (!id || !isWriteVersion(expectedUpdatedAt))) return null
  const version = expectedUpdatedAt ? new Date(expectedUpdatedAt) : undefined
  if (action === 'remove' && typeof id === 'string') return { action, id, version } as const
  if (action !== 'save' || typeof skill !== 'string' || !abilities.some(entry => entry[0] === skill) ||
    typeof date !== 'string' || !calendarAge(date, getBeijingTodayStr()) ||
    typeof description !== 'string' || description.length > 500) return null
  return { action, id: id as string | undefined, skill, date, description: description.trim(), version } as const
}, async (babyId, userId, input) => {
  const unavailable = () => input.version
    ? growthError('这条观察已修改或删除，请核对最新记录。', 409)
    : growthError('观察记录不存在', 404)
  const result = await withBabyWrite({ babyId, userId }, 'EDITOR', async tx => {
    if (input.action === 'remove') {
      const deleted = await tx.developmentMilestone.deleteMany({ where: { babyId, id: input.id, updatedAt: input.version } })
      return deleted.count ? { ok: true } : unavailable()
    }
    const baby = await tx.baby.findUniqueOrThrow({ where: { id: babyId }, select: { birthDate: true } })
    if (input.date < getBeijingDateStr(baby.birthDate)) return growthError('观察日期不能早于出生日期')
    const data = { date: input.date, skill: input.skill, description: input.description, updatedBy: userId }
    if (input.id) {
      const current = await tx.developmentMilestone.findFirst({
        where: { babyId, id: input.id },
        select: { updatedAt: true },
      })
      if (!current || (input.version && current.updatedAt.getTime() !== input.version.getTime())) return unavailable()
      const updated = await tx.developmentMilestone.updateMany({
        where: { babyId, id: input.id, updatedAt: current.updatedAt },
        data: { ...data, updatedAt: nextWriteVersion(current.updatedAt) },
      })
      return updated.count === 1 ? { ok: true, id: input.id } : unavailable()
    }
    const record = await tx.developmentMilestone.create({ data: { babyId, ...data } })
    return { ok: true, id: record.id }
  })
  if (result === null) return growthError('成员权限已变更', 403)
  if (!result.ok) return result
  revalidatePath('/growth')
  revalidatePath('/timeline')
  return result
})
