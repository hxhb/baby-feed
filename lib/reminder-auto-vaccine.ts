import { createHash } from 'node:crypto'
import { DAY_MS, getBeijingDateStr, getBeijingDayRange } from './beijing-date.ts'
import { growthBabyLabel } from './growth-event.ts'
import { logError } from './logger.ts'
import type { Prisma, ReminderRule } from '@/app/generated/prisma/client'

type VaccineReminderDb = Pick<
  Prisma.TransactionClient,
  'user' | 'healthRecord' | 'reminderRule' | 'babyMember'
>

interface VaccineReminderDefaults {
  windowDays: number
  repeatHours: number
  scheduleStart: string
  scheduleEnd: string
}

export const vaccineReminderDefaults: VaccineReminderDefaults = {
  windowDays: 3,
  repeatHours: 5,
  scheduleStart: '09:00',
  scheduleEnd: '22:00',
}

function vaccineInfo(record: {
  vaccineName: string | null
  vaccineDoseNumber: number | null
  vaccineTotalDoses: number | null
}): string {
  const parts = [record.vaccineName || '疫苗']
  if (record.vaccineDoseNumber && record.vaccineTotalDoses) {
    parts.push(`第${record.vaccineDoseNumber}针/共${record.vaccineTotalDoses}针`)
  } else if (record.vaccineDoseNumber) {
    parts.push(`第${record.vaccineDoseNumber}针`)
  }
  return parts.join(' ')
}

function readDefaults(value: string | null) {
  if (!value) return null
  try {
    const settings = JSON.parse(value)
    return settings?.autoVaccineReminder === true ? { ...vaccineReminderDefaults, ...settings.vaccineReminderDefaults } : null
  } catch (error) {
    logError('[Reminder] Invalid vaccine reminder settings', error)
    return null
  }
}

const managedRules = {
  OR: [
    { sourceKey: { startsWith: 'auto-vaccine:' } },
    { sourceKey: null, triggerType: 'event_window', name: { startsWith: '疫苗后测体温' } },
  ],
}
const disabled = { enabled: false, nextCheckAt: null, lastFiredAt: null }

async function vaccineRuleValues(db: VaccineReminderDb, userId: string, babyId: string, date: string, defaults: VaccineReminderDefaults, now: Date) {
  const { start, end } = getBeijingDayRange(date)
  const upper = end.getTime() < now.getTime() ? end : now
  if (upper < start) return null
  const records = await db.healthRecord.findMany({
    where: { babyId, type: 'VACCINE', recordedAt: { gte: start, lte: upper } },
    orderBy: [{ recordedAt: 'asc' }, { id: 'asc' }],
    select: { id: true, vaccineName: true, vaccineDoseNumber: true, vaccineTotalDoses: true, recordedAt: true },
  })
  const anchorTime = records.at(-1)?.recordedAt
  if (!anchorTime) return null
  const expiresAt = new Date(anchorTime.getTime() + defaults.windowDays * DAY_MS)
  if (expiresAt <= now) return null
  const activeSchedule = JSON.stringify({ windows: [{ start: defaults.scheduleStart, end: defaults.scheduleEnd }] })
  const snapshot = createHash('sha256').update(JSON.stringify([records, activeSchedule])).digest('hex')
  const trigger = {
    anchorTime: anchorTime.toISOString(), windowHours: defaults.windowDays * 24,
    repeatIntervalMinutes: defaults.repeatHours * 60,
  }
  return {
    userId, babyId, enabled: true, triggerType: 'event_window', advanceMinutes: 0,
    name: records.length === 1 ? `疫苗后测体温 · ${records[0].vaccineName || '疫苗'}` : `疫苗后测体温 · 今日${records.length}针`,
    triggerConfig: JSON.stringify({ ...trigger, snapshot }),
    activeSchedule, expiresAt,
    notifyTitle: `该给${growthBabyLabel(userId, babyId)}测体温了`,
    notifyBody: `疫苗接种后体温监测 · ${records.map(vaccineInfo).join('\n')}`,
  }
}

export async function vaccineReminderIsCurrent(db: VaccineReminderDb, rule: Pick<ReminderRule,
  'userId' | 'babyId' | 'sourceKey' | 'triggerConfig' | 'expiresAt' | 'activeSchedule' | 'name' | 'notifyBody'>, now: Date) {
  const { userId, babyId, sourceKey, expiresAt } = rule
  if ((expiresAt && expiresAt <= now) || !sourceKey) return false
  const date = sourceKey.split(':').at(-1)!
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || ![`auto-vaccine:${date}`, `auto-vaccine:${userId}:${date}`].includes(sourceKey)) return false
  const member = await db.babyMember.findUnique({
    where: { babyId_userId: { babyId, userId } },
    select: { user: { select: { reminderSettings: true } } },
  })
  const defaults = readDefaults(member?.user.reminderSettings ?? null)
  if (!defaults) return false
  const current = await vaccineRuleValues(db, userId, babyId, date, defaults, now)
  if (!current || current.activeSchedule !== rule.activeSchedule || current.name !== rule.name || current.notifyBody !== rule.notifyBody) return false
  if (expiresAt && current.expiresAt.getTime() !== expiresAt.getTime()) return false
  if (current.triggerConfig === rule.triggerConfig) return !!expiresAt
  const legacy = JSON.parse(current.triggerConfig)
  delete legacy.snapshot
  return JSON.stringify(legacy) === rule.triggerConfig
}

