import {
  buildVaccineProgressGroups,
  buildVaccineProgressKey,
  type VaccineProgressRecordLike,
} from './vaccine-progress.ts'
import type { GrowthReport } from './growth-service'
import { componentsFor, programFamily } from './vaccine-rules.ts'

export function plannedSuggestions(plan: GrowthReport) {
  return buildVaccineSuggestions(plan.history).filter(suggestion => {
    const last = plan.history.findLast(row => row.vaccineName?.trim().toLowerCase() === suggestion.key)
    if (!last || !last.product || last.issue) return false
    const components = componentsFor(last.product).filter(component => component !== 'Hib')
    return components.length > 0 && components.every(component => {
      const family = programFamily(component)
      const exact = plan.items.find(entry => entry.itemKey === `${family}:${suggestion.nextDoseNumber}`)
      if (exact && ['check', 'upcoming'].includes(exact.status)) return true
      const nextUncovered = plan.items.find(entry => entry.itemKey.startsWith(`${family}:`) && !entry.fact)
      return !!nextUncovered && ['check', 'upcoming'].includes(nextUncovered.status)
    })
  })
}

export interface VaccineSuggestion {
  key: string
  vaccineName: string
  vaccineManufacturer: string
  currentDoseNumber: number
  nextDoseNumber: number
  totalDoses: number
  latestRecordedAt: string
}

interface VaccineFieldValues {
  vaccineName: string
  vaccineManufacturer: string
  vaccineDoseNumber: string
  vaccineTotalDoses: string
}

export function buildVaccineSuggestionKey(vaccineName: string) {
  return buildVaccineProgressKey(vaccineName)
}

export function buildVaccineSuggestions(
  records: VaccineProgressRecordLike[],
  options?: { excludeRecordId?: string }
): VaccineSuggestion[] {
  return buildVaccineProgressGroups(records, options).flatMap(group => {
    if (
      group.currentDoseNumber == null ||
      group.totalDoses == null ||
      group.totalDoses <= 1 ||
      group.currentDoseNumber !== group.filledDoseCount ||
      group.isCompleted
    ) {
      return []
    }

    return [{
      key: group.key,
      vaccineName: group.vaccineName,
      vaccineManufacturer: group.latestManufacturer,
      currentDoseNumber: group.currentDoseNumber,
      nextDoseNumber: group.currentDoseNumber + 1,
      totalDoses: group.totalDoses,
      latestRecordedAt: group.latestRecordedAt,
    }]
  })
}

export function findSelectedVaccineSuggestion(
  suggestions: VaccineSuggestion[],
  values: VaccineFieldValues
) {
  const normalizedName = values.vaccineName.trim().toLowerCase()
  const normalizedManufacturer = values.vaccineManufacturer.trim().toLowerCase()

  return suggestions.find((suggestion) => {
    return (
      suggestion.vaccineName.trim().toLowerCase() === normalizedName &&
      suggestion.vaccineManufacturer.trim().toLowerCase() === normalizedManufacturer &&
      String(suggestion.nextDoseNumber) === values.vaccineDoseNumber &&
      String(suggestion.totalDoses) === values.vaccineTotalDoses
    )
  })
}
