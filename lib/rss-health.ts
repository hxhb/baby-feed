import { getBeijingDateStartMs } from './beijing-date.ts'
import { beijingDate, beijingTime, shiftDate, DAY_MS } from './rss-dates.ts'
import { MAX_SLEEP_MINUTES } from './sleep-trend.ts'
import { formatToothNames } from './tooth-eruptions.ts'

export interface RssHealthRecord {
  type: string
  recordedAt: Date | string
  weight?: number | null
  height?: number | null
  headCircumference?: number | null
  temperature?: number | null
  diaperType?: string | null
  diaperStatus?: string | null
  sleepStartTime?: Date | string | null
  sleepEndTime?: Date | string | null
  sleepQuality?: string | null
  adGiven?: boolean | null
  vitaminDGiven?: boolean | null
  medicationName?: string | null
  medicationDose?: string | null
  vaccineName?: string | null
  vaccineManufacturer?: string | null
  vaccineDoseNumber?: number | null
  vaccineTotalDoses?: number | null
  customName?: string | null
  toothEruptions?: { toothCode: string }[]
  notes?: string | null
}

export interface HealthDay {
  date: string
  recordCount: number
  diaperCount: number
  peeCount: number
  poopCount: number
  mixedCount: number
  diaperStatuses: string[]
  sleepMinutes: number
  sleepCount: number
  unfinishedSleeps: string[]
  temperatures: { value: number; at: string }[]
  adKnown: boolean
  adGiven: boolean
  vitaminDKnown: boolean
  vitaminDGiven: boolean
  events: { at: string; text: string }[]
}

const timestamp = (value: Date | string) => new Date(value).getTime()
const positive = (value: unknown): value is number => typeof value === 'number' && Number.isFinite(value) && value > 0