export async function syncUserVaccineReminders(db: VaccineReminderDb, userId: string, settings: string, now = new Date()) {
  const defaults = readDefaults(settings)
  const where = { userId, ...managedRules }
  if (!defaults) {
    await db.reminderRule.updateMany({ where, data: disabled })
    return
  }
  const records = await db.healthRecord.findMany({
    where: {
      type: 'VACCINE', baby: { members: { some: { userId } } },
      recordedAt: { gt: new Date(now.getTime() - defaults.windowDays * DAY_MS), lte: now },
    },
    select: { babyId: true, recordedAt: true },
  })
  const datesByBaby = new Map<string, Set<string>>()
  for (const record of records) {
    const dates = datesByBaby.get(record.babyId) ?? new Set<string>()
    dates.add(getBeijingDateStr(record.recordedAt))
    datesByBaby.set(record.babyId, dates)
  }
  const current: { babyId: string; sourceKey: string }[] = []
  for (const [babyId, dates] of datesByBaby) {
    current.push(...await syncMemberVaccineReminders(db, userId, babyId, dates, defaults, now))
  }
  await db.reminderRule.updateMany({
    where: { ...where, enabled: true, ...(current.length ? { NOT: current } : {}) },
    data: disabled,
  })
}

export async function syncAutoVaccineReminders(params: {
  userId: string
  babyId: string
  recordedAtValues: Date[]
  db: VaccineReminderDb
}): Promise<void> {
  const { db, babyId } = params
  const dates = new Set(params.recordedAtValues.map(getBeijingDateStr))
  const now = new Date()
  const members = await db.babyMember.findMany({
    where: { babyId }, select: { userId: true, user: { select: { reminderSettings: true } } },
  })
  for (const { userId, user } of members) {
    const defaults = readDefaults(user.reminderSettings)
    if (!defaults) {
      await db.reminderRule.updateMany({ where: { userId, babyId, ...managedRules }, data: disabled })
    } else {
      await syncMemberVaccineReminders(db, userId, babyId, dates, defaults, now)
    }
  }
}

async function syncMemberVaccineReminders(db: VaccineReminderDb, userId: string, babyId: string,
  dates: Set<string>, defaults: VaccineReminderDefaults, now: Date) {
  const current: { babyId: string; sourceKey: string }[] = []
  for (const date of dates) {
    const sharedKey = `auto-vaccine:${date}`
    const personalKey = `auto-vaccine:${userId}:${date}`
    const shared = await db.reminderRule.findUnique({
      where: { babyId_sourceKey: { babyId, sourceKey: sharedKey } },
    })
    const sourceKey = shared && shared.userId !== userId ? personalKey : sharedKey
    const { start, end } = getBeijingDayRange(date)
    const values = await vaccineRuleValues(db, userId, babyId, date, defaults, now)
    const personal = await db.reminderRule.findFirst({
      where: { userId, babyId, sourceKey: personalKey },
    })
    const managed = shared?.userId === userId ? shared : personal
    if (personal && managed?.id !== personal.id && personal.enabled) {
      await db.reminderRule.updateMany({ where: { id: personal.id, babyId, userId }, data: disabled })
    }
    const legacyWhere = { userId, babyId, sourceKey: null, triggerType: 'event_window',
      name: { startsWith: '疫苗后测体温' }, createdAt: { gte: start, lte: end } }
    const legacy = managed ? null : await db.reminderRule.findFirst({
      where: legacyWhere,
      orderBy: { createdAt: 'asc' },
    })
    const existing = managed ?? legacy
    const unchanged = existing?.enabled && existing.triggerConfig === values?.triggerConfig
    const data = values ? {
      ...values, sourceKey,
      lastFiredAt: unchanged ? existing.lastFiredAt : null,
      nextCheckAt: unchanged ? existing.nextCheckAt : null,
    } : null
    if (existing) {
      await db.reminderRule.updateMany({
        where: { id: existing.id, userId, babyId },
        data: data ?? { ...disabled, sourceKey },
      })
    } else if (data) {
      try {
        await db.reminderRule.create({ data })
      } catch (error) {
        if (sourceKey === sharedKey && error && typeof error === 'object' && 'code' in error && error.code === 'P2002') {
          await db.reminderRule.create({ data: { ...data, sourceKey: personalKey } })
          current.push({ babyId, sourceKey: personalKey })
          await db.reminderRule.updateMany({ where: legacyWhere, data: disabled })
          continue
        }
        throw error
      }
    }
    if (data) current.push({ babyId, sourceKey })
    await db.reminderRule.updateMany({ where: legacyWhere, data: disabled })
  }
  return current
}
