import { DAY_MS, getBeijingDateStartMs, getBeijingDateStr, shiftBeijingDate } from './beijing-date.ts'
import { lastMilkFeedingTime, type DayMetricsSummary, type FeedingMetricRecord } from './daily-metrics.ts'
import { getRecordTitle, type FeedingRecordDisplay, type HealthRecordDisplay } from './record-text.ts'
import type { RequestJson } from './family-client.ts'

export type Overview = Pick<DayMetricsSummary,
  'bottleCount' | 'measuredBottleCount' | 'milkMl'
  | 'date' | 'breastFeedingCount' | 'breastBottleCount' | 'totalBreastDuration' | 'totalBreastMilkAmount'
  | 'formulaCount' | 'totalFormulaAmount' | 'sleepCycle' | 'activeOngoingSleep' | 'peeCount' | 'poopCount'
  | 'adGiven' | 'vitaminDGiven' | 'solidFoodCount' | 'temperature' | 'height' | 'weight' | 'lastMilkFeedingTime'>

type Feeding = Omit<FeedingRecordDisplay, 'recordType'>
type Health = Omit<HealthRecordDisplay, 'recordType'>
type Memo = { id: string; title: string; scheduledAt: string }
type DayResponse = Omit<Overview, 'sleepCycle' | 'activeOngoingSleep' | 'lastMilkFeedingTime'> & {
  sleepCycle: { cycle: Overview['sleepCycle']; activeOngoingSleep: Overview['activeOngoingSleep'] }
  feeding: Feeding[]
  health: Health[]
}

export const dashboardIncludes = ['feeding', 'health', 'sleepCycle'] as const
export const memoDays = 3

export function getDashboardSleepDisplayTime(record: Health, date: string) {
  if (record.type !== 'SLEEP' || !record.sleepStartTime) return record.recordedAt
  return getBeijingDateStr(record.sleepStartTime) === date
    ? record.sleepStartTime : record.sleepEndTime ?? record.sleepStartTime
}

export function dashboardDay(babyId: string, summary: Overview, feeding: Feeding[], health: Health[], memos: Memo[]) {
  const records = [
    ...feeding.map(record => ({
      id: record.id, type: record.type, notes: record.notes, time: record.startTime,
      title: getRecordTitle({ ...record, recordType: 'feeding' }),
    })),
    ...health.map(record => ({
      id: record.id, type: record.type, notes: record.notes, time: getDashboardSleepDisplayTime(record, summary.date),
      title: getRecordTitle({ ...record, recordType: 'health' }),
    })),
  ].sort((left, right) => Date.parse(right.time) - Date.parse(left.time))
  const start = getBeijingDateStartMs(summary.date)
  return {
    babyId, summary, records,
    lastMilk: summary.lastMilkFeedingTime,
    memos: memos.map(memo => {
      const offset = (getBeijingDateStartMs(getBeijingDateStr(memo.scheduledAt)) - start) / DAY_MS
      const due = offset < 0 ? `逾期${-offset}天` : offset === 0 ? '今天到期' : `${offset}天后`
      return { id: memo.id, title: memo.title, due, overdue: offset < 0, today: offset === 0 }
    }),
  }
}
export type DashboardDay = ReturnType<typeof dashboardDay>

export async function withPreviousMilk(day: DashboardDay, load: (date: string) => Promise<FeedingMetricRecord[]>) {
  if (day.lastMilk) return day
  const yesterday = shiftBeijingDate(day.summary.date, -1)
  const records = await load(yesterday).catch(() => null)
  return Array.isArray(records) ? { ...day, lastMilk: lastMilkFeedingTime(records, yesterday) } : day
}

export async function fetchDashboard(request: RequestJson, babyId: string, date: string) {
  const query = `babyId=${encodeURIComponent(babyId)}&date=${date}`
  const [day, memos] = await Promise.all([
    request<DayResponse>(`/api/stats/day?${query}&include=${dashboardIncludes.join(',')}`),
    request<Memo[]>(`/api/memo?${query}&completed=false&rangeDays=${memoDays}`),
  ])
  if (day?.date !== date || !Array.isArray(day.feeding) || !Array.isArray(day.health) || !Array.isArray(memos)) {
    throw new Error('今日数据暂不可用')
  }
  const { sleepCycle, feeding, health, ...metrics } = day
  if (!sleepCycle || !('cycle' in sleepCycle)) throw new Error('未收到醒来日睡眠数据')
  const result = dashboardDay(babyId, {
    ...metrics, sleepCycle: sleepCycle.cycle, activeOngoingSleep: sleepCycle.activeOngoingSleep,
    lastMilkFeedingTime: lastMilkFeedingTime(feeding, date),
  }, feeding, health, memos)
  return withPreviousMilk(result, previous =>
    request<Feeding[]>(`/api/feeding?babyId=${encodeURIComponent(babyId)}&date=${previous}`))
}
