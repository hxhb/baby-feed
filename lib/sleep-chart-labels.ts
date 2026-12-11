/**
 * 每日睡眠趋势柱状图的柱上文字。
 *
 * 每根柱子要同时给出总睡眠、当晚夜睡、白天小睡三个数值，但柱距会随区间长度
 * 和视口宽度变化（7 天约 40–110px，14 天最窄约 20px）。文字宽度必须小于柱距，
 * 否则相邻柱子的数字会连成一片，因此按柱距分档：
 * 宽档写「夜9时25」，窄档写小数小时「9.4」，再窄就只留 tooltip。
 */

/** 「夜9时25」约 33px，留出柱子间隙后从这里起算。 */
const SLOT_LABEL_MIN_SHORT = 34
const SLOT_LABEL_MIN_DECIMAL = 17

/** 图表左侧 Y 轴与右侧留白合计，用于从容器宽度推算柱距。 */
const CHART_AXIS_AND_MARGIN_PX = 62

export type SleepLabelStyle = 'short' | 'decimal' | 'hidden'

/** 按容器宽度换算每根柱子分到的横向空间。 */
export function sleepBarSlotWidth(chartWidth: number, bars: number): number {
  if (!Number.isFinite(chartWidth) || !Number.isFinite(bars) || bars <= 0) return 0
  return Math.max(0, (chartWidth - CHART_AXIS_AND_MARGIN_PX) / bars)
}

export function pickSleepLabelStyle(slotWidth: number): SleepLabelStyle {
  if (!Number.isFinite(slotWidth)) return 'hidden'
  if (slotWidth >= SLOT_LABEL_MIN_SHORT) return 'short'
  if (slotWidth >= SLOT_LABEL_MIN_DECIMAL) return 'decimal'
  return 'hidden'
}

/**
 * 柱距越大字号越宽松。小数档没有「夜 / 昼」前缀，字号压到 8px 才不挤。
 */
export function sleepLabelFontSize(style: SleepLabelStyle, slotWidth: number): number {
  if (style === 'decimal') return slotWidth >= 22 ? 8 : 7.5
  if (style !== 'short') return 9
  if (slotWidth >= 70) return 10.5
  return slotWidth >= 44 ? 9 : 8.5
}

/**
 * 小数档输出一位小数小时数，窄档也能塞进柱距。
 */
export function formatSleepLabel(minutes: number, style: SleepLabelStyle): string {
  const total = Math.max(0, Math.round(minutes))
  if (total <= 0 || style === 'hidden') return ''

  const hours = Math.floor(total / 60)
  const mins = total % 60

  if (style === 'decimal') {
    return (total / 60).toFixed(1)
  }

  if (hours === 0) return mins + '分'
  return mins === 0 ? hours + '时' : hours + '时' + mins
}
