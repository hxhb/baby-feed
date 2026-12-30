import { careEndpoint, growthError } from '@/lib/growth-api'
import { checkupReport } from '@/lib/growth-service'
import { parseCheckupWrite, validateCareDate } from '@/lib/checkups'
import { CheckupConflict, writeVisitNote, writeCheckupVisit, writeCheckupResult } from '@/lib/checkup-write'
import { publishHealthChanges } from '@/lib/health-write-effects'
import { prisma } from '@/lib/prisma'
import { withBabyWrite } from '@/lib/baby-access'

export const GET = careEndpoint('VIEWER', () => true, babyId => checkupReport(prisma, babyId))

const conflict = () => growthError('就诊资料已被其他家庭成员修改，已保留本地输入。请核对最新资料后再保存。', 409)

export const PUT = careEndpoint('EDITOR', parseCheckupWrite, async (babyId, userId, input) => {
  const result = await withBabyWrite({ babyId, userId }, 'EDITOR', async db => {
    const report = await checkupReport(db, babyId)
    const { birth, today, nodes } = report
    const invalid = validateCareDate(input, birth, today, nodes)
    if (invalid) return invalid
    if (input.action === 'profile') {
      await db.careProfile.upsert({ where: { babyId }, create: { babyId, ...input.profile }, update: input.profile })
    } else if (input.action === 'note') {
      await writeVisitNote(db, report, userId, input)
    } else if (input.action === 'visit') {
      return writeCheckupVisit(db, report, userId, input)
    } else {
      await writeCheckupResult(db, report, userId, input)
    }
    return []
  }).catch(error => {
    if (error instanceof CheckupConflict || (input.action !== 'profile' && ['P2002', 'P2025'].includes(error?.code))) return conflict()
    throw error
  })
  if (result === null) return growthError('成员权限已变更', 403)
  if (typeof result === 'string') return growthError(result)
  if (!Array.isArray(result)) return result
  if (result.length) await publishHealthChanges(userId, result)
  return { ok: true }
})
