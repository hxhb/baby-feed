/**
 * 每日趋势图横轴刻度。
 *
 * recharts 的数字型 interval 是按序号抽稀（getEveryNth），既不参考可用宽度，
 * 也不保证最后一天入选：一周视图只显示 4 个日期，8/10/14 天时"今天"会缺标签。
 * 这里显式给出刻度，超过上限时均匀抽样并始终保留首尾，配合 interval={0}
 * 交给 recharts 原样渲染。
 */
export function pickAxisTicks(values: readonly string[], maxTicks = 7): string[] {
  if (values.length === 0) return []
  if (maxTicks <= 1) return [values[values.length - 1]]

  const ticks: string[] = []
  for (let i = 0; i < maxTicks; i += 1) {
    const value = values[Math.round(((values.length - 1) * i) / (maxTicks - 1))]
    if (!ticks.includes(value)) ticks.push(value)
  }
  return ticks
}
