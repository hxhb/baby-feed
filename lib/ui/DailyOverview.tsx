import type { ReactNode } from 'react'
import { Box, Icon, Label } from '@platform/ui'
import type { IconName } from './controls'
import { breastMilkCount } from '../daily-metrics'
import { formatBottleAmount } from '../record-text'
import type { Overview } from '../dashboard'
import { formatDurationChinese } from '../time'

function MetricCard({ tone, icon, title, note, value, unit, children }: {
  tone: string; icon: IconName; title: string; note: string; value: ReactNode; unit?: string; children: ReactNode
}) {
  return (
    <Box className={`bf-card bf-metric bf-${tone}`}>
      <Box className="bf-row bf-metric-heading">
        <Icon name={icon} size={15} />
        <Label className="bf-strong bf-grow">{title}</Label>
        <Label className="bf-muted">{note}</Label>
      </Box>
      <Box className="bf-value">{value}{unit && <Label className="bf-unit">{unit}</Label>}</Box>
      {children}
    </Box>
  )
}

export function DailyOverview({ summary }: { summary: Overview | null }) {
  if (!summary) return <Box className="bf-card bf-muted">暂无今日记录</Box>
  const sleep = summary.sleepCycle
  const ongoing = Boolean(summary.activeOngoingSleep)
  return (
    <>
      <Box className="bf-grid">
        <MetricCard tone="breast" icon="Droplets" title="母乳" note="今日" value={breastMilkCount(summary)} unit="次">
          <Label className="bf-muted">{summary.breastFeedingCount ? `亲喂 ${summary.breastFeedingCount}次 · ${summary.totalBreastDuration ? `${summary.totalBreastDuration}分钟` : '未记录时长'}` : '暂无亲喂记录'}</Label>
          {summary.breastBottleCount > 0 && <Label className="bf-muted bf-bottle-detail">瓶喂 {summary.breastBottleCount}次 · {formatBottleAmount(summary.totalBreastMilkAmount)}</Label>}
        </MetricCard>
        <MetricCard tone="formula" icon="Milk" title="瓶喂" note={summary.measuredBottleCount < summary.bottleCount ? '有未记量' : '今日'}
          value={summary.milkMl ?? '—'} unit={summary.milkMl == null ? undefined : 'ml'}>
          <Label className="bf-muted">共 {summary.bottleCount}次 · 不含亲喂</Label>
          {summary.formulaCount > 0 && <Label className="bf-muted">奶粉 {summary.formulaCount}次 · {formatBottleAmount(summary.totalFormulaAmount)}</Label>}
        </MetricCard>
        <MetricCard tone="sleep" icon="Moon" title="睡眠" note={ongoing ? '睡中' : '昨夜+今日'}
          value={sleep?.totalMinutes ? formatDurationChinese(sleep.totalMinutes, true) : '—'}>
          <Label className="bf-muted">{ongoing ? '睡眠进行中' : !sleep?.sleepCount ? '暂无睡眠记录' : !sleep.nightMinutes ? '仅记录小睡' : !sleep.daytimeMinutes ? '仅记录夜间睡眠' : `共 ${sleep.sleepCount}段`}</Label>
          <Label className="bf-muted bf-split">昨夜 {sleep?.nightMinutes ? formatDurationChinese(sleep.nightMinutes, true) : '—'}
            <Label className="bf-separator"> · </Label>小睡 {sleep?.daytimeMinutes ? formatDurationChinese(sleep.daytimeMinutes, true) : '—'}</Label>
        </MetricCard>
        <MetricCard tone="diaper" icon="Diaper" title="尿布" note="今日" value={<>
          <Label>{summary.peeCount}<Label className="bf-unit">小便</Label></Label>
          <Label className="bf-divider">·</Label>
          <Label>{summary.poopCount}<Label className="bf-unit">大便</Label></Label>
        </>}>
          <Label className="bf-muted">{summary.peeCount || summary.poopCount ? '小便 / 大便次数' : '暂无尿布记录'}</Label>
        </MetricCard>
      </Box>
      <Box className="bf-card bf-row bf-wrap bf-nutrition">
        <Box className="bf-row bf-nutrition-title"><Icon name="Pill" size={14} />营养与体征</Box>
        <Label className={summary.adGiven ? 'bf-tag bf-done' : 'bf-tag'}>AD {summary.adGiven ? '已记录' : '未记录'}</Label>
        <Label className={summary.vitaminDGiven ? 'bf-tag bf-done' : 'bf-tag'}>维D {summary.vitaminDGiven ? '已记录' : '未记录'}</Label>
        {summary.solidFoodCount > 0 && <Box className="bf-tag bf-food"><Icon name="Utensils" size={12} />辅食 {summary.solidFoodCount}次</Box>}
        {!!summary.temperature && <Box className="bf-tag bf-temp"><Icon name="Thermometer" size={12} />体温 {summary.temperature}°C</Box>}
        {!!summary.weight && <Box className="bf-tag bf-done"><Icon name="Scale" size={12} />体重 {summary.weight}kg</Box>}
        {!!summary.height && <Box className="bf-tag bf-height"><Icon name="Ruler" size={12} />身高 {summary.height}cm</Box>}
      </Box>
    </>
  )
}
