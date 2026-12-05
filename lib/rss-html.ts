export function escapeXml(value: string): string {
  return value.replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\uFFFE\uFFFF]/g, '')
    .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;').replace(/'/g, '&apos;')
}

export const formatNumber = (value: number) => Number(value.toFixed(1)).toString()

export function describeChange(value: number, average: number): string {
  const difference = value - average
  if (Math.abs(difference) < 0.05) return '持平'
  const direction = difference > 0 ? '增加' : '减少'
  const percent = average > 0 ? `（${formatNumber(Math.abs(difference / average) * 100)}%）` : '（基线为 0，不计算百分比）'
  return `${direction} ${formatNumber(Math.abs(difference))}${percent}`
}

export function formatSleepMinutes(minutes: number): string {
  const rounded = Math.round(minutes)
  if (rounded < 60) return `${rounded} 分钟`
  return `${Math.floor(rounded / 60)} 小时${rounded % 60 ? ` ${rounded % 60} 分钟` : ''}`
}