export function summarizeHealthDays(records: RssHealthRecord[], rangeStart: Date, rangeEnd: Date, now: Date = rangeEnd) {
  const days = new Map<string, HealthDay>()
  const intervals = new Map<string, [number, number][]>()
  const lower = rangeStart.getTime()
  const upper = rangeEnd.getTime()
  const ensureDay = (date: string) => {
    let day = days.get(date)
    if (!day) {
      day = { date, recordCount: 0, diaperCount: 0, peeCount: 0, poopCount: 0, mixedCount: 0, diaperStatuses: [], sleepMinutes: 0, sleepCount: 0, unfinishedSleeps: [], temperatures: [], adKnown: false, adGiven: false, vitaminDKnown: false, vitaminDGiven: false, events: [] }
      days.set(date, day)
    }
    return day
  }
  for (const record of records) {
    if (record.type === 'SLEEP' && record.sleepStartTime) {
      const start = timestamp(record.sleepStartTime)
      const end = record.sleepEndTime ? timestamp(record.sleepEndTime) : NaN
      if (!Number.isFinite(start) || start >= upper) continue
      if (!Number.isFinite(end) || end > now.getTime() || end <= start) {
        // An unfinished record is not evidence that the baby slept continuously until now.
        const date = beijingDate(new Date(start < lower ? upper - 1 : start))
        const day = ensureDay(date)
        day.recordCount++
        day.unfinishedSleeps.push(`${beijingDate(new Date(start))} ${beijingTime(new Date(start))} 入睡，尚无有效结束时间`)
        continue
      }
      if (Math.round((end - start) / 60_000) > MAX_SLEEP_MINUTES) continue
      let cursor = Math.max(start, lower)
      const clippedEnd = Math.min(end, upper)
      while (cursor < clippedEnd) {
        const date = beijingDate(new Date(cursor))
        const nextDay = getBeijingDateStartMs(shiftDate(date, 1))
        const segmentEnd = Math.min(clippedEnd, nextDay)
        const day = ensureDay(date)
        day.recordCount++
        const segments = intervals.get(date) ?? []
        segments.push([cursor, segmentEnd])
        intervals.set(date, segments)
        const observation = [record.sleepQuality, record.notes].filter(Boolean).join('；')
        if (observation) day.events.push({ at: beijingTime(new Date(cursor)), text: `睡眠观察：${observation}` })
        cursor = segmentEnd
      }
      continue
    }
    const at = timestamp(record.recordedAt)
    if (!Number.isFinite(at) || at < lower || at >= upper) continue
    const day = ensureDay(beijingDate(new Date(at)))
    day.recordCount++
    const time = beijingTime(new Date(at))
    if (record.type === 'DIAPER') {
      day.diaperCount++
      if (record.diaperType === 'PEE' || record.diaperType === 'BOTH') day.peeCount++
      if (record.diaperType === 'POOP' || record.diaperType === 'BOTH') day.poopCount++
      if (record.diaperType === 'BOTH') day.mixedCount++
      if (record.diaperStatus) day.diaperStatuses.push(record.diaperStatus)
    } else if (record.type === 'TEMPERATURE' && positive(record.temperature)) {
      day.temperatures.push({ value: record.temperature, at: time })
    } else if (record.type === 'AD_VITAMIN') {
      if (record.adGiven != null) day.adKnown = true
      if (record.vitaminDGiven != null) day.vitaminDKnown = true
      day.adGiven ||= record.adGiven === true
      day.vitaminDGiven ||= record.vitaminDGiven === true
    } else if (record.type === 'MEDICATION') {
      day.events.push({ at: time, text: `用药：${record.medicationName || '未填写药名'}${record.medicationDose ? `，${record.medicationDose}` : ''}${record.notes ? `；${record.notes}` : ''}` })
    } else if (record.type === 'VACCINE') {
      const dose = record.vaccineDoseNumber && record.vaccineTotalDoses ? `，第 ${record.vaccineDoseNumber}/${record.vaccineTotalDoses} 针` : ''
      day.events.push({ at: time, text: `疫苗：${record.vaccineName || '未填写名称'}${record.vaccineManufacturer ? `（${record.vaccineManufacturer}）` : ''}${dose}${record.notes ? `；${record.notes}` : ''}` })
    } else if (record.type === 'TOOTH_ERUPTION') {
      const codes = record.toothEruptions?.map(item => item.toothCode) ?? []
      day.events.push({ at: time, text: `出牙：${codes.length ? `${codes.length} 颗，${formatToothNames(codes)}` : '有出牙记录'}${record.notes ? `；${record.notes}` : ''}` })
    } else if (record.type === 'CUSTOM') {
      const valueText = positive(record.headCircumference) ? ` ${record.headCircumference} cm` : ''
      day.events.push({ at: time, text: `${record.customName || '自定义健康记录'}${valueText}${record.notes ? `：${record.notes}` : ''}` })
    }
    if (record.notes && !['MEDICATION', 'VACCINE', 'TOOTH_ERUPTION', 'CUSTOM'].includes(record.type)) {
      const label = ({ DIAPER: '尿布', TEMPERATURE: '体温', WEIGHT: '体重', HEIGHT: '身高', AD_VITAMIN: '维生素' } as Record<string, string>)[record.type] || record.type
      day.events.push({ at: time, text: `${label}备注：${record.notes}` })
    }
  }
  for (const [date, segments] of intervals) {
    const merged: [number, number][] = []
    for (const [start, end] of segments.sort((a, b) => a[0] - b[0])) {
      const last = merged[merged.length - 1]
      if (last && start <= last[1]) last[1] = Math.max(last[1], end)
      else merged.push([start, end])
    }
    const day = days.get(date)!
    day.sleepMinutes = merged.reduce((sum, [start, end]) => sum + Math.round((end - start) / 60_000), 0)
    day.sleepCount = merged.length
  }
  for (const day of days.values()) {
    day.temperatures.sort((a, b) => a.at.localeCompare(b.at))
    day.events.sort((a, b) => a.at.localeCompare(b.at))
  }
  return days
}

export function measurementAsOf(records: RssHealthRecord[], type: 'WEIGHT' | 'HEIGHT', date: string, now: Date) {
  const cutoff = Math.min(getBeijingDateStartMs(date) + DAY_MS, now.getTime())
  const field = type === 'WEIGHT' ? 'weight' : 'height'
  const record = records.filter(item => item.type === type && positive(item[field]) && timestamp(item.recordedAt) < cutoff)
    .sort((a, b) => timestamp(b.recordedAt) - timestamp(a.recordedAt))[0]
  return record ? { value: record[field]!, date: beijingDate(new Date(record.recordedAt)), time: beijingTime(record.recordedAt) } : null
}
