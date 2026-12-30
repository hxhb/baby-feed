import { formatBeijingTime, formatDurationChinese } from './time.ts'

export interface FeedingRecordDisplay {
  id: string
  type: string
  startTime: string
  endTime?: string | null
  leftBreastDuration?: number | null
  rightBreastDuration?: number | null
  breastMilkAmount?: number | null
  formulaAmount?: number | null
  solidFoodName?: string | null
  solidFoodAmount?: string | null
  adGiven?: boolean | null
  notes?: string | null
  recordType: 'feeding'
}

export interface HealthRecordDisplay {
  headCircumference?: number | null
  id: string
  type: string
  recordedAt: string
  weight?: number | null
  height?: number | null
  temperature?: number | null
  medicationName?: string | null
  medicationDose?: string | null
  vaccineName?: string | null
  vaccineManufacturer?: string | null
  vaccineDoseNumber?: number | null
  vaccineTotalDoses?: number | null
  diaperType?: string | null
  diaperStatus?: string | null
  adGiven?: boolean | null
  vitaminDGiven?: boolean | null
  customName?: string | null
  sleepStartTime?: string | null
  sleepEndTime?: string | null
  sleepQuality?: string | null
  toothEruptions?: { toothCode: string }[]
  notes?: string | null
  recordType: 'health'
}

export type DisplayRecord = FeedingRecordDisplay | HealthRecordDisplay

/**
 * Format breast feeding duration details
 */
export function formatBreastFeedingDetails(record: FeedingRecordDisplay) {
  const parts = [
    record.leftBreastDuration ? `左${record.leftBreastDuration}` : null,
    record.rightBreastDuration ? `右${record.rightBreastDuration}` : null,
  ].filter((part): part is string => Boolean(part))

  if (parts.length === 0) {
    return '母乳亲喂'
  }

  return `母乳亲喂 (${parts.join(' ')}分钟)`
}

export function formatBottleAmount(amount?: number | null) {
  return amount && amount > 0 ? `${amount}ml` : '未记录奶量'
}

export function getRecordTitle(record: DisplayRecord): string {
  switch (record.type) {
    case 'BREAST_MILK': {
      return formatBreastFeedingDetails(record as FeedingRecordDisplay)
    }
    case 'BREAST_MILK_BOTTLE': {
      const feeding = record as FeedingRecordDisplay
      return `母乳瓶喂 ${formatBottleAmount(feeding.breastMilkAmount)}`
    }
    case 'FORMULA': {
      const feeding = record as FeedingRecordDisplay
      return `奶粉喂养 ${formatBottleAmount(feeding.formulaAmount)}`
    }
    case 'AD_VITAMIN': {
      const health = record as HealthRecordDisplay
      const supplements = [health.adGiven ? 'AD' : null, health.vitaminDGiven ? '维生素D' : null].filter(Boolean)
      if (supplements.length > 0) return `${supplements.join('、')}已补充`
      return health.adGiven === false ? 'AD滴剂未服用' : '营养补充记录'
    }
    case 'WEIGHT': {
      const health = record as HealthRecordDisplay
      return `体重 ${health.weight}kg`
    }
    case 'HEIGHT': {
      const health = record as HealthRecordDisplay
      return `身高 ${health.height}cm`
    }
    case 'TEMPERATURE': {
      const health = record as HealthRecordDisplay
      return `体温 ${health.temperature}°C`
    }
    case 'MEDICATION': {
      const health = record as HealthRecordDisplay
      return `服药 ${health.medicationName} ${health.medicationDose || ''}`
    }
    case 'VACCINE': {
      const health = record as HealthRecordDisplay
      return `疫苗 ${health.vaccineName}`
    }
    case 'TOOTH_ERUPTION': {
      const health = record as HealthRecordDisplay
      const count = health.toothEruptions?.length || 0
      return count > 0 ? `长牙 · ${count}颗` : '长牙记录'
    }
    case 'DIAPER': {
      const health = record as HealthRecordDisplay
      const typeText = health.diaperType === 'PEE' ? '小便' : health.diaperType === 'POOP' ? '大便' : '大小便'
      return `${typeText}${health.diaperStatus ? `(${health.diaperStatus})` : ''}`
    }
    case 'SLEEP': {
      const health = record as HealthRecordDisplay
      const sleepStart = health.sleepStartTime ? new Date(health.sleepStartTime) : null
      const sleepEnd = health.sleepEndTime ? new Date(health.sleepEndTime) : null
      if (sleepStart && sleepEnd) {
        const durationMin = Math.round((sleepEnd.getTime() - sleepStart.getTime()) / (60 * 1000))
        const startStr = formatBeijingTime(health.sleepStartTime!)
        const endStr = formatBeijingTime(health.sleepEndTime!)
        if (durationMin > 0) {
          const durationStr = formatDurationChinese(durationMin)
          return `睡眠 (${startStr}-${endStr} ${durationStr})`
        }
        return `睡眠 (${startStr}-${endStr})`
      }
      if (sleepStart) {
        const startStr = formatBeijingTime(health.sleepStartTime!)
        return `睡眠 (${startStr}入睡)`
      }
      return '睡眠记录'
    }
    case 'SOLID_FOOD': {
      const feeding = record as FeedingRecordDisplay
      const name = feeding.solidFoodName || '辅食'
      const amount = feeding.solidFoodAmount
      return `${name}${amount ? ` ${amount}` : ''}`
    }
    case 'CUSTOM': {
      const health = record as HealthRecordDisplay
      if (health.headCircumference != null) return `头围 ${health.headCircumference} cm`
      return health.customName?.trim() || '自定义健康记录'
    }
    default:
      return '未知记录'
  }
}
