import { toBeijingISO } from './time.ts'
import { sleepDurationError } from './sleep-trend.ts'
import type { PrimaryToothCode } from './tooth-eruptions.ts'

export const HEALTH_TYPES = ['WEIGHT', 'HEIGHT', 'TEMPERATURE', 'MEDICATION', 'VACCINE', 'DIAPER', 'AD_VITAMIN', 'SLEEP', 'TOOTH_ERUPTION', 'CUSTOM'] as const
export type HealthType = typeof HEALTH_TYPES[number]
export type DiaperType = 'PEE' | 'POOP' | 'BOTH'

export interface HealthFieldValues {
  weight: string
  height: string
  temperature: string
  medicationName: string
  medicationDose: string
  vaccineName: string
  vaccineProduct?: string
  vaccineKind?: string
  vaccineManufacturer: string
  vaccineDoseNumber: string
  vaccineTotalDoses: string
  diaperType: DiaperType
  diaperStatus: string
  adGiven: boolean
  vitaminDGiven: boolean
  customName: string
  sleepStartTime: string
  sleepEndTime: string
  sleepQuality: string
  toothCodes: PrimaryToothCode[]
}

function normalizeOptionalText(value: string) {
  const trimmed = value.trim()
  return trimmed ? trimmed : null
}

export function getHealthFieldValidationMessage(type: HealthType, values: HealthFieldValues) {
  if (type === 'WEIGHT' && !(parseFloat(values.weight) > 0)) return '请填写有效的体重'
  if (type === 'HEIGHT' && !(parseFloat(values.height) > 0)) return '请填写有效的身高'
  if (type === 'TEMPERATURE') {
    const temperature = parseFloat(values.temperature)
    if (!(temperature >= 35 && temperature <= 42)) return '请填写 35°C 到 42°C 之间的体温'
  }
  if (type === 'MEDICATION' && !values.medicationName.trim()) return '请填写药物名称'
  if (type === 'VACCINE') {
    if (!values.vaccineName.trim()) return '请填写疫苗名称'
    const dose = Number.parseInt(values.vaccineDoseNumber, 10)
    const total = Number.parseInt(values.vaccineTotalDoses, 10)
    if (!(dose >= 1)) return '请填写有效的当前针次'
    if (!(total >= 1)) return '请填写有效的总针数'
    if (dose > total) return '当前针次不能大于总针数'
  }
  if (type === 'AD_VITAMIN' && !values.adGiven && !values.vitaminDGiven) return '请至少选择 AD 或维生素D'
  if (type === 'CUSTOM' && !values.customName.trim()) return '请输入记录名称'
  if (type === 'SLEEP') {
    if (!values.sleepStartTime) return '请填写入睡时间'
    if (values.sleepEndTime) {
      return sleepDurationError(Date.parse(toBeijingISO(values.sleepStartTime)), Date.parse(toBeijingISO(values.sleepEndTime)))
    }
  }
  if (type === 'TOOTH_ERUPTION' && values.toothCodes.length === 0) return '请至少选择一颗长出的牙齿'
  return ''
}

export function buildHealthRecordPayload(type: HealthType, values: HealthFieldValues): Record<string, unknown> {
  const basePayload = {
    weight: null,
    height: null,
    temperature: null,
    medicationName: null,
    medicationDose: null,
    vaccineName: null,
    vaccineManufacturer: null,
    vaccineDoseNumber: null,
    vaccineTotalDoses: null,
    diaperType: null,
    diaperStatus: null,
    adGiven: null,
    vitaminDGiven: null,
    customName: null,
    sleepStartTime: null,
    sleepEndTime: null,
    sleepQuality: null,
    toothCodes: null,
  }

  if (type === 'WEIGHT') {
    return {
      ...basePayload,
      weight: Number.parseFloat(values.weight) || null,
    }
  }

  if (type === 'HEIGHT') {
    return {
      ...basePayload,
      height: Number.parseFloat(values.height) || null,
    }
  }

  if (type === 'TEMPERATURE') {
    return {
      ...basePayload,
      temperature: Number.parseFloat(values.temperature) || null,
    }
  }

  if (type === 'MEDICATION') {
    return {
      ...basePayload,
      medicationName: normalizeOptionalText(values.medicationName),
      medicationDose: normalizeOptionalText(values.medicationDose),
    }
  }

  if (type === 'VACCINE') {
    return {
      ...basePayload,
      vaccineName: normalizeOptionalText(values.vaccineName),
      vaccineProduct: values.vaccineProduct || undefined,
      vaccineKind: values.vaccineKind || undefined,
      vaccineManufacturer: normalizeOptionalText(values.vaccineManufacturer),
      vaccineDoseNumber: Number.parseInt(values.vaccineDoseNumber, 10) || null,
      vaccineTotalDoses: Number.parseInt(values.vaccineTotalDoses, 10) || null,
    }
  }

  if (type === 'DIAPER') {
    return {
      ...basePayload,
      diaperType: values.diaperType,
      diaperStatus: normalizeOptionalText(values.diaperStatus),
    }
  }

  if (type === 'AD_VITAMIN') {
    return {
      ...basePayload,
      adGiven: values.adGiven,
      vitaminDGiven: values.vitaminDGiven,
    }
  }

  if (type === 'CUSTOM') {
    return {
      ...basePayload,
      customName: normalizeOptionalText(values.customName),
    }
  }

  if (type === 'TOOTH_ERUPTION') {
    return {
      ...basePayload,
      toothCodes: values.toothCodes,
    }
  }

  // SLEEP — convert datetime-local values to Beijing timezone ISO strings
  return {
    ...basePayload,
    sleepStartTime: values.sleepStartTime ? toBeijingISO(values.sleepStartTime) : null,
    sleepEndTime: values.sleepEndTime ? toBeijingISO(values.sleepEndTime) : null,
    sleepQuality: values.sleepQuality.trim() || null,
  }
}
