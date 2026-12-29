export type MonthBounds = { month: number; top: number; bottom: number }

export function visibleGrowthMonth(bounds: MonthBounds[], top: number, bottom: number) {
  if (top >= bottom) return undefined
  return bounds.find(card => card.bottom > top && card.top < bottom)?.month
}

export function growthMonthInView(bounds: MonthBounds[], month: number, top: number, bottom: number) {
  return top < bottom && bounds.some(card => card.month === month && card.bottom > top && card.top < bottom)
}
