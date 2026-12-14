import {
  BEIJING_OFFSET_MS,
  DAY_MS,
  getBeijingDateStr,
  getBeijingTimeStr,
  shiftBeijingDate,
} from './beijing-date.ts'

export const BEIJING_OFFSET = BEIJING_OFFSET_MS
export { DAY_MS }

export function beijingDate(date: Date): string {
  return getBeijingDateStr(date)
}

export function shiftDate(date: string, days: number): string {
  return shiftBeijingDate(date, days)
}

export function beijingTime(value: string | Date): string {
  return getBeijingTimeStr(value)
}
