import { revalidatePath } from 'next/cache'
import type { HealthRecord, Prisma } from '@/app/generated/prisma/client'
import { logError } from './logger'
import { rescheduleIntervalRulesForRecordChange } from './reminder-rescheduler'
import { emitHealthCreated, emitHealthUpdated } from './webhook-service'

export const healthRelations = { baby: true, toothEruptions: true } as const
type HealthRow = Prisma.HealthRecordGetPayload<{ include: typeof healthRelations }>

export function healthFieldsChanged(previous: HealthRecord, fields: Partial<HealthRecord>) {
  return Object.entries(fields).some(([key, value]) => {
    const old = previous[key as keyof HealthRecord]
    return old instanceof Date && value instanceof Date ? old.getTime() !== value.getTime() : old !== value
  })
}

export async function prepareHealthChange(db: Prisma.TransactionClient, userId: string, oldRecord: HealthRow | null, newRecord: HealthRow) {
  await rescheduleIntervalRulesForRecordChange({
    userId, babyId: newRecord.babyId, sourceType: 'health', oldRecord, newRecord, db,
  })
  return { oldRecord, newRecord }
}

export type HealthChange = Awaited<ReturnType<typeof prepareHealthChange>>

export async function publishHealthChanges(userId: string, changes: HealthChange[]) {
  if (!changes.length) return
  for (const { oldRecord, newRecord } of changes) {
    const emit = oldRecord
      ? emitHealthUpdated(userId, oldRecord, newRecord, newRecord.baby)
      : emitHealthCreated(userId, newRecord, newRecord.baby)
    await emit.catch(error => logError('Failed to emit health webhook', error))
  }
  revalidatePath('/')
  revalidatePath('/stats')
  revalidatePath('/timeline')
  revalidatePath('/growth')
  revalidatePath('/add')
}
