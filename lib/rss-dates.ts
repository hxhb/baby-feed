export const DAY_MS = 86_400_000
export const BEIJING_OFFSET = 8 * 60 * 60 * 1000

export function beijingDate(date: Date): string {
  return new Date(date.getTime() + BEIJING_OFFSET).toISOString().slice(0, 10)
}

export function shiftDate(date: string, days: number): string {
  return new Date(Date.parse(`${date}T00:00:00Z`) + days * DAY_MS).toISOString().slice(0, 10)
}

export function beijingTime(value: string | Date): string {
  return new Date(new Date(value).getTime() + BEIJING_OFFSET).toISOString().slice(11, 16)
}
