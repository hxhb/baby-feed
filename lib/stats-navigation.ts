export type StatsTab = 'dashboard' | 'growth' | 'insights' | 'memos'

export function babyNavigationHref(path: string, babyId?: string) {
  if (!babyId || !['/', '/stats', '/timeline'].includes(path)) return path
  return `${path}?${new URLSearchParams({ babyId })}`
}

export function selectStatsBaby(babies: { id: string }[], activeBabyId: string | null, requestedBabyId: unknown) {
  if (requestedBabyId !== undefined) {
    const selected = typeof requestedBabyId === 'string' && babies.find(baby => baby.id === requestedBabyId)
    return { selected: selected ? selected.id : null, invalid: !selected }
  }
  return { selected: babies.find(baby => baby.id === activeBabyId)?.id ?? babies[0]?.id ?? null, invalid: false }
}

export function normalizeStatsTab(value: unknown, growthEnabled: boolean): StatsTab {
  if (value === 'growth' && growthEnabled) return 'growth'
  return value === 'insights' || value === 'memos' ? value : 'dashboard'
}

export function statsHref(tab: StatsTab, babyId?: string | null, month?: number) {
  const query = new URLSearchParams()
  if (tab !== 'dashboard') query.set('tab', tab)
  if (babyId) query.set('babyId', babyId)
  if (tab === 'growth' && month !== undefined) query.set('month', String(month))
  return query.size ? `/stats?${query}` : '/stats'
}
