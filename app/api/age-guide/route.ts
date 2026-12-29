import { careEndpoint } from '@/lib/growth-api'
import { guideReport } from '@/lib/guide-service'
import { guideVersion, stages } from '@/lib/age-guidance'
import { prisma } from '@/lib/prisma'

export const GET = careEndpoint('VIEWER', ({ month }) => {
  if (month === undefined) return { month: undefined }
  return typeof month === 'string' && /^(?:[0-9]|[1-7]\d|8[0-3])$/.test(month) ? { month: Number(month) } : null
}, (babyId, userId, input) => guideReport(babyId, userId, input.month))

export const PUT = careEndpoint('VIEWER', ({ guideKey, field, value }) => {
  if (typeof guideKey !== 'string' || !stages.some(stage => guideKey === `${guideVersion}:${stage.month}`) ||
    typeof field !== 'string' || !['starred', 'read', 'deferred'].includes(field) || typeof value !== 'boolean') return null
  return { guideKey, field, value }
}, async (babyId, userId, { guideKey, field, value }) => {
  const { id: memberId } = await prisma.babyMember.findUniqueOrThrow({
    where: { babyId_userId: { babyId, userId } }, select: { id: true },
  })
  const identity = { memberId, guideKey }
  await prisma.growthGuideState.upsert({
    where: { memberId_guideKey: identity }, create: { ...identity, [field]: value }, update: { [field]: value },
  })
  return { ok: true }
})
