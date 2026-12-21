import type { ReactNode } from 'react'
import { Box, Label } from '@platform/ui'
import { breastMilkCount } from '../daily-metrics'
import type { Overview } from '../dashboard'
import { formatDurationChinese } from '../time'

function MetricCard({ tone, title, note, value, unit, children }: {
  tone: string; title: string; note: string; value: string | number; unit?: string; children: ReactNode
}) {
  return (
    <Box className={`bf-card bf-metric bf-${tone}`}>
      <Box className="bf-row">
        <Label className="bf-strong bf-grow">{title}</Label>
        <Label className="bf-muted">{note}</Label>
      </Box>
      <Label className="bf-value">{value}{unit && <Label className="bf-unit">{unit}</Label>}</Label>
      {children}
    </Box>
  )
}

export function DailyOverview({ summary }: { summary: Overview | null }) {
  if (!summary) return <Box className="bf-card bf-muted">暂无今日记录</Box>
  const sleep = summary.sleepCycle
  const ongoing = Boolean(summary.activeOngoingSleep)
  return (
    <Box className="bf-stack">
      <Box className="bf-grid">
        <MetricCard tone="breast" title="母乳" note="今日" value={breastMilkCount(summary)} unit="次">
          <Label className="bf-muted">亲喂 {summary.breastFeedingCount}次 · {summary.totalBreastDuration}分钟</Label>
          <Label className="bf-muted">瓶喂 {summary.breastBottleCount}次 · {summary.totalBreastMilkAmount}ml</Label>
        </MetricCard>
        <MetricCard tone="formula" title="配方奶" note="总量" value={summary.totalFormulaAmount} unit="ml">
          <Label className="bf-muted">共喂 {summary.formulaCount}次</Label>
        </MetricCard>
        <MetricCard tone="sleep" title="睡眠" note={ongoing ? '睡中' : '昨夜 + 今日'}
          value={sleep ? formatDurationChinese(sleep.totalMinutes, true) : '暂无记录'}>
          <Label className="bf-muted">共 {sleep?.sleepCount ?? 0}段{ongoing ? ' · 1次进行中' : ''}</Label>
          <Label className="bf-muted">昨夜 {sleep?.nightMinutes ? formatDurationChinese(sleep.nightMinutes, true) : '—'}
            {' · '}小睡 {sleep?.daytimeMinutes ? formatDurationChinese(sleep.daytimeMinutes, true) : '—'}</Label>
        </MetricCard>
        <MetricCard tone="diaper" title="尿布" note="今日" value={`${summary.peeCount} / ${summary.poopCount}`}>
          <Label className="bf-muted">小便 / 大便次数</Label>
        </MetricCard>
      </Box>
      <Box className="bf-card bf-row bf-wrap">
        <Label className="bf-strong">营养与体征</Label>
        <Label className={summary.adGiven ? 'bf-tag bf-done' : 'bf-tag'}>AD {summary.adGiven ? '已补' : '未补'}</Label>
        <Label className={summary.vitaminDGiven ? 'bf-tag bf-done' : 'bf-tag'}>维D {summary.vitaminDGiven ? '已补' : '未补'}</Label>
        {summary.solidFoodCount > 0 && <Label className="bf-tag">辅食 {summary.solidFoodCount}次</Label>}
        {!!summary.temperature && <Label className="bf-tag">体温 {summary.temperature}°C</Label>}
        {!!summary.weight && <Label className="bf-tag">体重 {summary.weight}kg</Label>}
        {!!summary.height && <Label className="bf-tag">身高 {summary.height}cm</Label>}
      </Box>
    </Box>
  )
}
