import { createComposerDraft, type ActiveRecordTimer, type DraftPatch } from './record-types.ts'
import { getBeijingNow, toBeijingDatetimeLocal, toBeijingISO } from './time.ts'
import type { RequestJson } from './family-client.ts'
import { findActiveOngoingSleep } from './sleep-trend.ts'
import { getBeijingTodayStr } from './beijing-date.ts'

export type BreastTimer = Extract<ActiveRecordTimer, { kind: 'breast' }>
export type SleepTimer = Extract<ActiveRecordTimer, { kind: 'sleep' }>

export const sleepPresets = [
  { label: '30分钟', minutes: 30 }, { label: '1小时', minutes: 60 },
  { label: '1.5小时', minutes: 90 }, { label: '2小时', minutes: 120 },
  { label: '3小时', minutes: 180 }, { label: '整晚', minutes: 600 },
]

export function sleepEndFromDuration(start: string, minutes: number) {
  if (!start || !Number.isInteger(minutes) || minutes <= 0) return ''
  const end = new Date(Date.parse(toBeijingISO(start)) + minutes * 60_000)
  return Number.isFinite(end.getTime()) ? toBeijingDatetimeLocal(end.toISOString()) : ''
}

export function sleepDraftMinutes(start: string, end: string) {
  if (!start || !end) return 0
  const diff = Date.parse(toBeijingISO(end)) - Date.parse(toBeijingISO(start))
  return diff > 0 ? Math.round(diff / 60_000) : 0
}

export async function readOngoingSleep(request: RequestJson, babyId: string) {
  const records = await request<{ id: string; sleepStartTime: string | null; sleepEndTime: string | null; updatedAt?: string }[]>(
    `/api/health?babyId=${encodeURIComponent(babyId)}&type=SLEEP&date=${getBeijingTodayStr()}`,
  )
  if (!Array.isArray(records)) throw new Error('无法核对当前睡眠，请刷新后重试')
  const active = findActiveOngoingSleep(records.flatMap(record => record.sleepStartTime
    ? [{ id: record.id, startTime: record.sleepStartTime, endTime: record.sleepEndTime ?? null }] : []))
  return active && { ...active, updatedAt: records.find(record => record.id === active.id)?.updatedAt }
}

export class SleepChangedError extends Error {
  constructor() {
    super('这条睡眠已结束或已变更，请返回首页刷新')
  }
}

export async function currentSleepWrite(request: RequestJson, babyId: string, recordId: string, expectedStart?: string) {
  const current = await readOngoingSleep(request, babyId)
  if (current?.id !== recordId || (expectedStart && Date.parse(expectedStart) !== Date.parse(current.startTime))) {
    throw new SleepChangedError()
  }
  return { ...current, url: `/api/health/${encodeURIComponent(recordId)}?babyId=${encodeURIComponent(babyId)}&expectOpen=true` }
}

export async function requireNoOngoingSleep(request: RequestJson, babyId: string) {
  if (await readOngoingSleep(request, babyId)) throw new Error('已有进行中的睡眠，请返回首页刷新')
}

export async function cancelSleep(request: RequestJson, babyId: string, recordId: string, expectedStart?: string) {
  const current = await currentSleepWrite(request, babyId, recordId, expectedStart)
  await request(`${current.url}&expectedOngoingStart=${encodeURIComponent(current.startTime)}`, { method: 'DELETE' })
}

export function formatElapsed(totalSeconds: number, padHours = true) {
  const safeSeconds = Math.max(0, totalSeconds)
  const hours = Math.floor(safeSeconds / 3600)
  const minutes = Math.floor((safeSeconds % 3600) / 60)
  const seconds = safeSeconds % 60
  if (hours > 0) {
    return `${String(hours).padStart(padHours ? 2 : 1, '0')}:${String(minutes).padStart(2, '0')}:${String(seconds).padStart(2, '0')}`
  }
  return `${String(minutes).padStart(2, '0')}:${String(seconds).padStart(2, '0')}`
}

