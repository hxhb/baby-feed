import { currentBaby } from './family.ts'

export interface TimelineLocation {
  babyId?: unknown
  date?: unknown
}

export function isCalendarDate(value: unknown): value is string {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false
  const date = new Date(`${value}T12:00:00Z`)
  return Number.isFinite(date.getTime()) && date.toISOString().slice(0, 10) === value
}

export function selectTimelineLocation(location: TimelineLocation, babies: { id: string }[], activeBabyId: string | null, today: string) {
  const explicitDate = isCalendarDate(location.date) && location.date <= today
  const requestedBaby = typeof location.babyId === 'string' && babies.some(baby => baby.id === location.babyId) ? location.babyId : null
  return {
    date: explicitDate ? location.date as string : today,
    babyId: requestedBaby ?? currentBaby(babies, activeBabyId, 'first')?.id ?? null,
    explicitDate,
  }
}

export function timelineUrl(babyId: string, date: string, siteUrl?: string) {
  const query = new URLSearchParams({ babyId, date })
  const path = `/timeline?${query.toString()}`
  return siteUrl ? new URL(path, siteUrl).toString() : path
}

export function safeLoginReturnPath(value: string | undefined, origin: string): string {
  try {
    const target = new URL(value || '/', origin)
    if (target.origin !== new URL(origin).origin || !['http:', 'https:'].includes(target.protocol) || target.username || target.password) return '/'
    if (target.pathname === '/login') return '/'
    return target.pathname + target.search + target.hash
  } catch {
    return '/'
  }
}
