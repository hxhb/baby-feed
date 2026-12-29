import type { Prisma } from '@/app/generated/prisma/client'
import { getBeijingDateStartMs, getBeijingDateStr } from './beijing-date.ts'
import { measurements, type parseCheckupWrite } from './checkups.ts'
import type { CheckupReport } from './growth-service.ts'
import { healthFieldsChanged, healthRelations, prepareHealthChange, type HealthChange } from './health-write-effects.ts'
import { nextWriteVersion } from './write-version.ts'

type Input = NonNullable<ReturnType<typeof parseCheckupWrite>>

export class CheckupConflict extends Error {}

function checkVersion(expected: string | null | undefined, current?: string) {
  if (expected !== undefined && expected !== (current ?? null)) throw new CheckupConflict()
  return current ? new Date(current) : null
}

function requireMatch(count: number) {
  if (count !== 1) throw new CheckupConflict()
}

export async function writeVisitNote(db: Prisma.TransactionClient, report: CheckupReport, userId: string, input: Extract<Input, { action: 'note' }>) {
  const identity = { babyId: report.babyId, visitKey: input.key }
  const current = report.notes.find(note => note.visitKey === input.key)
  const { expectedUpdatedAt, note } = input
  const version = checkVersion(expectedUpdatedAt, current?.updatedAt)
  const changed = Object.entries(note).some(([key, value]) =>
    value !== undefined && value !== (current?.[key as keyof typeof note] ?? null))
  if (!changed) return
  const fields = { ...note, updatedBy: userId }
  const updatedAt = nextWriteVersion(version)
  if (expectedUpdatedAt === undefined) {
    await db.visitNote.upsert({
      where: { babyId_visitKey: identity },
      create: { ...identity, ...fields },
      update: { ...fields, updatedAt },
    })
    return
  }
  if (!version) {
    await db.visitNote.create({ data: { ...identity, ...fields } })
    return
  }
  const result = await db.visitNote.updateMany({
    where: { ...identity, updatedAt: version },
    data: { ...fields, updatedAt },
  })
  requireMatch(result.count)
}

export async function writeCheckupResult(db: Prisma.TransactionClient, report: CheckupReport, userId: string, input: Extract<Input, { action: 'result' }>) {
  const identity = { babyId: report.babyId, itemKey: input.key }
  const current = report.nodes.flatMap(node => node.items).find(item => item.itemKey === input.key)?.result
  const version = checkVersion(input.expectedUpdatedAt, current?.updatedAt)
  if (!input.date) {
    const removed = await db.checkupItemResult.deleteMany({ where: { ...identity, ...(version && { updatedAt: version }) } })
    if (version) requireMatch(removed.count)
    return
  }
  const { date, pending, resultValue, unit } = input
  if (current?.date === date && current.pending === pending &&
    (resultValue === undefined || resultValue === current.resultValue) && (unit === undefined || unit === current.unit)) return
  const fields = { date, pending, updatedBy: userId, resultValue, unit, updatedAt: nextWriteVersion(version) }
  if (input.expectedUpdatedAt === undefined) {
    await db.checkupItemResult.upsert({ where: { babyId_itemKey: identity }, create: { ...identity, ...fields }, update: fields })
  } else if (!version) {
    await db.checkupItemResult.create({ data: { ...identity, ...fields } })
  } else {
    const result = await db.checkupItemResult.updateMany({ where: { ...identity, updatedAt: version }, data: fields })
    requireMatch(result.count)
  }
}

export async function writeCheckupVisit(db: Prisma.TransactionClient, report: CheckupReport, userId: string, input: Extract<Input, { action: 'visit' }>) {
  const identity = { babyId: report.babyId, visitKey: input.key }
  const changes: HealthChange[] = []
  const visit = report.nodes.find(node => node.visitKey === input.key)?.visit
  const version = checkVersion(input.expectedUpdatedAt, visit?.updatedAt)
  if (!input.date) {
    const removed = await db.checkupRecord.deleteMany({ where: { ...identity, ...(version && { updatedAt: version }) } })
    if (version) requireMatch(removed.count)
    return changes
  }
  const recordedAt = new Date(getBeijingDateStartMs(input.date))
  const existing = await db.healthRecord.findMany({ where: identity, include: healthRelations })
  for (const { type, field } of measurements) {
    const previous = existing.find(row => row.type === type)
    checkVersion(input.expectedReadingUpdatedAt[field], previous?.updatedAt.toISOString())
    const value = input.readings[field]
    if (!previous && value === undefined) continue
    const fields = {
      recordedAt: previous && getBeijingDateStr(previous.recordedAt) === input.date ? previous.recordedAt : recordedAt,
      ...(value === undefined ? {} : { [field]: value, customName: type === 'CUSTOM' ? '头围' : null }),
    }
    if (previous && !healthFieldsChanged(previous, fields)) continue
    const record = previous
      ? await db.healthRecord.update({
        where: { id: previous.id, updatedAt: previous.updatedAt },
        data: { ...fields, updatedAt: nextWriteVersion(previous.updatedAt) }, include: healthRelations,
      })
      : await db.healthRecord.create({ data: { ...identity, type, ...fields, createdBy: userId }, include: healthRelations })
    changes.push(await prepareHealthChange(db, userId, previous ?? null, record))
  }
  if (visit?.date !== input.date || changes.length) {
    const fields = { date: input.date, updatedBy: userId, updatedAt: nextWriteVersion(version) }
    if (input.expectedUpdatedAt === undefined) {
      await db.checkupRecord.upsert({ where: { babyId_visitKey: identity }, create: { ...identity, ...fields }, update: fields })
    } else if (!version) {
      await db.checkupRecord.create({ data: { ...identity, ...fields } })
    } else {
      const result = await db.checkupRecord.updateMany({ where: { ...identity, updatedAt: version }, data: fields })
      requireMatch(result.count)
    }
  }
  return changes
}