export function getBreastTimerSeconds(timer: BreastTimer, now: number) {
  const liveSeconds = Math.max(0, Math.floor((now - timer.startedAt) / 1000))
  return {
    left: timer.leftSeconds + (timer.side === 'left' ? liveSeconds : 0),
    right: timer.rightSeconds + (timer.side === 'right' ? liveSeconds : 0),
  }
}

export function startBreast(babyId: string, side: BreastTimer['side'], now = Date.now()): BreastTimer {
  return { kind: 'breast', babyId, side, startedAt: now, leftSeconds: 0, rightSeconds: 0 }
}

export function switchSide(timer: BreastTimer, now = Date.now()): BreastTimer {
  const { left, right } = getBreastTimerSeconds(timer, now)
  return { ...timer, startedAt: now, side: timer.side === 'left' ? 'right' : 'left', leftSeconds: left, rightSeconds: right }
}

export function finishBreast(timer: BreastTimer, now = Date.now()): DraftPatch {
  const { left, right } = getBreastTimerSeconds(timer, now)
  const minutes = (seconds: number) => seconds > 0 ? String(Math.max(1, Math.round(seconds / 60))) : ''
  return {
    babyId: timer.babyId,
    eventTime: toBeijingDatetimeLocal(new Date(timer.startedAt - (timer.leftSeconds + timer.rightSeconds) * 1000).toISOString()),
    leftBreastDuration: minutes(left), rightBreastDuration: minutes(right),
  }
}

export function wakePatch(babyId: string, startTime: string, recordId?: string, now = getBeijingNow()) {
  return { babyId, eventTime: now, editingRecordId: recordId ?? null,
    originalSleepStart: startTime, sleepStartTime: toBeijingDatetimeLocal(startTime), sleepEndTime: now }
}

export function wakeDraft(babyId: string, startTime: string, recordId?: string, now = getBeijingNow()) {
  return { ...createComposerDraft(babyId, now), ...wakePatch(babyId, startTime, recordId, now) }
}

export async function startSleep(request: RequestJson, babyId: string, now = getBeijingNow()) {
  await requireNoOngoingSleep(request, babyId)
  const recordedAt = toBeijingISO(now)
  const created = await request<{ id: string; sleepStartTime: string }>('/api/health', {
    method: 'POST', data: { babyId, type: 'SLEEP', sleepStartTime: recordedAt, recordedAt },
  })
  const startedAt = Date.parse(created?.sleepStartTime)
  if (!created?.id || !Number.isFinite(startedAt)) throw new Error('未收到入睡信息，请刷新核对')
  return { kind: 'sleep' as const, babyId, startedAt, recordId: created.id }
}

export function parseStoredActiveTimer(value: string): ActiveRecordTimer | null {
  let parsed: Record<string, unknown>
  try {
    parsed = JSON.parse(value)
  } catch {
    return null
  }
  if (!parsed || !Number.isFinite(parsed.startedAt)) return null
  if (
    (parsed.kind !== 'breast' && parsed.kind !== 'sleep')
    || typeof parsed.babyId !== 'string'
    || typeof parsed.startedAt !== 'number'
    || !Number.isFinite(new Date(parsed.startedAt).getTime())
  ) return null
  if (parsed.kind === 'breast') {
    if (
      (parsed.side !== 'left' && parsed.side !== 'right')
      || typeof parsed.leftSeconds !== 'number' || !Number.isFinite(parsed.leftSeconds) || parsed.leftSeconds < 0
      || typeof parsed.rightSeconds !== 'number' || !Number.isFinite(parsed.rightSeconds) || parsed.rightSeconds < 0
      || !Number.isFinite(new Date(parsed.startedAt - (parsed.leftSeconds + parsed.rightSeconds) * 1000).getTime())
    ) return null
  } else if (parsed.recordId !== undefined && typeof parsed.recordId !== 'string') {
    return null
  }
  return parsed as unknown as ActiveRecordTimer
}
