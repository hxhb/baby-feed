'use client'

import { cloneElement, isValidElement, useState, useEffect, useCallback, useRef, type ReactElement, type ReactNode } from 'react'
import {
  Bar,
  Cell,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  LineChart,
  Line,
  Area,
  ComposedChart,
  Legend,
  LabelList,
} from 'recharts'
import type { Props as LabelProps } from 'recharts/types/component/Label'
import { AlertTriangle, Baby as BabyIcon, ChartColumn, ChevronDown, ChevronUp, Clock, Droplets, Milk, Moon, Pill, Ruler, Scale, Syringe, Thermometer, TrendingUp } from 'lucide-react'
import { useRouter } from 'next/navigation'
import type { LucideIcon } from 'lucide-react'
import { dedupeRequest, invalidateRequestCache } from '@/lib/client-request-cache'
import type { PreloadedStatsData } from '@/lib/server-stats'
import { StatsEmptyState, StatsPanel, StatsRangePicker } from '@/components/StatsUi'
import MemoSection from '@/components/MemoSection'
import { StatsToolbar } from './StatsNavigation'
import { statsHref, type StatsTab } from '@/lib/stats-navigation'
import { calendarAge, DAY_MS, getBeijingDateStartMs, getBeijingDateStr, getBeijingTimeStr, shiftBeijingDate } from '@/lib/beijing-date'
import ToothGrowthStats from '@/components/ToothGrowthStats'
import NightSleepTrendCard from '@/components/NightSleepTrendCard'
import { formatNightDateLabel, formatSleepDuration, summarizeSleepCycleDays, type SleepCycleDay } from '@/lib/sleep-trend'
import { pickAxisTicks } from '@/lib/chart-axis'
import { formatSleepLabel, pickSleepLabelStyle, sleepBarSlotWidth, sleepLabelFontSize } from '@/lib/sleep-chart-labels'
import { generateWHOCurve } from '@/lib/who-growth-standards'
import { getBeijingToday, formatBeijingTime, formatDurationChinese } from '@/lib/time'
import { buildVaccineProgressGroups } from '@/lib/vaccine-progress'
import { notifyAccessFailure } from './record-composer/composer-context'
import { buildBmiTrend, summarizeVisitMetrics } from '@/lib/daily-metrics'
import { buildBreastDailyRows, formatBreastDuration } from '@/lib/breast-trend'

interface Baby {
  id: string
  name: string
  role?: 'OWNER' | 'EDITOR' | 'VIEWER'
}

type StatsData = PreloadedStatsData

function WeeklyComparison({ comparison }: { comparison: StatsData['comparison'] }) {
  const { recent, previous, feeding, bottle, night, sleep } = comparison
  const metrics = [
    { label: '喂养次数（含辅食）', unit: '次', ...feeding },
    { label: '瓶喂量（有量日）', unit: 'ml', ...bottle },
    { label: '夜奶次数（有奶记录日）', unit: '次', ...night },
    { label: '睡眠时长（夜睡和小睡均有记录）', unit: '分钟', ...sleep },
  ]
  return (
    <StatsPanel padding="compact">
      <h2 className="text-sm font-bold text-foreground">近 7 天与前 7 天的记录变化</h2>
      <p className="mt-1 text-xs text-foreground-muted">
        {recent.start} 至 {recent.end} 对比 {previous.start} 至 {previous.end}。以所选末日为准，不含今天，可能早于所选范围。
      </p>
      <div className="mt-2 grid gap-2 sm:grid-cols-2">
        {metrics.map(({ label, unit, recentDays, previousDays, change }) => (
          <div key={label} className="rounded-lg bg-surface-muted px-2.5 py-2 text-xs">
            <p className="font-semibold text-foreground">{label}</p>
            <p className="mt-1 text-foreground-soft">
              {change === null ? '记录不足，暂不比较' : change === 0 ? '平均记录相同' :
                `平均每天${change > 0 ? '多' : '少'}记录 ${Math.abs(change)} ${unit}`}
              <span className="ml-1 text-foreground-muted">（{recentDays} 天对 {previousDays} 天）</span>
            </p>
          </div>
        ))}
      </div>
      <p className="mt-2 text-xs text-foreground-muted">每段至少有 4 天对应记录才比较。漏记也会影响结果，不能据此判断实际摄入或睡眠质量。</p>
    </StatsPanel>
  )
}

interface Props {
  selectedBabyId: string | null
  onSelectBaby: (id: string | null) => void
  initialBabies?: Baby[]
  initialStats?: PreloadedStatsData | null
  defaultTab?: StatsSubpage
}

type StatsSubpage = 'dashboard' | 'insights' | 'memos'

type StatsRangeSelection =
  | { kind: 'preset'; days: number }
  | { kind: 'custom'; startDate: string; endDate: string }

const HEATMAP_VISIBLE_ROWS = 10
const HEATMAP_ROW_HEIGHT_PX = 24
const HEATMAP_ROW_GAP_PX = 3
const HEATMAP_MAX_HEIGHT_PX = HEATMAP_VISIBLE_ROWS * HEATMAP_ROW_HEIGHT_PX + (HEATMAP_VISIBLE_ROWS - 1) * HEATMAP_ROW_GAP_PX

type MeasuredChartElement = ReactElement<{
  width?: number
  height?: number
}>

function StableResponsiveChart({
  className,
  children,
  onWidthChange,
}: {
  className: string
  children: MeasuredChartElement
  onWidthChange?: (width: number) => void
}) {
  const containerRef = useRef<HTMLDivElement | null>(null)
  const [size, setSize] = useState({ width: 0, height: 0 })

  useEffect(() => {
    const node = containerRef.current
    if (!node) {
      return
    }

    const updateSize = () => {
      const { width, height } = node.getBoundingClientRect()
      const nextWidth = Math.floor(width)
      const nextHeight = Math.floor(height)

      onWidthChange?.(nextWidth)

      setSize(prev => {
        if (prev.width === nextWidth && prev.height === nextHeight) {
          return prev
        }

        return {
          width: nextWidth,
          height: nextHeight,
        }
      })
    }

    updateSize()

    if (typeof ResizeObserver === 'undefined') {
      window.addEventListener('resize', updateSize)
      return () => window.removeEventListener('resize', updateSize)
    }

    const observer = new ResizeObserver(() => updateSize())
    observer.observe(node)

    return () => observer.disconnect()
  }, [onWidthChange])

  const isReady = size.width > 0 && size.height > 0

  return (
    <div ref={containerRef} className={className} style={{ outline: 'none' }}>
      {isReady && isValidElement(children)
        ? cloneElement(children, {
            width: size.width,
            height: size.height,
          })
        : <div className="h-full w-full rounded-xl bg-white/40" />}
    </div>
  )
}

/**
 * 柱顶总睡眠时长。夜睡与白天小睡的明细放在 tooltip 与下方夜睡卡片里，
 * 柱顶只留一个数字，窄屏上才不会互相压住。
 */
function renderSleepValueLabel(fontSize: number) {
  return function SleepValueLabel(props: LabelProps) {
    const text = typeof props.value === 'string' ? props.value : ''
    if (!text) return null

    return (
      <text
        x={Number(props.x) + Number(props.width) / 2}
        y={Number(props.y) - 5}
        textAnchor="middle"
        fontSize={fontSize}
        fontWeight={700}
        fill="#5e4a6b"
        stroke="var(--chart-mask)"
        strokeWidth={2.5}
        paintOrder="stroke"
      >
        {text}
      </text>
    )
  }
}

/**
 * 智能稀疏标签渲染器：数据点多时只显示首末点 + 均匀间隔点的标签，
 * 并上下交替偏移防止相邻标签重叠。
 */
function getTimeDistributedIndices(timestamps: number[], targetCount = 4) {
  const totalPoints = timestamps.length
  if (totalPoints <= targetCount) {
    return new Set(timestamps.map((_, index) => index))
  }

  const selectedIndices = [0]
  const firstTimestamp = timestamps[0]
  const lastTimestamp = timestamps[totalPoints - 1]
  let previousIndex = 0

  for (let slot = 1; slot < targetCount - 1; slot += 1) {
    const targetTimestamp = firstTimestamp + ((lastTimestamp - firstTimestamp) * slot) / (targetCount - 1)
    const minIndex = previousIndex + 1
    const maxIndex = totalPoints - (targetCount - slot)
    let nearestIndex = minIndex

    for (let index = minIndex + 1; index <= maxIndex; index += 1) {
      if (Math.abs(timestamps[index] - targetTimestamp) < Math.abs(timestamps[nearestIndex] - targetTimestamp)) {
        nearestIndex = index
      }
    }

    selectedIndices.push(nearestIndex)
    previousIndex = nearestIndex
  }

  selectedIndices.push(totalPoints - 1)
  return new Set(selectedIndices)
}

function makeSparseLabel(
  color: string,
  unit: string,
  timestamps: number[],
) {
  const labelIndices = getTimeDistributedIndices(timestamps)
  const labelOrder = new Map([...labelIndices].map((index, order) => [index, order]))

  return function SparseLabel(props: LabelProps) {
    const { x, y, width, index, value } = props as LabelProps & {
      x: number; y: number; width?: number; index: number
    }
    if (value == null || value === '') return null

    if (!labelIndices.has(index)) return null

    // 交替偏移：偶数索引向上 14px，奇数向上 26px
    const offsetY = ((labelOrder.get(index) || 0) % 2 === 0) ? -14 : -26
    const cx = (width != null) ? x + width / 2 : x

    return (
      <text
        x={cx}
        y={Math.max(10, y + offsetY)}
        textAnchor="middle"
        fontSize={10}
        fontWeight={600}
        fill={color}
      >
        {String(value)}{unit}
      </text>
    )
  }
}

function makeKeyPointDot(timestamps: number[], color: string) {
  const keyPointIndices = getTimeDistributedIndices(timestamps)

  return function KeyPointDot({ cx, cy, index }: { cx?: number; cy?: number; index?: number }) {
    if (cx == null || cy == null || index == null || !keyPointIndices.has(index)) {
      return null
    }

    return <circle cx={cx} cy={cy} r={3.5} fill="white" stroke={color} strokeWidth={2.25} />
  }
}

interface GrowthTrendCardProps<T extends { timestamp: number }> {
  title: string
  description: string
  descriptionClassName: string
  data: T[]
  dataKey: string
  unit: string
  color: string
  axisColor: string
  yPadding: number
  emptyIcon: LucideIcon
  emptyTitle: string
  emptyDescription: string
  formatAxisDate: (timestamp: number) => string
  formatTooltipDate: (timestamp: number) => string
  formatAge: (timestamp: number) => string | null
  renderTooltipDetails?: (datum: T) => ReactNode
}

function GrowthTrendCard<T extends { timestamp: number }>({
  title,
  description,
  descriptionClassName,
  data,
  dataKey,
  unit,
  color,
  axisColor,
  yPadding,
  emptyIcon,
  emptyTitle,
  emptyDescription,
  formatAxisDate,
  formatTooltipDate,
  formatAge,
  renderTooltipDetails,
}: GrowthTrendCardProps<T>) {
  const timestamps = data.map(item => item.timestamp)

  return (
    <div className="min-w-0 rounded-card border border-border-strong bg-surface p-3 shadow-card">
      <div className="mb-3">
        <p className="text-sm font-semibold text-foreground">{title}</p>
        <p className={`mt-1 text-xs ${descriptionClassName}`}>{description}</p>
      </div>
      {data.length > 0 ? (
        <StableResponsiveChart className="-ml-2 h-56 min-w-0 sm:h-64">
          <LineChart data={data} margin={{ top: 34, right: 28, left: -10, bottom: 0 }} style={{ outline: 'none' }}>
            <CartesianGrid strokeDasharray="3 3" stroke="var(--chart-grid)" />
            <XAxis
              dataKey="timestamp"
              type="number"
              domain={['dataMin', 'dataMax']}
              scale="time"
              tick={{ fontSize: 11, fill: 'var(--chart-tick)' }}
              tickFormatter={formatAxisDate}
              tickCount={Math.min(data.length, 6)}
              axisLine={{ stroke: axisColor }}
              tickLine={{ stroke: axisColor }}
            />
            <YAxis
              domain={[`dataMin - ${yPadding}`, `dataMax + ${yPadding}`]}
              tick={{ fontSize: 11, fill: 'var(--chart-tick)' }}
              tickFormatter={unit ? value => `${value}${unit}` : undefined}
              axisLine={{ stroke: axisColor }}
              tickLine={{ stroke: axisColor }}
            />
            <Tooltip content={({ active, payload }) => {
              if (!active || !payload?.length) return null
              const datum = payload[0].payload as T
              const age = formatAge(datum.timestamp)

              return (
                <div className="rounded-lg border border-[color:var(--chart-tooltip-border)] bg-[color:var(--chart-tooltip-bg)] px-3 py-2 text-xs shadow-md">
                  <p className="font-semibold text-foreground">
                    {formatTooltipDate(datum.timestamp)}
                    {age ? <span className="ml-1.5 font-normal text-foreground-subtle">({age})</span> : null}
                  </p>
                  <p className="mt-0.5" style={{ color }}>
                    {title.replace('趋势', '').trim()}：{String(payload[0].value)}{unit ? ` ${unit}` : ''}
                  </p>
                  {renderTooltipDetails?.(datum)}
                </div>
              )
            }} />
            <Line
              type="monotone"
              dataKey={dataKey}
              stroke={color}
              strokeWidth={2.5}
              dot={makeKeyPointDot(timestamps, color)}
              activeDot={{ r: 6 }}
              isAnimationActive={false}
            >
              <LabelList dataKey={dataKey} content={makeSparseLabel(color, unit, timestamps)} />
            </Line>
          </LineChart>
        </StableResponsiveChart>
      ) : (
        <StatsEmptyState icon={emptyIcon} title={emptyTitle} description={emptyDescription} />
      )}
    </div>
  )
}

/**
 * WHO 图表专用稀疏标签渲染器：
 * 合并数据中大部分行的宝宝值是 null，只有实际记录点有值。
 * 传入 babyIndices（有值点在 mergedData 中的下标列表）做稀疏 + 交替偏移。
 */
function makeWHOSparseLabel(
  _dataKey: string,
  color: string,
  unit: string,
  babyIndices: number[],
) {
  const count = babyIndices.length
  const THRESHOLD = 5
  const step = count > THRESHOLD ? Math.max(2, Math.floor(count / 4)) : 1
  const indexSet = new Set(babyIndices)

  return function WHOSparseLabel(props: LabelProps) {
    const { x, y, value, index } = props as LabelProps & { x: number; y: number; index: number }
    if (value == null || value === '') return null
    if (!indexSet.has(index)) return null

    const localIdx = babyIndices.indexOf(index)
    if (localIdx === -1) return null

    const isFirst = localIdx === 0
    const isLast = localIdx === count - 1
    const isStepHit = localIdx % step === 0
    if (!isFirst && !isLast && !isStepHit) return null

    const offsetY = (localIdx % 2 === 0) ? -14 : -26

    return (
      <text
        x={x}
        y={Math.max(10, y + offsetY)}
        textAnchor="middle"
        fontSize={10}
        fontWeight={700}
        fill={color}
      >
        {String(value)}{unit}
      </text>
    )
  }
}

export default function StatsComponent({
  selectedBabyId,
  onSelectBaby,
  initialBabies = [],
  initialStats = null,
  defaultTab = 'dashboard',
}: Props) {
  const formatTrendAxisDate = (value: number) => {
    const [, month, day] = getBeijingDateStr(value).split('-')
    return `${Number(month)}/${Number(day)}`
  }

  const formatTrendTooltipLabel = (value: number) => {
    return `${getBeijingDateStr(value)} ${getBeijingTimeStr(value)}`
  }

  /**
   * 根据日期字符串或时间戳，计算宝宝在该日的月龄和天数。
   * 返回如 "3月12天" 或 "25天"，无出生日期时返回 null。
   */
  const formatBabyAge = (dateInput: string | number): string | null => {
    if (!stats?.babyBirthDate) return null
    const age = calendarAge(getBeijingDateStr(stats.babyBirthDate), getBeijingDateStr(dateInput))
    if (!age) return null
    const { months, days, totalDays } = age
    if (months <= 0) return `${totalDays}天`
    return `${months}月${days}天`
  }

  /** 通用 tooltip 渲染：自动从 payload[0].payload.rawDate 或 timestamp 计算月龄 */
  const renderTooltipWithAge = (
    { active, payload, label }: { active?: boolean; payload?: Array<{ name: string; value: number; payload?: Record<string, unknown> }>; label?: string | number },
    formatItems: (items: Array<{ name: string; value: number }>) => React.ReactNode,
  ) => {
    if (!active || !payload?.length) return null
    const raw = payload[0].payload as Record<string, unknown> | undefined
    const rawDate = raw?.rawDate as string | undefined
    const timestamp = raw?.timestamp as number | undefined
    const ageStr = rawDate ? formatBabyAge(rawDate) : timestamp ? formatBabyAge(timestamp) : null
    return (
      <div className="rounded-lg border border-[color:var(--chart-tooltip-border)] bg-[color:var(--chart-tooltip-bg)] px-3 py-2 text-xs shadow-md">
        <p className="font-semibold text-foreground">{label}{ageStr ? <span className="ml-1.5 font-normal text-foreground-subtle">({ageStr})</span> : null}</p>
        {formatItems(payload.map(p => ({ name: p.name, value: p.value })))}
      </div>
    )
  }

  const formatMinutes = (minutes: number) => {
    if (minutes < 60) {
      return `${minutes}分钟`
    }

    const hours = Math.floor(minutes / 60)
    const remainingMinutes = minutes % 60
    if (remainingMinutes === 0) {
      return `${hours}小时`
    }

    return `${hours}小时${remainingMinutes}分钟`
  }

  const formatRecordedSummaryTime = (value: string) => {
    const [, month, day] = getBeijingDateStr(value).split('-')
    return `${Number(month)}月${Number(day)}日 ${getBeijingTimeStr(value)}`
  }

  const formatVaccineProgress = (doseNumber?: number | null, totalDoses?: number | null) => {
    if (!doseNumber || !totalDoses) {
      return null
    }

    return `第${doseNumber}/${totalDoses}针`
  }

  const palette = {
    sage: '#6b9a7c',
    clay: '#c08552',
    brand: '#f27457',
    coral: '#e0705f',
    emerald: '#059669',
    amber: '#d97706',
  }

  const [babies, setBabies] = useState<Baby[]>(initialBabies)
  const [loading, setLoading] = useState(initialBabies.length === 0)
  const [statsRefreshing, setStatsRefreshing] = useState(false)
  const [statsError, setStatsError] = useState('')
  const [rangeSelection, setRangeSelection] = useState<StatsRangeSelection>({ kind: 'preset', days: 7 })
  const rangeQuery = rangeSelection.kind === 'preset'
    ? `days=${rangeSelection.days}`
    : `startDate=${rangeSelection.startDate}&endDate=${rangeSelection.endDate}`
  const [result, setResult] = useState({ rangeQuery, data: initialStats })
  const stats = result.rangeQuery === rangeQuery && result.data?.baby.id === selectedBabyId ? result.data : null
  const [customRange, setCustomRange] = useState(() => {
    const endDate = getBeijingToday()
    return { startDate: shiftBeijingDate(endDate, -6), endDate }
  })
  const [activeSubpage, setActiveSubpage] = useState<StatsSubpage>(defaultTab)
  const [highlightedSleepDate, setHighlightedSleepDate] = useState<string | null>(null)
  const [sleepChartWidth, setSleepChartWidth] = useState(0)
  const heatmapScrollRef = useRef<HTMLDivElement | null>(null)
  const statsRequestIdRef = useRef(0)
  const initialStatsUsedRef = useRef(false)

  const handleSleepBarClick = (entry: unknown) => {
    const date = (entry as { rawDate?: string } | null)?.rawDate ?? null
    setHighlightedSleepDate(previous => (previous === date ? null : date))
  }
  const [freshFetch] = useState(() => {
    if (typeof window !== 'undefined') {
      const savedTs = window.sessionStorage.getItem('record_saved_ts')
      if (savedTs && Date.now() - Number(savedTs) < 10000) {
        return true
      }
    }
    return false
  })
  const [showCompletedVaccines, setShowCompletedVaccines] = useState(false)
  const [showAllMedications, setShowAllMedications] = useState(false)
  const router = useRouter()
  const today = getBeijingToday()
  const rangeDayCount = stats?.lastDays.length ?? 0
  const summary = stats ? stats.summary ?? summarizeVisitMetrics(stats) : undefined
  const rangeLabel = rangeSelection.kind === 'preset'
    ? `近 ${rangeSelection.days} 天`
    : `${rangeSelection.startDate.slice(5).replace('-', '/')} - ${rangeSelection.endDate.slice(5).replace('-', '/')}`
  const hasInitialStats = !freshFetch && !!initialStats && selectedBabyId === initialStats.baby.id && rangeSelection.kind === 'preset' && rangeSelection.days === 7

  // Sync activeSubpage when URL param (defaultTab) changes (e.g. browser back/forward)
  useEffect(() => {
    setActiveSubpage(defaultTab)
  }, [defaultTab])

  // If a record was just saved, invalidate cache to ensure fresh API responses
  useEffect(() => {
    if (typeof window !== 'undefined') {
      const savedTs = window.sessionStorage.getItem('record_saved_ts')
      if (savedTs && Date.now() - Number(savedTs) < 10000) {
        invalidateRequestCache()
      }
    }
  }, [])

  const fetchBabies = useCallback(async (signal: AbortSignal) => {
    try {
      const response = await fetch('/api/babies', { signal })
      if (signal.aborted) return
      if (!response.ok) {
        console.error('获取婴儿列表失败')
        setBabies([])
        return
      }
      const data = await response.json()
      if (signal.aborted) return
      if (Array.isArray(data)) {
        setBabies(data)
        if (data.length > 0 && !selectedBabyId) {
          onSelectBaby(data[0].id)
        }
      } else {
        setBabies([])
      }
    } catch (error) {
      if (signal.aborted) return
      console.error('获取婴儿列表失败:', error)
      setBabies([])
    } finally {
      if (!signal.aborted) setLoading(false)
    }
  }, [selectedBabyId, onSelectBaby])

  const fetchStats = useCallback(async () => {
    const requestId = ++statsRequestIdRef.current
    if (!selectedBabyId) {
      setResult({ rangeQuery, data: null })
      setStatsError('')
      setStatsRefreshing(false)
      return
    }

    if (hasInitialStats && !initialStatsUsedRef.current) {
      initialStatsUsedRef.current = true
      setResult({ rangeQuery, data: initialStats })
      setStatsError('')
      setStatsRefreshing(false)
      return
    }

    setStatsRefreshing(true)
    setStatsError('')
    try {
      const cacheKey = `stats:${selectedBabyId}:${rangeQuery}`
      const data = await dedupeRequest<StatsData>(cacheKey, async () => {
        const response = await fetch(`/api/stats?babyId=${encodeURIComponent(selectedBabyId)}&${rangeQuery}`)
        notifyAccessFailure(response, selectedBabyId)
        if (!response.ok) {
          const payload = await response.json().catch(() => null) as { error?: unknown } | null
          throw new Error(typeof payload?.error === 'string' ? payload.error : '获取统计数据失败')
        }
        const report: StatsData = await response.json()
        if (report?.baby?.id !== selectedBabyId) throw new Error('统计数据与当前宝宝不匹配')
        return report
      })
      if (statsRequestIdRef.current === requestId) {
        setResult({ rangeQuery, data })
      }
    } catch (error) {
      console.error('获取统计数据失败:', error)
      if (statsRequestIdRef.current === requestId) {
        const message = error instanceof Error ? error.message : '获取统计数据失败'
        setStatsError(/重试|稍后再试/.test(message) ? message : `${message}，请重试`)
      }
    } finally {
      if (statsRequestIdRef.current === requestId) {
        setStatsRefreshing(false)
      }
    }
  }, [selectedBabyId, rangeQuery, hasInitialStats, initialStats])

  useEffect(() => {
    if (initialBabies.length > 0) {
      setBabies(initialBabies)
      setLoading(false)
      if (!selectedBabyId) {
        onSelectBaby(initialBabies[0].id)
      }
      return
    }

    const controller = new AbortController()
    void fetchBabies(controller.signal)
    return () => controller.abort()
  }, [fetchBabies, initialBabies, onSelectBaby, selectedBabyId])

  useEffect(() => {
    fetchStats()
    const refresh = () => {
      if (selectedBabyId) invalidateRequestCache(`stats:${selectedBabyId}:`)
      void fetchStats()
    }
    window.addEventListener('baby-feed:records-updated', refresh)
    return () => {
      statsRequestIdRef.current += 1
      window.removeEventListener('baby-feed:records-updated', refresh)
    }
  }, [fetchStats, selectedBabyId])

  useEffect(() => {
    const node = heatmapScrollRef.current
    if (!node) return

    const frame = window.requestAnimationFrame(() => {
      node.scrollTop = node.scrollHeight
    })
    return () => window.cancelAnimationFrame(frame)
  }, [activeSubpage, stats?.lastDays.length])

  if (loading) {
    return (
      <div className="flex items-center justify-center min-h-[60vh]">
        <div className="animate-spin rounded-full h-12 w-12 border-4 border-brand-100 border-t-brand-500"></div>
      </div>
    )
  }

  if (babies.length === 0) {
    return (
      <div className="max-w-4xl mx-auto px-4 py-8">
        <StatsPanel padding="none" className="px-4 py-16 text-center">
          <h2 className="mb-2 text-2xl font-bold text-foreground">还没有添加宝宝</h2>
          <p className="text-foreground-soft">请先添加宝宝信息查看统计数据</p>
        </StatsPanel>
      </div>
    )
  }

  const breastDailyRows = buildBreastDailyRows(stats?.lastDays)
  const breastTooltipByDate = new Map(breastDailyRows.map(row => [row.date, row.tooltipText]))

  const chartData = stats?.lastDays.map(day => {
    const parts = day.date.split('-')
    return {
      date: `${parseInt(parts[1])}/${parseInt(parts[2])}`,
      rawDate: day.date,
      母乳时长: day.totalBreastDuration || null,
      母乳瓶喂量: day.totalBreastMilkAmount || null,
      奶粉量: day.totalFormulaAmount || null,
      亲喂次数: day.breastFeedingCount,
      瓶喂次数: day.breastBottleCount,
      奶粉次数: day.formulaCount,
      breastTooltipText: breastTooltipByDate.get(day.date) ?? '无亲喂',
    }
  }) || []
  const isDenseRange = chartData.length > 14
  const showFeedingBarLabels = chartData.length <= 10

  const renderFeedingBarLabel = (fill: string, suffix = '', narrowDx = 0) => {
    return function FeedingBarLabel(props: LabelProps) {
      const numericValue = Number(props.value)
      if (!Number.isFinite(numericValue) || numericValue <= 0) return null
      const barX = Number(props.x)
      const barY = Number(props.y)
      const barWidth = Number(props.width)
      if (!Number.isFinite(barX) || !Number.isFinite(barY) || !Number.isFinite(barWidth)) return null
      if (!showFeedingBarLabels && barWidth < 10) return null
      const offsetX = barWidth < 12 ? narrowDx : 0
      return (
        <text
          x={barX + barWidth / 2 + offsetX}
          y={barY - 4}
          textAnchor="middle"
          fill={fill}
          fontSize={barWidth < 12 ? 8.5 : 10}
          fontWeight={600}
          stroke="var(--chart-mask)"
          strokeWidth={2.5}
          paintOrder="stroke"
        >
          {`${numericValue}${suffix}`}
        </text>
      )
    }
  }

  const weightRecords = stats?.weightTrend || []
  const heightRecords = stats?.heightTrend || []

  const weightData = weightRecords.map(p => {
    return {
      timestamp: new Date(p.recordedAt).getTime(),
      label: formatTrendAxisDate(new Date(p.recordedAt).getTime()),
      体重: p.weight
    }
  })

  const heightData = heightRecords.map(p => {
    return {
      timestamp: new Date(p.recordedAt).getTime(),
      label: formatTrendAxisDate(new Date(p.recordedAt).getTime()),
      身高: p.height
    }
  })

  // --- New trend chart data ---

  // Diaper trend data
  const diaperChartData = stats?.lastDays.map(day => {
    const parts = day.date.split('-')
    return {
      date: `${parseInt(parts[1])}/${parseInt(parts[2])}`,
      rawDate: day.date,
      小便: day.peeCount || null,
      大便: day.poopCount || null,
    }
  }) || []
  const hasDiaperData = !!summary?.diaperDays

  // Feeding structure trend data
  const feedingStructureData = stats?.lastDays.map(day => {
    const parts = day.date.split('-')
    return {
      date: `${parseInt(parts[1])}/${parseInt(parts[2])}`,
      rawDate: day.date,
      亲喂: day.breastFeedingCount,
      瓶喂: day.breastBottleCount,
      奶粉: day.formulaCount,
    }
  }) || []
  const hasFeedingStructureData = !!summary?.milkDays

  // BMI trend data (shared ±3-day pairing engine in lib/daily-metrics.ts)
  const bmiData = buildBmiTrend(weightRecords, heightRecords).map(point => ({
    timestamp: point.timestamp,
    label: formatTrendAxisDate(point.timestamp),
    BMI: point.bmi,
    weight: point.weight,
    height: point.height,
  }))

  // Left/right breast trend data
  const breastSideData = stats?.lastDays.map(day => {
    const parts = day.date.split('-')
    return {
      date: `${parseInt(parts[1])}/${parseInt(parts[2])}`,
      rawDate: day.date,
      左乳: day.leftBreastDuration,
      右乳: day.rightBreastDuration,
    }
  }) || []
  const hasBreastSideData = breastSideData.some(day => day.左乳 > 0 || day.右乳 > 0)

  // Sleep trend data（按醒来日：昨夜整段夜睡 + 当日白天小睡，不再按 00:00 拆分）
  const sleepCycleDays: SleepCycleDay[] = stats?.sleepCycleTrend ?? (stats?.lastDays.map(day => ({
    date: day.date,
    nightDate: null,
    daytimeMinutes: Math.max(0, day.daytimeSleepMinutes ?? 0),
    daytimeCount: 0,
    nightMinutes: Math.max(0, day.nightSleepMinutes ?? 0),
    nightSegmentCount: 0,
    totalMinutes: day.sleepDurationMinutes,
    sleepCount: day.sleepCount,
    nightBedtime: null,
    nightWakeTime: null,
    nightCrossesMidnight: false,
    isNightOngoing: false,
    isIncomplete: false,
  })) || [])
  const sleepBarSlot = sleepBarSlotWidth(sleepChartWidth, sleepCycleDays.length)
  const sleepLabelStyle = pickSleepLabelStyle(sleepBarSlot)
  const sleepLabelFontSizeValue = sleepLabelFontSize(sleepLabelStyle, sleepBarSlot)
  const sleepChartData = sleepCycleDays.map(day => {
    const parts = day.date.split('-')
    const totalMinutes = day.totalMinutes
    const nightMinutes = Math.max(0, day.nightMinutes)
    const daytimeMinutes = Math.max(0, day.daytimeMinutes)
    const totalHours = Math.round(totalMinutes / 60 * 10) / 10
    const nightHours = Math.round(nightMinutes / 60 * 10) / 10
    const daytimeHours = Math.round(daytimeMinutes / 60 * 10) / 10
    const totalLabel = formatSleepLabel(totalMinutes, sleepLabelStyle)
    return {
      date: `${parseInt(parts[1])}/${parseInt(parts[2])}`,
      rawDate: day.date,
      nightDate: day.nightDate,
      睡眠时长: totalHours,
      趋势总时长: day.isIncomplete || totalMinutes === 0 ? null : totalHours,
      夜间睡眠: nightHours,
      趋势夜睡: day.isNightOngoing || nightMinutes === 0 ? null : nightHours,
      白天小睡: daytimeHours,
      睡眠次数: day.sleepCount,
      daytimeCount: day.daytimeCount,
      nightSegmentCount: day.nightSegmentCount,
      labelFlat: daytimeMinutes > 0 ? '' : totalLabel,
      labelTop: daytimeMinutes > 0 ? totalLabel : '',
      totalMinutes,
      nightMinutes,
      daytimeMinutes,
      nightBedtime: day.nightBedtime,
      nightWakeTime: day.nightWakeTime,
      nightCrossesMidnight: day.nightCrossesMidnight,
      isNightOngoing: day.isNightOngoing,
      hasBoth: nightMinutes > 0 && daytimeMinutes > 0,
      isIncomplete: day.isIncomplete,
    }
  })
  const hasSleepData = !!summary?.recordedSleepDays
  const nightSleepTrend = stats?.nightSleepTrend ?? []
  const hasDaytimeSleep = sleepChartData.some(day => day.daytimeMinutes > 0)

  // 柱子按「醒来日」聚合，夜睡卡片仍按入睡那晚展示：点击柱体时换算成对应的夜晚。
  const highlightedNightDate = highlightedSleepDate
    ? sleepCycleDays.find(day => day.date === highlightedSleepDate)?.nightDate ?? null
    : null
  const handleNightSelect = (nightDate: string | null) => {
    if (!nightDate) {
      setHighlightedSleepDate(null)
      return
    }
    const match = sleepCycleDays.find(day => day.nightDate === nightDate)
    setHighlightedSleepDate(match ? match.date : null)
  }

  // 横轴日期刻度：超过 7 天只抽稀中间日期，首尾（含今天）始终保留
  const feedingAxisTicks = pickAxisTicks(chartData.map(day => day.date))
  const sleepAxisTicks = pickAxisTicks(sleepChartData.map(day => day.date))
  const diaperAxisTicks = pickAxisTicks(diaperChartData.map(day => day.date))
  const feedingStructureAxisTicks = pickAxisTicks(feedingStructureData.map(day => day.date))
  const breastSideAxisTicks = pickAxisTicks(breastSideData.map(day => day.date))

  const sleepCycleSummary = summarizeSleepCycleDays(sleepCycleDays)
  const sleepActiveDays = sleepCycleSummary.activeDays
  const hasIncompleteSleepDay = sleepCycleSummary.hasIncomplete
  const hasOngoingNightSleep = sleepCycleSummary.hasOngoingNight

  const latestWeightRecord = weightRecords[weightRecords.length - 1] || null
  const previousWeightRecord = weightRecords.length > 1 ? weightRecords[weightRecords.length - 2] : null
  const latestHeightRecord = heightRecords[heightRecords.length - 1] || null
  const previousHeightRecord = heightRecords.length > 1 ? heightRecords[heightRecords.length - 2] : null
  const latestVaccineRecord = stats?.vaccineRecords[0] || null
  const latestTemperatureDay = summary?.latestTemperature
  const overallWeightChange = latestWeightRecord && weightRecords.length > 1
    ? Number((latestWeightRecord.weight - weightRecords[0].weight).toFixed(2))
    : null
  const latestWeightChange = latestWeightRecord && previousWeightRecord
    ? Number((latestWeightRecord.weight - previousWeightRecord.weight).toFixed(2))
    : null
  const overallHeightChange = latestHeightRecord && heightRecords.length > 1
    ? Number((latestHeightRecord.height - heightRecords[0].height).toFixed(1))
    : null
  const latestHeightChange = latestHeightRecord && previousHeightRecord
    ? Number((latestHeightRecord.height - previousHeightRecord.height).toFixed(1))
    : null
  const totalLeftBreast = summary?.leftMinutes ?? 0
  const totalRightBreast = summary?.rightMinutes ?? 0
  const totalBreastTime = totalLeftBreast + totalRightBreast
  const leftBreastPct = totalBreastTime > 0 ? Math.round((totalLeftBreast / totalBreastTime) * 100) : 0
  const rightBreastPct = totalBreastTime > 0 ? 100 - leftBreastPct : 0

  // Baby age (canonical Beijing calendar age)
  const babyCalendarAge = stats?.babyBirthDate
    ? calendarAge(getBeijingDateStr(stats.babyBirthDate), getBeijingToday())
    : null
  const babyAgeDays = babyCalendarAge?.totalDays ?? null
  const babyAgeLabel = (() => {
    if (!babyCalendarAge) return null
    const { months, days, totalDays } = babyCalendarAge
    if (months <= 0) return `${totalDays}天`
    if (months < 12) return days > 0 ? `${months}个月${days}天` : `${months}个月`
    const years = Math.floor(months / 12)
    const remainMonths = months % 12
    return remainMonths > 0 ? `${years}岁${remainMonths}个月` : `${years}岁`
  })()

  // Medication records
  const medicationRecords = stats?.medicationRecords || []
  const uniqueMedications = [...new Set(medicationRecords.map(r => r.medicationName))]

  const handleSubpageChange = (nextSubpage: StatsTab) => {
    if (nextSubpage === 'growth') {
      router.push(statsHref('growth', selectedBabyId))
      return
    }
    setActiveSubpage(nextSubpage)

    if (typeof window === 'undefined') return

    const url = new URL(window.location.href)
    if (nextSubpage === 'dashboard') {
      url.searchParams.delete('tab')
    } else {
      url.searchParams.set('tab', nextSubpage)
    }
    window.history.pushState({}, '', `${url.pathname}${url.search}${url.hash}`)
  }
  const vaccineProgressSummary = buildVaccineProgressGroups(stats?.vaccineRecords || [])
    .map(item => ({
      ...item,
      latestDoseNumber: item.filledDoseCount,
    }))
    .sort((a, b) => Number(a.isCompleted) - Number(b.isCompleted))
  const pendingVaccines = vaccineProgressSummary.filter(item => !item.isCompleted)
  const totalVaccineTypes = vaccineProgressSummary.length
  const completedVaccineTypes = vaccineProgressSummary.filter(v => v.isCompleted).length
  const recentVaccineCard = (
    <div className="rounded-card border border-sage-100 bg-gradient-to-br from-sage-50/80 to-white p-2.5 shadow-card">
        <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-1.5 text-sage-600">
          <Syringe size={14} />
          <p className="text-sm font-bold">疫苗产品填写进度</p>
        </div>
        {totalVaccineTypes > 0 && (
          <div className="flex items-center gap-1.5">
            {pendingVaccines.length > 0 && (
              <span className="rounded-full bg-amber-100 px-1.5 py-0.5 text-[11px] font-bold text-amber-700">待补{pendingVaccines.length}种</span>
            )}
            <span className="rounded-full bg-sage-100 px-1.5 py-0.5 text-[11px] font-bold text-sage-700">填满{completedVaccineTypes}/{totalVaccineTypes}种</span>
          </div>
        )}
      </div>

      <p className="mt-1 text-xs text-foreground-muted">按产品已填针次与总针数统计，不代表免疫覆盖或应接种针数。</p>
      {totalVaccineTypes > 0 ? (
        <div className="mt-2 space-y-1">
          {/* Pending vaccines - highlighted */}
          {pendingVaccines.map(item => (
            <div key={item.key} className="flex items-center gap-2 rounded-lg border border-amber-100 bg-amber-50/60 px-2.5 py-2">
              <div className="min-w-0 flex-1">
                <div className="flex items-center gap-1.5">
                  <p className="text-sm font-bold text-foreground truncate">{item.vaccineName}</p>
                  <span className="shrink-0 rounded-full bg-amber-200 px-1.5 py-0.5 text-[10px] font-bold text-amber-800">
                    {item.remainingDoses == null ? '待完善' : `针次差 ${item.remainingDoses}`}
                  </span>
                </div>
                <div className="mt-0.5 flex items-center gap-1.5 text-[11px] text-foreground-muted">
                  <span className="font-medium text-sage-600">{item.totalDoses ? `已填 ${item.filledDoseCount}/${item.totalDoses} 针` : '未标注'}</span>
                  <span>·</span>
                  <span>{item.latestDate}</span>
                </div>
              </div>
              {/* Mini progress bar */}
              {item.latestDoseNumber && item.totalDoses && (
                <div className="shrink-0 w-12">
                  <div className="flex h-2 overflow-hidden rounded-full bg-amber-100">
                    <div className="bg-sage-500 rounded-full transition-all" style={{ width: `${Math.round((item.latestDoseNumber / item.totalDoses) * 100)}%` }} />
                  </div>
                  <p className="mt-0.5 text-center text-[10px] text-foreground-subtle">{item.latestDoseNumber}/{item.totalDoses}</p>
                </div>
              )}
            </div>
          ))}
          {/* Completed vaccines - compact list */}
          {vaccineProgressSummary.filter(v => v.isCompleted).length > 0 && (
            <div className="rounded-lg bg-emerald-50/60 px-2.5 py-2">
              <div className="flex flex-wrap gap-x-2.5 gap-y-1">
                {vaccineProgressSummary.filter(v => v.isCompleted).map(item => (
                  <span key={item.key} className="text-[11px] text-emerald-700">
                    ✓ <span className="font-medium">{item.vaccineName}</span>
                    {item.totalDoses && <span className="text-emerald-500">({item.totalDoses}针)</span>}
                  </span>
                ))}
              </div>
            </div>
          )}
          {/* Latest record timestamp */}
          {latestVaccineRecord && (
            <p className="text-[11px] text-foreground-subtle pl-0.5">最近记录 {formatRecordedSummaryTime(latestVaccineRecord.recordedAt)}</p>
          )}
        </div>
      ) : (
        <p className="mt-2 text-xs text-foreground-subtle">暂无疫苗记录，添加后可查看填写进度</p>
      )}
    </div>
  )

  return (
    <div className="max-w-4xl mx-auto px-3 sm:px-4 py-4 space-y-4">

      <StatsToolbar value={activeSubpage} onChange={handleSubpageChange}
          rangePicker={activeSubpage !== 'memos' ? (
              <StatsRangePicker
                value={rangeSelection.kind === 'preset' ? rangeSelection.days : 'custom'}
                onChange={(days) => setRangeSelection({ kind: 'preset', days })}
                customStartDate={customRange.startDate}
                customEndDate={customRange.endDate}
                maxDate={today}
                onApplyCustomRange={(startDate, endDate) => {
                  setCustomRange({ startDate, endDate })
                  setRangeSelection({ kind: 'custom', startDate, endDate })
                }}
                loading={statsRefreshing}
              />
          ) : undefined}>
        {babies.length > 1 && <label className="flex min-h-11 items-center justify-between gap-3 text-sm text-foreground-soft">
          <span>正在查看</span>
          <select aria-label="切换宝宝" className="min-h-11 min-w-0 max-w-[65%] truncate rounded-xl bg-surface-muted px-3 font-semibold"
            value={selectedBabyId ?? ''} onChange={event => router.replace(statsHref(activeSubpage, event.target.value), { scroll: false })}>
            {babies.map(baby => <option key={baby.id} value={baby.id}>{baby.name}{baby.role === 'VIEWER' ? ' · 只读' : ''}</option>)}
          </select>
        </label>}
      </StatsToolbar>

      {!stats && !statsError && statsRefreshing && <p role="status" className="py-8 text-center text-sm text-foreground-muted">正在加载统计数据…</p>}
      {statsError && stats ? (
        <div role="alert" className="flex flex-wrap items-center justify-between gap-2 rounded-card border border-amber-200 bg-amber-50 px-3.5 py-2.5 text-xs text-amber-800">
          <div className="flex min-w-0 items-center gap-2">
            <AlertTriangle size={15} className="shrink-0 text-amber-600" aria-hidden="true" />
            <span className="truncate">{statsError}（当前展示上次加载结果）</span>
          </div>
          <button
            type="button"
            onClick={() => void fetchStats()}
            className="shrink-0 rounded-button border border-amber-300 bg-white px-2.5 py-1 text-xs font-semibold text-amber-800 transition hover:bg-amber-100"
          >
            重试
          </button>
        </div>
      ) : null}

      {statsError && !stats ? (
        <StatsPanel className="text-center">
          <AlertTriangle size={24} className="mx-auto text-amber-600" aria-hidden="true" />
          <p className="mt-2 text-sm font-semibold text-foreground">统计数据暂时无法加载</p>
          <p className="mt-1 text-xs text-foreground-muted" role="alert">{statsError}</p>
          <button
            type="button"
            onClick={() => void fetchStats()}
            className="mt-4 min-h-11 rounded-button gradient-primary px-4 text-sm font-semibold text-white shadow-elevated transition-opacity hover:opacity-95 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500 focus-visible:ring-offset-2"
          >
            重新加载
          </button>
        </StatsPanel>
      ) : null}

      {stats && summary && (
        <>

          {activeSubpage === 'dashboard' && (
            <>
              <section className="py-1">
                <div>
                  <div className="flex items-center gap-2">
                    <ChartColumn size={18} className="text-brand-600" />
                    <h3 className="text-base font-bold text-foreground">趋势工作台</h3>
                  </div>
                  <p className="mt-1 text-sm text-foreground-muted">
                    喂养、大小便与睡眠按所选周期统计；体重、身高、BMI、疫苗与牙齿展示全部历史记录。
                  </p>
                </div>

                {stats.comparison && <div className="mt-3"><WeeklyComparison comparison={stats.comparison} /></div>}
                <div className="mt-4 grid gap-4 xl:grid-cols-2">
                  <div className="min-w-0 rounded-card border border-orange-100/90 bg-surface p-3.5 shadow-card xl:col-span-2">
                    <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
                      <div>
                        <p className="text-sm font-semibold text-foreground">喂养趋势</p>
                        <p className="mt-0.5 text-xs text-foreground-muted">
                          左轴：已记录瓶喂量(ml) · 右轴：亲喂时长(分钟)
                        </p>
                      </div>
                      <span className="rounded-full bg-orange-50 px-2.5 py-0.5 text-[11px] font-medium text-amber-800/80 border border-orange-100">
                        {summary.milkMl === null ? '未记录瓶喂量' : `${summary.bottleDays} 天有量`}
                      </span>
                    </div>
                    <p className="mb-2 text-xs text-foreground-muted">
                      喂养记录 {summary.feedingDays} 天，亲喂 {summary.nursingCount ?? 0} 次，辅食 {summary.solidMeals} 次。瓶喂量不含亲喂，不能推算全天摄入。
                    </p>
                    <StableResponsiveChart className="min-w-0 h-60 sm:h-72 -mx-1">
                      <ComposedChart data={chartData} margin={{ top: 24, right: 18, left: 0, bottom: 0 }} barGap={1} barCategoryGap="20%" style={{ outline: 'none' }}>
                        <CartesianGrid strokeDasharray="3 3" stroke="var(--chart-grid)" />
                        <XAxis dataKey="date" ticks={feedingAxisTicks} interval={0} tick={{ fontSize: 11, fill: 'var(--chart-tick)' }} axisLine={{ stroke: 'var(--chart-axis)' }} tickLine={false} />
                        <YAxis
                          yAxisId="ml"
                          tick={{ fontSize: 10, fill: 'var(--chart-tick)' }}
                          tickFormatter={(v) => `${v}ml`}
                          axisLine={false}
                          tickLine={false}
                          width={42}
                        />
                        <YAxis
                          yAxisId="min"
                          orientation="right"
                          tick={{ fontSize: 10, fill: palette.coral }}
                          tickFormatter={(v) => `${v}分`}
                          axisLine={false}
                          tickLine={false}
                          width={36}
                        />
                        <Tooltip content={(props) => renderTooltipWithAge(props as unknown as Parameters<typeof renderTooltipWithAge>[0], (items) => (
                          <>
                            {items.map(({ name, value }) => {
                              const d = (props as unknown as { payload?: Array<{ payload: typeof chartData[number] }> }).payload?.[0]?.payload
                              let countStr = ''
                              let dotColor = 'var(--foreground-muted)'
                              if (name.includes('亲喂')) { dotColor = palette.coral }
                              else if (name.includes('瓶喂')) { dotColor = palette.clay; if (d) countStr = `（${d.瓶喂次数}次）` }
                              else if (name.includes('奶粉')) { dotColor = palette.sage; if (d) countStr = `（${d.奶粉次数}次）` }
                              return (
                                <p key={name} className="mt-0.5 text-foreground-soft">
                                  <span style={{ color: dotColor }}>●</span> {name}：{
                                    name.includes('亲喂')
                                      ? (d?.breastTooltipText ?? formatBreastDuration(value))
                                      : name.includes('分钟')
                                        ? `${value}分钟`
                                        : `${value}ml`
                                  }{countStr}
                                </p>
                              )
                            })}
                          </>
                        ))} />
                        <Legend wrapperStyle={{ fontSize: 12 }} />
                        {isDenseRange ? (
                          <>
                            <Line yAxisId="ml" type="monotone" dataKey="母乳瓶喂量" stroke={palette.clay} strokeWidth={2} dot={{ r: 2.5, fill: palette.clay, strokeWidth: 0 }} activeDot={{ r: 5 }} name="瓶喂量(ml)" />
                            <Line yAxisId="ml" type="monotone" dataKey="奶粉量" stroke={palette.sage} strokeWidth={2} dot={{ r: 2.5, fill: palette.sage, strokeWidth: 0 }} activeDot={{ r: 5 }} name="奶粉量(ml)" />
                            <Line yAxisId="min" type="monotone" dataKey="母乳时长" stroke={palette.coral} strokeWidth={2} dot={{ r: 2, fill: palette.coral, strokeWidth: 0 }} activeDot={{ r: 5 }} name="亲喂时长(分钟)" />
                          </>
                        ) : (
                          <>
                            <Bar yAxisId="ml" dataKey="母乳瓶喂量" fill={palette.clay} name="瓶喂量(ml)" radius={[3, 3, 0, 0]} maxBarSize={18}>
                              <LabelList dataKey="母乳瓶喂量" content={renderFeedingBarLabel(palette.clay, '', -2.5)} />
                            </Bar>
                            <Bar yAxisId="ml" dataKey="奶粉量" fill={palette.sage} name="奶粉量(ml)" radius={[3, 3, 0, 0]} maxBarSize={18}>
                              <LabelList dataKey="奶粉量" content={renderFeedingBarLabel(palette.sage)} />
                            </Bar>
                            <Bar yAxisId="min" dataKey="母乳时长" fill={palette.coral} name="亲喂时长(分钟)" radius={[3, 3, 0, 0]} maxBarSize={18}>
                              <LabelList dataKey="母乳时长" content={renderFeedingBarLabel(palette.coral, '分', 2.5)} />
                            </Bar>
                          </>
                        )}
                      </ComposedChart>
                    </StableResponsiveChart>
                  </div>

                  {/* Feeding heatmap */}
                  <div className="min-w-0 rounded-card border border-orange-100/90 bg-surface p-3.5 shadow-card">
                    <div className="mb-3">
                      <p className="text-sm font-semibold text-foreground">喂养时刻热力图</p>
                      <p className="mt-1 text-xs text-orange-700">颜色越深代表该时段喂养次数越多</p>
                    </div>
                    {(() => {
                      const heatmapRaw = stats.feedingHeatmap || []
                      if (heatmapRaw.length === 0) {
                        return (
                          <StatsEmptyState
                            icon={Clock}
                            title="暂无喂养热力图数据"
                            description="添加喂养记录后，这里会展示喂养时段分布"
                          />
                        )
                      }

                      // Group hours into 3-hour time slots
                      const timeSlots = [
                        { label: '凌晨', time: '0-3' },
                        { label: '早晨', time: '3-6' },
                        { label: '上午', time: '6-9' },
                        { label: '午前', time: '9-12' },
                        { label: '午后', time: '12-15' },
                        { label: '下午', time: '15-18' },
                        { label: '傍晚', time: '18-21' },
                        { label: '夜间', time: '21-24' },
                      ]

                      const dates = (stats.lastDays || []).map(d => d.date)

                      // Aggregate: "date|slotIdx" -> count
                      const slotCountMap = new Map<string, number>()
                      heatmapRaw.forEach(item => {
                        const slotIdx = Math.floor(item.hour / 3)
                        const key = `${item.date}|${slotIdx}`
                        slotCountMap.set(key, (slotCountMap.get(key) || 0) + item.count)
                      })

                      // Row totals (per date)
                      const rowTotals = new Map<string, number>()
                      dates.forEach(date => {
                        let rowSum = 0
                        timeSlots.forEach((_, si) => {
                          const c = slotCountMap.get(`${date}|${si}`) || 0
                          rowSum += c
                        })
                        rowTotals.set(date, rowSum)
                      })

                      const allCounts = Array.from(slotCountMap.values())
                      const maxCount = Math.max(...allCounts, 1)

                      const getCellStyle = (count: number): string => {
                        if (count === 0) return 'bg-orange-50/50'
                        const ratio = count / maxCount
                        if (ratio <= 0.2) return 'bg-orange-100'
                        if (ratio <= 0.4) return 'bg-orange-200'
                        if (ratio <= 0.6) return 'bg-orange-300'
                        if (ratio <= 0.8) return 'bg-orange-400'
                        return 'bg-orange-500'
                      }

                      const getCellText = (count: number): string => {
                        if (count === 0) return ''
                        const ratio = count / maxCount
                        return ratio > 0.5 ? 'text-white' : 'text-orange-900'
                      }

                      const formatDateLabel = (dateStr: string) => {
                        const parts = dateStr.split('-')
                        return `${parseInt(parts[1])}/${parseInt(parts[2])}`
                      }

                      // Column template: date label (30px) | 8 slots (1fr each) | row total (30px) — symmetric padding
                      const colTemplate = `30px repeat(${timeSlots.length}, 1fr) 30px`

                      return (
                        <div className="space-y-0.5">
                          {/* Header row */}
                          <div className="grid gap-[3px] items-end pb-1" style={{ gridTemplateColumns: colTemplate }}>
                            <div />
                            {timeSlots.map((slot, i) => (
                              <div key={i} className="text-center leading-tight">
                                <div className="text-[9px] font-medium text-foreground-soft">{slot.label}</div>
                                <div className="text-[8px] text-foreground-subtle">{slot.time}</div>
                              </div>
                            ))}
                            <div className="text-[8px] text-foreground-subtle text-center">合计</div>
                          </div>
                          {/* Data rows */}
                          <div
                            ref={heatmapScrollRef}
                            className={`grid ${dates.length > HEATMAP_VISIBLE_ROWS ? 'stats-heatmap-scroll overflow-y-auto pr-1' : ''}`}
                            style={{
                              rowGap: HEATMAP_ROW_GAP_PX,
                              maxHeight: dates.length > HEATMAP_VISIBLE_ROWS ? HEATMAP_MAX_HEIGHT_PX : undefined,
                            }}
                            tabIndex={dates.length > HEATMAP_VISIBLE_ROWS ? 0 : undefined}
                            role={dates.length > HEATMAP_VISIBLE_ROWS ? 'region' : undefined}
                            aria-label={dates.length > HEATMAP_VISIBLE_ROWS ? `喂养时刻热力图，共 ${dates.length} 天，当前显示最多 ${HEATMAP_VISIBLE_ROWS} 天` : undefined}
                          >
                            {dates.map(date => {
                              const dayTotal = rowTotals.get(date) || 0
                              return (
                                <div key={date} className="grid gap-[3px] items-center" style={{ gridTemplateColumns: colTemplate }}>
                                  <div className="text-[10px] text-foreground-soft font-medium text-right pr-0.5 truncate">
                                    {formatDateLabel(date)}
                                  </div>
                                  {timeSlots.map((slot, slotIdx) => {
                                    const count = slotCountMap.get(`${date}|${slotIdx}`) || 0
                                    return (
                                      <div
                                        key={slotIdx}
                                        className={`flex items-center justify-center rounded-[4px] text-[11px] font-bold transition-colors ${getCellStyle(count)} ${getCellText(count)}`}
                                        style={{ height: HEATMAP_ROW_HEIGHT_PX }}
                                        title={`${formatDateLabel(date)} ${slot.label}(${slot.time}时) — ${count}次`}
                                      >
                                        {count > 0 ? count : <span className="text-[8px] text-border-strong">·</span>}
                                      </div>
                                    )
                                  })}
                                  <div className="text-center text-[10px] font-bold text-orange-600" title={`${formatDateLabel(date)} 全天共${dayTotal}次`}>
                                    {dayTotal > 0 ? dayTotal : '-'}
                                  </div>
                                </div>
                              )
                            })}
                          </div>
                          {/* Legend */}
                          <div className="pt-1 flex items-center justify-center gap-1.5 text-[9px] text-foreground-muted">
                            <span>少</span>
                            <div className="flex gap-[2px]">
                              <div className="w-3.5 h-2.5 rounded-sm bg-orange-50 border border-orange-200/60" />
                              <div className="w-3.5 h-2.5 rounded-sm bg-orange-100" />
                              <div className="w-3.5 h-2.5 rounded-sm bg-orange-200" />
                              <div className="w-3.5 h-2.5 rounded-sm bg-orange-300" />
                              <div className="w-3.5 h-2.5 rounded-sm bg-orange-400" />
                              <div className="w-3.5 h-2.5 rounded-sm bg-orange-500" />
                            </div>
                            <span>多</span>
                          </div>
                        </div>
                      )
                    })()}
                  </div>

                  {/* Sleep duration trend - side by side with heatmap on PC */}
                  <div className="min-w-0 rounded-card border border-orange-100/90 bg-surface p-3 shadow-card sm:p-3.5">
                    <div className="flex items-center gap-2">
                      <p className="text-sm font-semibold text-foreground">每日睡眠趋势</p>
                      <p className="hidden text-[11px] text-clay-700 sm:block">按醒来日统计（昨夜整觉 + 当日小睡）</p>
                    </div>
                    {hasSleepData ? (
                      <>
                        {/* Summary row */}
                        <div className="mb-1.5 mt-1 flex flex-wrap items-baseline gap-x-3 gap-y-1 text-[10px] text-clay-600">
                          <span>有记录 {sleepActiveDays} 天 · 仅小睡 {summary.napOnlyDays} 天 · 仅夜睡 {summary.nightOnlyDays} 天</span>
                          {hasIncompleteSleepDay ? (
                            <span className="rounded-full bg-plum-50 px-1.5 py-0.5 text-[10px] font-medium text-plum-700">
                              {hasOngoingNightSleep ? '夜睡进行中' : '今日累计中'}
                            </span>
                          ) : null}
                        </div>
                        <p className="text-xs text-foreground-muted">{summary.sleepText}。柱高只表示已记录时长。</p>
                        <StableResponsiveChart className="min-w-0 h-56 sm:h-64 -ml-2" onWidthChange={setSleepChartWidth}>
                          <ComposedChart data={sleepChartData} margin={{ top: 24, right: 18, left: -10, bottom: 0 }} style={{ outline: 'none' }}>
                            <CartesianGrid strokeDasharray="3 3" stroke="var(--chart-grid)" />
                            <XAxis dataKey="date" ticks={sleepAxisTicks} interval={0} tick={{ fontSize: 11, fill: 'var(--chart-tick)' }} axisLine={{ stroke: 'var(--chart-axis)' }} tickLine={false} />
                            <YAxis tick={{ fontSize: 11, fill: 'var(--chart-tick)' }} tickFormatter={(v) => `${v}时`} axisLine={false} tickLine={false} domain={[0, (dataMax: number) => Math.ceil(dataMax) + 1]} />
                            <Tooltip content={({ active, payload, label }) => {
                              if (!active || !payload?.length) return null
                              const d = payload[0].payload as typeof sleepChartData[number]
                              const durationStr = d.totalMinutes > 0
                                ? formatDurationChinese(d.totalMinutes)
                                : '无记录'
                              const ageStr = d.rawDate ? formatBabyAge(d.rawDate) : null
                              const nightRangeStr = d.nightBedtime
                                ? `${formatBeijingTime(d.nightBedtime)} → ${
                                    d.nightWakeTime
                                      ? `${d.nightCrossesMidnight ? '次日 ' : ''}${formatBeijingTime(d.nightWakeTime)}`
                                      : '睡眠中'
                                  }`
                                : null
                              const nightWakeCount = Math.max(0, d.nightSegmentCount - 1)
                              return (
                                <div className="rounded-lg border border-[color:var(--chart-tooltip-border)] bg-[color:var(--chart-tooltip-bg)] px-3 py-2 text-xs shadow-md">
                                  <p className="font-semibold text-foreground">
                                    {label}
                                    {ageStr ? <span className="ml-1.5 font-normal text-foreground-subtle">({ageStr})</span> : null}
                                    {d.isIncomplete ? (
                                      <span className="ml-1.5 rounded bg-plum-50 px-1 py-0.5 text-[10px] font-medium text-plum-700">
                                        {d.isNightOngoing ? (d.nightWakeTime ? '今晚夜睡进行中' : '夜睡进行中') : '今日累计中'}
                                      </span>
                                    ) : null}
                                  </p>
                                  <p className="mt-1 text-clay-600">记录合计：{durationStr}</p>
                                  {d.nightMinutes > 0 ? (
                                    <p className="text-plum-600">
                                      昨夜睡眠：{formatSleepDuration(d.nightMinutes)}
                                      {nightWakeCount > 0 ? ` · 记录间隔${nightWakeCount}次` : ''}
                                    </p>
                                  ) : null}
                                  {nightRangeStr ? (
                                    <p className="pl-3 text-[11px] tabular-nums text-plum-600">{d.nightDate ? formatNightDateLabel(d.nightDate) + '晚 ' : ''}{nightRangeStr}</p>
                                  ) : null}
                                  {d.daytimeMinutes > 0 ? (
                                    <p className="text-plum-500">
                                      当日小睡：{formatSleepDuration(d.daytimeMinutes)}
                                      {d.daytimeCount > 0 ? `（${d.daytimeCount}次）` : ''}
                                    </p>
                                  ) : null}
                                  {d.totalMinutes > 0 && !d.hasBoth && (
                                    <p className="text-foreground-muted">{d.nightMinutes ? '未记录小睡' : '未记录夜间睡眠'}</p>
                                  )}
                                  <p className="text-plum-600">记录：{d.睡眠次数}段</p>
                                  {d.isIncomplete ? (
                                    <p className="mt-1 text-[10px] text-foreground-muted">
                                      {d.isNightOngoing ? (d.nightWakeTime ? '今晚夜睡进行中，今日暂不计入日均' : '夜睡尚未结束，暂不计入日均') : '今天还在累计小睡，暂不计入日均'}
                                    </p>
                                  ) : null}
                                </div>
                              )
                            }} />
                            {isDenseRange ? (
                              <>
                                <Line type="monotone" dataKey="趋势总时长" stroke="#8f6f9d" strokeWidth={2.25} dot={{ r: 2.5, fill: '#8f6f9d', strokeWidth: 0 }} activeDot={{ r: 5 }} name="合计(小时)" />
                                <Line type="monotone" dataKey="趋势夜睡" stroke="#8f6f9d" strokeDasharray="4 3" strokeWidth={1.5} dot={{ r: 2, fill: '#8f6f9d', strokeWidth: 0 }} activeDot={{ r: 4 }} name="昨夜睡眠(小时)" />
                              </>
                            ) : (
                              <>
                                <Bar dataKey="夜间睡眠" stackId="sleep" fill="#8f6f9d" name="昨夜睡眠(小时)" barSize={18} cursor="pointer" onClick={handleSleepBarClick}>
                                  {sleepChartData.map((entry) => (
                                    <Cell
                                      key={`night-${entry.rawDate}`}
                                      fill="#8f6f9d"
                                      fillOpacity={entry.isIncomplete ? 0.5 : 1}
                                      stroke={highlightedSleepDate === entry.rawDate ? '#5e4a6b' : undefined}
                                      strokeWidth={highlightedSleepDate === entry.rawDate ? 1.5 : 0}
                                    />
                                  ))}
                                  <LabelList dataKey="labelFlat" content={renderSleepValueLabel(sleepLabelFontSizeValue)} />
                                </Bar>
                                <Bar dataKey="白天小睡" stackId="sleep" fill="#d9c6e0" name="当日小睡(小时)" radius={[3, 3, 0, 0]} barSize={18} cursor="pointer" onClick={handleSleepBarClick}>
                                  {sleepChartData.map((entry) => (
                                    <Cell
                                      key={`day-${entry.rawDate}`}
                                      fill="#d9c6e0"
                                      fillOpacity={entry.isIncomplete ? 0.55 : 1}
                                      stroke={highlightedSleepDate === entry.rawDate ? '#5e4a6b' : undefined}
                                      strokeWidth={highlightedSleepDate === entry.rawDate ? 1.5 : 0}
                                    />
                                  ))}
                                  <LabelList dataKey="labelTop" content={renderSleepValueLabel(sleepLabelFontSizeValue)} />
                                </Bar>
                              </>
                            )}
                          </ComposedChart>
                        </StableResponsiveChart>
                        <div className="mt-1 flex flex-wrap items-center justify-center gap-x-3 gap-y-1 text-[10px] text-foreground-muted">
                          {isDenseRange ? (
                            <>
                              <span className="flex items-center gap-1">
                                <span className="h-0 w-4 border-t-2 border-plum-500" />
                                总睡眠记录
                              </span>
                              <span className="flex items-center gap-1">
                                <span className="h-0 w-4 border-t-2 border-dashed border-plum-500" />
                                昨夜睡眠
                              </span>
                            </>
                          ) : (
                            <>
                              <span className="flex items-center gap-1">
                                <span className="h-2 w-2.5 rounded-sm bg-plum-500" />
                                昨夜睡眠
                              </span>
                              <span className="flex items-center gap-1">
                                <span className="h-2 w-2.5 rounded-sm bg-plum-200" />
                                当日小睡
                              </span>
                              {hasIncompleteSleepDay ? (
                                <span className="text-foreground-subtle">半透明为今日累计中</span>
                              ) : null}
                              <span className="text-foreground-subtle">点击柱体高亮对应夜晚</span>
                            </>
                          )}
                        </div>
                      </>
                    ) : (
                      <StatsEmptyState
                        icon={Moon}
                        title={summary.sleepText}
                        description="添加睡眠记录后，这里会展示每日睡眠趋势"
                      />
                    )}
                  </div>

                  <div className="min-w-0 xl:col-span-2">
                    <NightSleepTrendCard
                      entries={nightSleepTrend}
                      selectedDate={highlightedNightDate}
                      onSelectDate={handleNightSelect}
                      hasDaytimeSleep={hasDaytimeSleep}
                    />
                  </div>

                  <GrowthTrendCard
                    title="体重趋势"
                    description="全部体重记录的增长轨迹"
                    descriptionClassName="text-sage-700"
                    data={weightData}
                    dataKey="体重"
                    unit="kg"
                    color={palette.sage}
                    axisColor="#c8ded0"
                    yPadding={0.3}
                    emptyIcon={Scale}
                    emptyTitle="暂无体重记录"
                    emptyDescription="在添加记录中记录宝宝体重后，这里将展示体重变化趋势"
                    formatAxisDate={formatTrendAxisDate}
                    formatTooltipDate={formatTrendTooltipLabel}
                    formatAge={formatBabyAge}
                  />

                  <GrowthTrendCard
                    title="身高趋势"
                    description="全部身高记录的变化趋势"
                    descriptionClassName="text-clay-700"
                    data={heightData}
                    dataKey="身高"
                    unit="cm"
                    color={palette.clay}
                    axisColor="#ecd0b4"
                    yPadding={1}
                    emptyIcon={Ruler}
                    emptyTitle="暂无身高记录"
                    emptyDescription="在添加记录中记录宝宝身高后，这里将展示身高变化趋势"
                    formatAxisDate={formatTrendAxisDate}
                    formatTooltipDate={formatTrendTooltipLabel}
                    formatAge={formatBabyAge}
                  />

                  <GrowthTrendCard
                    title="BMI 趋势"
                    description="根据全部身高与体重记录综合评估"
                    descriptionClassName="text-emerald-700"
                    data={bmiData}
                    dataKey="BMI"
                    unit=""
                    color={palette.emerald}
                    axisColor="#6ee7b7"
                    yPadding={1}
                    emptyIcon={Scale}
                    emptyTitle="暂无 BMI 数据"
                    emptyDescription="需要同时有体重和身高记录才能计算 BMI"
                    formatAxisDate={formatTrendAxisDate}
                    formatTooltipDate={formatTrendTooltipLabel}
                    formatAge={formatBabyAge}
                    renderTooltipDetails={data => (
                      <p className="mt-0.5 text-foreground-muted">体重: {data.weight}kg · 身高: {data.height}cm</p>
                    )}
                  />

                </div>
              </section>

              <StatsPanel padding="compact">
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-1.5">
                    <Syringe size={15} className="text-sage-500" />
                    <h3 className="text-sm font-bold text-foreground">疫苗产品填写进度</h3>
                  </div>
                  {vaccineProgressSummary.length > 0 && (
                    <div className="flex items-center gap-1.5">
                      {pendingVaccines.length > 0 && (
                        <span className="rounded-full bg-amber-100 px-1.5 py-0.5 text-[11px] font-bold text-amber-700">待补{pendingVaccines.length}种</span>
                      )}
                      <span className="rounded-full bg-sage-100 px-1.5 py-0.5 text-[11px] font-bold text-sage-700">填满{completedVaccineTypes}/{totalVaccineTypes}种</span>
                    </div>
                  )}
                </div>
                <p className="mt-1 text-xs text-foreground-muted">按产品已填针次与总针数统计，不代表免疫覆盖或应接种针数。</p>
                {stats.vaccineRecords.length > 0 ? (
                  <div className="mt-2.5">
                    {/* Pending vaccines - always visible */}
                    {pendingVaccines.length > 0 && (
                      <div className="grid gap-2 sm:grid-cols-2">
                        {vaccineProgressSummary.filter(v => !v.isCompleted).map(item => (
                          <div key={item.key} className="rounded-xl border p-3 border-amber-100 bg-amber-50/20">
                            {/* Header row: name + status + progress bar */}
                            <div className="flex items-center gap-2">
                              <div className="min-w-0 flex-1">
                                <div className="flex items-center gap-1.5">
                                  <p className="text-sm font-bold text-foreground truncate">{item.vaccineName}</p>
                                  <span className="shrink-0 rounded-full px-1.5 py-0.5 text-[10px] font-bold bg-amber-200 text-amber-800">
                                    {item.remainingDoses == null ? '待完善' : `针次差 ${item.remainingDoses}`}
                                  </span>
                                </div>
                                <div className="mt-0.5 flex items-center gap-1 text-[11px] text-foreground-muted">
                                  <span className="font-medium text-sage-600">{item.totalDoses ? `已填 ${item.filledDoseCount}/${item.totalDoses} 针` : '未标注'}</span>
                                  <span>·</span>
                                  <span>{item.latestDate}</span>
                                </div>
                              </div>
                              {/* Mini progress indicator */}
                              {item.latestDoseNumber && item.totalDoses && (
                                <div className="shrink-0 w-12">
                                  <div className="flex h-2 overflow-hidden rounded-full bg-surface-sunken">
                                    <div className="rounded-full transition-all bg-sage-500" style={{ width: `${Math.round((item.latestDoseNumber / item.totalDoses) * 100)}%` }} />
                                  </div>
                                  <p className="mt-0.5 text-center text-[10px] text-foreground-subtle">{item.latestDoseNumber}/{item.totalDoses}</p>
                                </div>
                              )}
                            </div>
                            {/* Dose entries - compact inline */}
                            <div className="mt-2 rounded-lg bg-white/70 px-2.5 py-2">
                              <div className="space-y-1 text-xs leading-4 text-foreground-soft">
                                {item.doseEntries.map(doseEntry => (
                                  <div key={doseEntry.key} className="flex items-start gap-1">
                                    <span className="shrink-0 text-border-strong leading-4">•</span>
                                    <p className="min-w-0 break-words">
                                      <span className="font-semibold text-foreground-soft">
                                        {formatVaccineProgress(doseEntry.doseNumber, doseEntry.totalDoses) || '未标注'}
                                      </span>
                                      {' · '}
                                      <span className="text-foreground-subtle">{formatRecordedSummaryTime(doseEntry.recordedAt)}</span>
                                      {doseEntry.note ? (
                                        <span className="text-foreground-muted">：{doseEntry.note}</span>
                                      ) : null}
                                    </p>
                                  </div>
                                ))}
                              </div>
                            </div>
                          </div>
                        ))}
                      </div>
                    )}

                    {/* Completed vaccines - collapsible */}
                    {completedVaccineTypes > 0 && (
                      <div className={pendingVaccines.length > 0 ? 'mt-2' : ''}>
                        <button
                          type="button"
                          onClick={() => setShowCompletedVaccines(!showCompletedVaccines)}
                          className="flex w-full items-center gap-1 rounded-lg px-2 py-1.5 text-[11px] font-medium text-foreground-subtle transition hover:bg-surface-muted hover:text-foreground-soft"
                        >
                          {showCompletedVaccines ? <ChevronUp size={12} /> : <ChevronDown size={12} />}
                          已填满 ({completedVaccineTypes})
                        </button>
                        {showCompletedVaccines && (
                          <div className="mt-1 grid gap-2 sm:grid-cols-2">
                            {vaccineProgressSummary.filter(v => v.isCompleted).map(item => (
                              <div key={item.key} className="rounded-xl border p-3 border-emerald-100 bg-emerald-50/30">
                                {/* Header row: name + status + progress bar */}
                                <div className="flex items-center gap-2">
                                  <div className="min-w-0 flex-1">
                                    <div className="flex items-center gap-1.5">
                                      <p className="text-sm font-bold text-foreground truncate">{item.vaccineName}</p>
                                      <span className="shrink-0 rounded-full px-1.5 py-0.5 text-[10px] font-bold bg-emerald-200 text-emerald-800">
                                        已填满
                                      </span>
                                    </div>
                                    <div className="mt-0.5 flex items-center gap-1 text-[11px] text-foreground-muted">
                                      <span className="font-medium text-sage-600">已填 {item.filledDoseCount}/{item.totalDoses} 针</span>
                                      <span>·</span>
                                      <span>{item.latestDate}</span>
                                    </div>
                                  </div>
                                  {/* Mini progress indicator */}
                                  {item.latestDoseNumber && item.totalDoses && (
                                    <div className="shrink-0 w-12">
                                      <div className="flex h-2 overflow-hidden rounded-full bg-surface-sunken">
                                        <div className="rounded-full transition-all bg-emerald-500" style={{ width: `${Math.round((item.latestDoseNumber / item.totalDoses) * 100)}%` }} />
                                      </div>
                                      <p className="mt-0.5 text-center text-[10px] text-foreground-subtle">{item.latestDoseNumber}/{item.totalDoses}</p>
                                    </div>
                                  )}
                                </div>
                                {/* Dose entries - compact inline */}
                                <div className="mt-2 rounded-lg bg-white/70 px-2.5 py-2">
                                  <div className="space-y-1 text-xs leading-4 text-foreground-soft">
                                    {item.doseEntries.map(doseEntry => (
                                      <div key={doseEntry.key} className="flex items-start gap-1">
                                        <span className="shrink-0 text-border-strong leading-4">•</span>
                                        <p className="min-w-0 break-words">
                                          <span className="font-semibold text-foreground-soft">
                                            {formatVaccineProgress(doseEntry.doseNumber, doseEntry.totalDoses) || '未标注'}
                                          </span>
                                          {' · '}
                                          <span className="text-foreground-subtle">{formatRecordedSummaryTime(doseEntry.recordedAt)}</span>
                                          {doseEntry.note ? (
                                            <span className="text-foreground-muted">：{doseEntry.note}</span>
                                          ) : null}
                                        </p>
                                      </div>
                                    ))}
                                  </div>
                                </div>
                              </div>
                            ))}
                          </div>
                        )}
                      </div>
                    )}
                  </div>
                ) : (
                  <StatsEmptyState
                    icon={Syringe}
                    title="暂无疫苗记录"
                    description="添加疫苗记录后，这里会按最近时间优先展示"
                  />
                )}
              </StatsPanel>

              {selectedBabyId ? (
                <ToothGrowthStats
                  records={stats.toothEruptionRecords || []}
                  babyId={selectedBabyId}
                  canEdit={stats.baby.id === selectedBabyId && babies.some(baby => baby.id === selectedBabyId && (baby.role === 'OWNER' || baby.role === 'EDITOR'))}
                  onRecordsChanged={fetchStats}
                />
              ) : null}
            </>
          )}

          {activeSubpage === 'memos' && (
            <>
              {selectedBabyId && (
                <MemoSection
                  memoRecords={stats.memoRecords || []}
                  babyId={selectedBabyId}
                  canEdit={stats.baby.id === selectedBabyId && babies.some(baby => baby.id === selectedBabyId && (baby.role === 'OWNER' || baby.role === 'EDITOR'))}
                />
              )}
            </>
          )}

          {activeSubpage === 'insights' && (
            <div className="space-y-3">

              {/* Period overview */}
              <section className="rounded-card border border-border-strong bg-surface p-3 shadow-card sm:p-4" aria-labelledby="period-overview-title">
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div className="flex items-center gap-2.5">
                    <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-orange-50 text-brand-700">
                      <BabyIcon size={18} aria-hidden="true" />
                    </span>
                    <div>
                      <h2 id="period-overview-title" className="text-sm font-bold text-foreground">{stats.baby.name}的周期概览</h2>
                      <p className="mt-0.5 text-xs text-foreground-muted">
                        {babyAgeLabel ? `当前月龄 ${babyAgeLabel}` : '当前统计数据'}
                        {babyAgeDays !== null ? ` · ${babyAgeDays}天` : ''}
                      </p>
                    </div>
                  </div>
                  <span className="rounded-full bg-surface-sunken px-2.5 py-1 text-[11px] font-semibold text-foreground-soft">{rangeLabel}</span>
                </div>
                <div className="mt-3 grid grid-cols-2 gap-px overflow-hidden rounded-lg border border-border-strong bg-surface-deep sm:grid-cols-4">
                  {[
                    { label: '喂养记录', value: `${summary.feedingCount}`, unit: '次' },
                    { label: '已记录瓶喂量', value: summary.milkMl ?? '未记录', unit: summary.milkMl === null ? '' : 'ml' },
                    { label: '有睡眠记录', value: summary.recordedSleepDays, unit: '天' },
                    { label: '有排泄记录', value: summary.diaperDays, unit: '天' },
                  ].map(item => (
                    <div key={item.label} className="min-w-0 bg-surface px-3 py-3">
                      <p className="text-[11px] font-medium text-foreground-muted">{item.label}</p>
                      <p className="mt-1 truncate text-lg font-bold tabular-nums text-foreground">
                        {item.value}<span className="ml-0.5 text-xs font-semibold text-foreground-muted">{item.unit}</span>
                      </p>
                    </div>
                  ))}
                </div>
                <p className="mt-2 text-xs text-foreground-muted">{summary.sleepText}</p>
              </section>

              {stats.comparison && <WeeklyComparison comparison={stats.comparison} />}

              {/* Feeding insights */}
              <section className="rounded-card border border-border-strong bg-surface p-3 shadow-card sm:p-4" aria-labelledby="feeding-insights-title">
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-1.5 text-brand-700">
                    <Milk size={16} aria-hidden="true" />
                    <h2 id="feeding-insights-title" className="text-sm font-bold">喂养洞察</h2>
                  </div>
                  <span className="rounded-full bg-orange-50 px-2 py-0.5 text-[11px] font-bold text-brand-700">{rangeLabel}</span>
                </div>

                <div className="mt-3 grid grid-cols-2 gap-2 sm:grid-cols-4">
                  <div className="rounded-lg bg-surface-muted px-2.5 py-2.5">
                    <p className="text-[11px] text-foreground-muted">喂养次数</p>
                    <p className="text-base font-bold text-foreground">{summary.feedingCount}</p>
                  </div>
                  <div className="rounded-lg bg-surface-muted px-2.5 py-2.5">
                    <p className="text-[11px] text-foreground-muted">亲喂时长</p>
                    <p className="text-base font-bold text-foreground">{totalBreastTime ? formatMinutes(totalBreastTime) : '未记录'}</p>
                  </div>
                  <div className="rounded-lg bg-surface-muted px-2.5 py-2.5">
                    <p className="text-[11px] text-foreground-muted">已记录瓶喂量</p>
                    <p className="text-base font-bold text-foreground">{summary.milkMl === null ? '未记录' : `${summary.milkMl} ml`}</p>
                  </div>
                  <div className="rounded-lg bg-surface-muted px-2.5 py-2.5">
                    <p className="text-[11px] text-foreground-muted">记录天数</p>
                    <p className="text-base font-bold text-foreground">{summary.feedingDays}<span className="text-xs font-medium">/{rangeDayCount}</span></p>
                  </div>
                </div>

                {/* Secondary metrics row */}
                <div className="mt-1.5 grid grid-cols-2 gap-1.5">
                  <div className="rounded-lg border border-border-strong px-2 py-2 text-center">
                    <p className="text-[11px] text-brand-600">瓶喂有量日均 · {summary.bottleDays} 天</p>
                    <p className="text-sm font-bold text-foreground">{summary.averageBottleMl === null ? '未记录瓶喂量' : `${summary.averageBottleMl} ml`}</p>
                  </div>
                  <div className="rounded-lg border border-border-strong px-2 py-2 text-center">
                    <p className="text-[11px] text-sage-600">喂养记录日均 · {summary.feedingDays} 天</p>
                    <p className="text-sm font-bold text-foreground">{summary.averageFeedingCount === null ? '暂无记录' : `${summary.averageFeedingCount} 次`}</p>
                  </div>
                </div>

                {/* Feeding type tags */}
                <div className="mt-2 flex flex-wrap gap-1.5 text-[11px]">
                  <span className="rounded-full border border-pink-200/70 bg-pink-50 px-2.5 py-0.5 font-semibold text-pink-700">亲喂{summary.nursingCount ?? 0}次 · {summary.nursingDays}天</span>
                  <span className="rounded-full bg-orange-100 px-2.5 py-0.5 font-semibold text-brand-700">母乳瓶喂{summary.breastBottleCount}次</span>
                  <span className="rounded-full bg-sage-100 px-2.5 py-0.5 font-semibold text-sage-700">奶粉{summary.formulaCount}次</span>
                  <span className="rounded-full bg-surface-muted px-2.5 py-0.5 font-semibold text-foreground-soft">辅食{summary.solidMeals}次 · {summary.solidDays}天</span>
                </div>

                {/* New insights: intervals + night + L/R ratio */}
                <div className="mt-2 grid grid-cols-2 gap-1.5">
                  {summary.averageIntervalMinutes !== null && (
                    <div className="flex items-center gap-2 rounded-lg border border-orange-100 bg-surface px-2.5 py-2">
                      <Clock size={14} className="shrink-0 text-brand-500" />
                      <div className="min-w-0">
                        <p className="text-[11px] text-foreground-muted">记录间隔均值（不足12小时）</p>
                        <p className="text-sm font-bold text-foreground">{formatMinutes(summary.averageIntervalMinutes)}</p>
                        {summary.maxIntervalMinutes !== null && <p className="text-[11px] text-foreground-subtle">最长 {formatMinutes(summary.maxIntervalMinutes)}</p>}
                      </div>
                    </div>
                  )}
                  {summary.milkDays > 0 && (
                    <div className="flex items-center gap-2 rounded-lg border border-border-strong bg-surface px-2.5 py-2">
                      <Moon size={14} className="shrink-0 text-brand-600" />
                      <div className="min-w-0">
                        <p className="text-[11px] text-foreground-muted">夜奶记录（22–06时，不含辅食）</p>
                        <p className="text-sm font-bold text-foreground">{summary.nightCount ? `${summary.nightCount}次 · ${summary.nightDays}天` : '未记录夜奶'}</p>
                        <p className="text-[11px] text-foreground-subtle">按 {summary.milkDays} 天奶类记录日均 {summary.averageNightCount} 次</p>
                      </div>
                    </div>
                  )}
                  {totalBreastTime > 0 && (
                    <div className="col-span-2 rounded-lg border border-border-strong bg-surface px-2.5 py-2">
                      <div className="flex items-center justify-between gap-2">
                        <p className="text-[11px] text-foreground-muted">已记录左右侧时长占比</p>
                        <p className="text-xs font-bold text-foreground-soft">{formatMinutes(totalLeftBreast)} / {formatMinutes(totalRightBreast)}</p>
                      </div>
                      <div className="mt-1.5 flex h-2.5 overflow-hidden rounded-full bg-surface-sunken">
                        <div className="bg-brand-600 transition-all" style={{ width: `${leftBreastPct}%` }} />
                        <div className="bg-sage-500 transition-all" style={{ width: `${rightBreastPct}%` }} />
                      </div>
                      <div className="mt-1 flex justify-between text-[11px]">
                        <span className="font-medium text-brand-700">左 {leftBreastPct}%</span>
                        <span className="font-medium text-sage-700">右 {rightBreastPct}%</span>
                      </div>
                    </div>
                  )}
                </div>

                <p className="mt-2 border-t border-border-soft pt-2 text-xs leading-[18px] text-foreground-muted">
                  {summary.bottleCount > 0 && `${summary.bottleCount} 次瓶喂中 ${summary.measuredBottleCount} 次有量。`}
                  喂养次数含辅食，亲喂不折算为奶量。记录不能代表全天总摄入。
                </p>
              </section>

              {/* Growth + Diaper + Health */}
              <div className="grid grid-cols-1 gap-3 md:grid-cols-3">

                {/* Growth insight */}
                <section className="rounded-card border border-border-strong bg-surface p-3 shadow-card" aria-labelledby="growth-insight-title">
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-1.5 text-brand-700">
                      <TrendingUp size={14} />
                      <h2 id="growth-insight-title" className="text-sm font-bold">成长洞察</h2>
                    </div>
                    <span className="rounded-full bg-surface-sunken px-2 py-0.5 text-[10px] font-semibold text-foreground-muted">全部记录</span>
                  </div>
                  <div className="mt-2 grid grid-cols-2 gap-1.5">
                    <div className="rounded-lg bg-surface-muted px-2.5 py-2">
                      <p className="text-[11px] font-medium text-sage-600">体重</p>
                      <p className="mt-0.5 text-lg font-bold text-foreground">
                        {latestWeightRecord ? `${latestWeightRecord.weight}kg` : '-'}
                      </p>
                      <span className={`mt-1 inline-flex rounded-full px-2 py-0.5 text-[11px] font-bold ${
                        latestWeightChange === null ? 'bg-surface-sunken text-foreground-subtle'
                        : latestWeightChange >= 0 ? 'bg-sage-600 text-white' : 'bg-amber-500 text-white'
                      }`}>
                        {latestWeightChange !== null ? `${latestWeightChange >= 0 ? '+' : ''}${latestWeightChange}kg` : '暂无'}
                      </span>
                      {overallWeightChange !== null && overallWeightChange !== latestWeightChange && (
                        <p className="mt-1 text-[11px] text-foreground-subtle">整体 {overallWeightChange >= 0 ? '+' : ''}{overallWeightChange}kg</p>
                      )}
                    </div>
                    <div className="rounded-lg bg-surface-muted px-2.5 py-2">
                      <p className="text-[11px] font-medium text-brand-600">身高</p>
                      <p className="mt-0.5 text-lg font-bold text-foreground">
                        {latestHeightRecord ? `${latestHeightRecord.height}cm` : '-'}
                      </p>
                      <span className={`mt-1 inline-flex rounded-full px-2 py-0.5 text-[11px] font-bold ${
                        latestHeightChange === null ? 'bg-surface-sunken text-foreground-subtle'
                        : latestHeightChange >= 0 ? 'bg-brand-600 text-white' : 'bg-amber-500 text-white'
                      }`}>
                        {latestHeightChange !== null ? `${latestHeightChange >= 0 ? '+' : ''}${latestHeightChange}cm` : '暂无'}
                      </span>
                      {overallHeightChange !== null && overallHeightChange !== latestHeightChange && (
                        <p className="mt-1 text-[11px] text-foreground-subtle">整体 {overallHeightChange >= 0 ? '+' : ''}{overallHeightChange}cm</p>
                      )}
                    </div>
                  </div>
                  {(latestWeightRecord || latestHeightRecord) && (
                    <div className="mt-1.5 text-[11px] text-foreground-subtle">
                      {latestWeightRecord && <p>体重记录于 {formatRecordedSummaryTime(latestWeightRecord.recordedAt)}</p>}
                      {latestHeightRecord && <p>身高记录于 {formatRecordedSummaryTime(latestHeightRecord.recordedAt)}</p>}
                    </div>
                  )}
                </section>

                {/* Diaper insight */}
                <section className="rounded-card border border-border-strong bg-surface p-3 shadow-card" aria-labelledby="diaper-insight-title">
                  <div className="flex items-center gap-1.5 text-brand-700">
                    <Droplets size={14} />
                    <h2 id="diaper-insight-title" className="text-sm font-bold">大小便</h2>
                  </div>
                  <div className="mt-2 space-y-1.5">
                    <p className="text-xs text-foreground-muted">{stats.lastDays[0]?.date} 至 {stats.lastDays.at(-1)?.date}</p>
                    {hasDiaperData ? (
                      <>
                        <p className="text-xs text-foreground-muted">{summary.diaperDays} 天有排泄记录</p>
                        <div className="grid grid-cols-2 gap-1.5">
                          <div className="rounded-lg bg-sage-50 px-2 py-2 text-center">
                            <p className="text-[11px] text-sage-600">小便记录</p>
                            <p className="text-base font-bold text-foreground">{summary.peeCount ? `${summary.peeCount} 次` : '未记录'}</p>
                          </div>
                          <div className="rounded-lg bg-amber-50 px-2 py-2 text-center">
                            <p className="text-[11px] text-amber-600">大便记录</p>
                            <p className="text-base font-bold text-foreground">{summary.poopCount ? `${summary.poopCount} 次` : '未记录'}</p>
                          </div>
                        </div>
                      </>
                    ) : <p className="text-sm text-foreground-muted">所选区间暂无大小便记录</p>}
                    <p className="text-xs text-foreground-muted">未记录不代表未发生。</p>
                  </div>
                </section>

                {/* Health reminder */}
                <section className="rounded-card border border-border-strong bg-surface p-3 shadow-card" aria-labelledby="health-insight-title">
                  <div className="flex items-center gap-1.5 text-brand-700">
                    <Thermometer size={14} />
                    <h2 id="health-insight-title" className="text-sm font-bold">体温与补剂记录</h2>
                  </div>
                  <div className="mt-2 space-y-1.5">
                    {/* Temperature */}
                    <div className="rounded-lg bg-amber-50 px-2.5 py-2">
                      <div className="flex items-center justify-between">
                        <p className="text-[11px] text-amber-600">体温覆盖</p>
                        <p className="text-xs font-bold text-foreground-soft">{summary.temperatureDays}/{rangeDayCount}天</p>
                      </div>
                      {latestTemperatureDay && (
                        <p className="mt-1 text-[11px] text-foreground-muted">最近 <span className="font-semibold">{latestTemperatureDay.temperature}°C</span> ({latestTemperatureDay.date})</p>
                      )}
                    </div>
                    {/* AD */}
                    <div className="rounded-lg bg-orange-50 px-2.5 py-2">
                      <div className="flex items-center justify-between">
                        <p className="text-[11px] text-orange-600">维生素 AD</p>
                        <p className="text-xs font-bold text-foreground-soft">{summary.adDays}/{rangeDayCount}天</p>
                      </div>
                      <div className="mt-1 flex items-center justify-between">
                        <p className="text-[11px] text-orange-600">维生素 D</p>
                        <p className="text-xs font-bold text-foreground-soft">{summary.vitaminDDays}/{rangeDayCount}天</p>
                      </div>
                      <p className="mt-1 text-xs text-foreground-muted">分别统计有记录的天数，未记录不代表未服用。</p>
                    </div>
                  </div>
                </section>
              </div>

              {/* Trend charts moved from dashboard */}
              <div className="grid gap-2.5 xl:grid-cols-2">
                {/* Diaper trend */}
                <div className="min-w-0 rounded-card border border-border-strong bg-surface p-3 shadow-card">
                  <div className="mb-3 flex items-center justify-between gap-2">
                    <div>
                      <p className="text-sm font-semibold text-foreground">大小便趋势</p>
                      <p className="mt-1 text-xs text-amber-700">每日大小便次数变化</p>
                    </div>
                  </div>
                  {hasDiaperData ? (
                    <StableResponsiveChart className="min-w-0 h-56 sm:h-72 -ml-2">
                      <ComposedChart data={diaperChartData} margin={{ top: 25, right: 18, left: -10, bottom: 0 }} barCategoryGap="25%" style={{ outline: 'none' }}>
                        <CartesianGrid strokeDasharray="3 3" stroke="var(--chart-grid)" />
                        <XAxis dataKey="date" ticks={diaperAxisTicks} interval={0} tick={{ fontSize: 11, fill: 'var(--chart-tick)' }} axisLine={{ stroke: 'var(--chart-axis)' }} tickLine={false} />
                        <YAxis tick={{ fontSize: 11, fill: 'var(--chart-tick)' }} axisLine={false} tickLine={false} />
                        <Tooltip content={(props) => renderTooltipWithAge(props as unknown as Parameters<typeof renderTooltipWithAge>[0], (items) => (
                          <>
                            {items.map(({ name, value }) => (
                              <p key={name} className="mt-0.5 text-foreground-soft">{name}：{value}次</p>
                            ))}
                          </>
                        ))} />
                        <Legend wrapperStyle={{ fontSize: 12 }} />
                        {isDenseRange ? (
                          <>
                            <Line type="monotone" dataKey="小便" stroke="#c08552" strokeWidth={2} dot={{ r: 2.5, fill: '#c08552', strokeWidth: 0 }} activeDot={{ r: 5 }} name="小便" />
                            <Line type="monotone" dataKey="大便" stroke="#d97706" strokeWidth={2} dot={{ r: 2.5, fill: '#d97706', strokeWidth: 0 }} activeDot={{ r: 5 }} name="大便" />
                          </>
                        ) : (
                          <>
                            <Bar dataKey="小便" fill="#c08552" name="小便" radius={[2, 2, 0, 0]} stackId="diaper" maxBarSize={32}>
                              <LabelList dataKey="小便" position="inside" fill="#fff" fontSize={10} fontWeight={600} />
                            </Bar>
                            <Bar dataKey="大便" fill="#d97706" name="大便" radius={[2, 2, 0, 0]} stackId="diaper" maxBarSize={32}>
                              <LabelList dataKey="大便" position="top" fill="#b45309" fontSize={10} fontWeight={600} />
                            </Bar>
                          </>
                        )}
                      </ComposedChart>
                    </StableResponsiveChart>
                  ) : (
                    <StatsEmptyState
                      icon={Droplets}
                      title="暂无大小便记录"
                      description="添加大小便记录后，这里会展示趋势变化"
                    />
                  )}
                </div>

                {/* Feeding structure trend */}
                <div className="min-w-0 rounded-card border border-border-strong bg-surface p-3 shadow-card">
                  <div className="mb-3 flex items-center justify-between gap-2">
                    <div>
                      <p className="text-sm font-semibold text-foreground">喂养结构趋势</p>
                      <p className="mt-1 text-xs text-foreground-muted">亲喂 / 瓶喂 / 奶粉次数变化</p>
                    </div>
                  </div>
                  {hasFeedingStructureData ? (
                    <StableResponsiveChart className="min-w-0 h-56 sm:h-72 -ml-2">
                      <ComposedChart data={feedingStructureData} margin={{ top: 20, right: 18, left: -10, bottom: 0 }} barCategoryGap="25%" style={{ outline: 'none' }}>
                        <CartesianGrid strokeDasharray="3 3" stroke="var(--chart-grid)" />
                        <XAxis dataKey="date" ticks={feedingStructureAxisTicks} interval={0} tick={{ fontSize: 11, fill: 'var(--chart-tick)' }} axisLine={{ stroke: 'var(--chart-axis)' }} tickLine={false} />
                        <YAxis tick={{ fontSize: 11, fill: 'var(--chart-tick)' }} axisLine={false} tickLine={false} />
                        <Tooltip content={(props) => renderTooltipWithAge(props as unknown as Parameters<typeof renderTooltipWithAge>[0], (items) => (
                          <>
                            {items.map(({ name, value }) => (
                              <p key={name} className="mt-0.5 text-foreground-soft">{name}：{value}次</p>
                            ))}
                          </>
                        ))} />
                        <Legend wrapperStyle={{ fontSize: 12 }} />
                        {isDenseRange ? (
                          <>
                            <Line type="monotone" dataKey="亲喂" stroke={palette.coral} strokeWidth={2} dot={{ r: 2, fill: palette.coral, strokeWidth: 0 }} activeDot={{ r: 5 }} name="亲喂" />
                            <Line type="monotone" dataKey="瓶喂" stroke="#c08552" strokeWidth={2} dot={{ r: 2, fill: '#c08552', strokeWidth: 0 }} activeDot={{ r: 5 }} name="瓶喂" />
                            <Line type="monotone" dataKey="奶粉" stroke={palette.sage} strokeWidth={2} dot={{ r: 2, fill: palette.sage, strokeWidth: 0 }} activeDot={{ r: 5 }} name="奶粉" />
                          </>
                        ) : (
                          <>
                        <Bar dataKey="亲喂" fill={palette.coral} name="亲喂" radius={[2, 2, 0, 0]} stackId="feed" maxBarSize={32}>
                          <LabelList dataKey="亲喂" content={({ x, y, width, height, value }) => {
                            if (!value || Number(value) === 0 || !height || Number(height) < 16 || !width || Number(width) < 14) return null
                            return <text x={Number(x) + Number(width) / 2} y={Number(y) + Number(height) / 2} textAnchor="middle" dominantBaseline="central" fill="#fff" fontSize={9} fontWeight={600}>{value}</text>
                          }} />
                        </Bar>
                        <Bar dataKey="瓶喂" fill="#c08552" name="瓶喂" radius={[2, 2, 0, 0]} stackId="feed" maxBarSize={32}>
                          <LabelList dataKey="瓶喂" content={({ x, y, width, height, value }) => {
                            if (!value || Number(value) === 0 || !height || Number(height) < 16 || !width || Number(width) < 14) return null
                            return <text x={Number(x) + Number(width) / 2} y={Number(y) + Number(height) / 2} textAnchor="middle" dominantBaseline="central" fill="#fff" fontSize={9} fontWeight={600}>{value}</text>
                          }} />
                        </Bar>
                        <Bar dataKey="奶粉" fill={palette.sage} name="奶粉" radius={[2, 2, 0, 0]} stackId="feed" maxBarSize={32}>
                          <LabelList dataKey="奶粉" content={({ x, y, width, height, value }) => {
                            if (!value || Number(value) === 0 || !height || Number(height) < 16 || !width || Number(width) < 14) return null
                            return <text x={Number(x) + Number(width) / 2} y={Number(y) + Number(height) / 2} textAnchor="middle" dominantBaseline="central" fill="#fff" fontSize={9} fontWeight={600}>{value}</text>
                          }} />
                        </Bar>
                          </>
                        )}
                      </ComposedChart>
                    </StableResponsiveChart>
                  ) : (
                    <StatsEmptyState
                      icon={Milk}
                      title="暂无喂养记录"
                      description="添加喂养记录后，这里会展示喂养结构变化"
                    />
                  )}
                </div>

                {/* Left/right breast duration trend */}
                <div className="min-w-0 rounded-card border border-border-strong bg-surface p-3 shadow-card">
                  <div className="mb-3 flex items-center justify-between gap-2">
                    <div>
                      <p className="text-sm font-semibold text-foreground">左右乳时长趋势</p>
                      <p className="mt-1 text-xs text-foreground-muted">每日左右侧亲喂时长(分钟)</p>
                    </div>
                  </div>
                  {hasBreastSideData ? (
                    <StableResponsiveChart className="min-w-0 h-56 sm:h-72 -ml-2">
                      <ComposedChart data={breastSideData} margin={{ top: 25, right: 18, left: -10, bottom: 0 }} barGap={4} barCategoryGap="30%" style={{ outline: 'none' }}>
                        <CartesianGrid strokeDasharray="3 3" stroke="var(--chart-grid)" />
                        <XAxis dataKey="date" ticks={breastSideAxisTicks} interval={0} tick={{ fontSize: 11, fill: 'var(--chart-tick)' }} axisLine={{ stroke: 'var(--chart-axis)' }} tickLine={false} />
                        <YAxis tick={{ fontSize: 11, fill: 'var(--chart-tick)' }} tickFormatter={(v) => `${v}分`} axisLine={false} tickLine={false} />
                        <Tooltip content={(props) => renderTooltipWithAge(props as unknown as Parameters<typeof renderTooltipWithAge>[0], (items) => (
                          <>
                            {items.map(({ name, value }) => (
                              <p key={name} className="mt-0.5 text-foreground-soft">{name}：{value}分钟</p>
                            ))}
                          </>
                        ))} />
                        <Legend wrapperStyle={{ fontSize: 12 }} />
                        {isDenseRange ? (
                          <>
                            <Line type="monotone" dataKey="左乳" stroke={palette.coral} strokeWidth={2} dot={{ r: 2, fill: palette.coral, strokeWidth: 0 }} activeDot={{ r: 5 }} name="左乳(分钟)" />
                            <Line type="monotone" dataKey="右乳" stroke="#ea580c" strokeWidth={2} dot={{ r: 2, fill: '#ea580c', strokeWidth: 0 }} activeDot={{ r: 5 }} name="右乳(分钟)" />
                          </>
                        ) : (
                          <>
                            <Bar dataKey="左乳" fill={palette.coral} name="左乳(分钟)" radius={[3, 3, 0, 0]} maxBarSize={28}>
                              <LabelList dataKey="左乳" position="top" fill="#de5b3f" fontSize={10} fontWeight={600} formatter={(v: unknown) => (Number(v) > 0 ? String(v) : '')} />
                            </Bar>
                            <Bar dataKey="右乳" fill="#ea580c" name="右乳(分钟)" radius={[3, 3, 0, 0]} maxBarSize={28}>
                              <LabelList dataKey="右乳" position="top" fill="#c2410c" fontSize={10} fontWeight={600} formatter={(v: unknown) => (Number(v) > 0 ? String(v) : '')} />
                            </Bar>
                          </>
                        )}
                      </ComposedChart>
                    </StableResponsiveChart>
                  ) : (
                    <StatsEmptyState
                      icon={Droplets}
                      title="暂无亲喂记录"
                      description="添加母乳亲喂记录后，这里会展示左右侧时长趋势"
                    />
                  )}
                </div>
              </div>

              {/* Medication records - only show if there are records */}
              {medicationRecords.length > 0 && (
                <div className="rounded-card border border-border-strong bg-surface p-3 shadow-card">
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-1.5 text-brand-700">
                      <Pill size={14} />
                      <p className="text-sm font-bold">用药记录</p>
                    </div>
                    <span className="rounded-full bg-surface-sunken px-2 py-0.5 text-[11px] font-bold text-foreground-soft">{medicationRecords.length}条</span>
                  </div>
                  <div className="mt-2 flex flex-wrap gap-1.5">
                    {uniqueMedications.map(name => {
                      const count = medicationRecords.filter(r => r.medicationName === name).length
                      return (
                        <span key={name} className="rounded-full border border-orange-100 bg-orange-50 px-2.5 py-0.5 text-xs font-medium text-brand-700">
                          {name} ×{count}
                        </span>
                      )
                    })}
                  </div>
                  <div className="mt-2 space-y-1.5">
                    {(showAllMedications ? medicationRecords : medicationRecords.slice(0, 5)).map(record => (
                      <div key={record.id} className="flex items-start gap-1.5 text-xs text-foreground-soft">
                        <span className="shrink-0 text-border-strong">•</span>
                        <p className="min-w-0">
                          <span className="font-semibold text-foreground-soft">{record.medicationName}</span>
                          {record.medicationDose && <span className="text-foreground-subtle"> {record.medicationDose}</span>}
                          <span className="text-foreground-subtle"> · {formatRecordedSummaryTime(record.recordedAt)}</span>
                          {record.notes && <span className="text-foreground-subtle">：{record.notes}</span>}
                        </p>
                      </div>
                    ))}
                    {medicationRecords.length > 5 && (
                      <button
                        type="button"
                        onClick={() => setShowAllMedications(prev => !prev)}
                        aria-expanded={showAllMedications}
                        className="inline-flex items-center gap-1 rounded-lg px-2 py-1 text-[11px] font-medium text-brand-600 transition hover:bg-orange-50"
                      >
                        {showAllMedications ? <ChevronUp size={12} /> : <ChevronDown size={12} />}
                        {showAllMedications ? '收起' : `展开全部 ${medicationRecords.length} 条记录`}
                      </button>
                    )}
                  </div>
                </div>
              )}

              {/* WHO Growth Curves */}
              <div className="grid gap-2.5 xl:grid-cols-2">
                {/* WHO Growth Curve - Weight */}
                {stats.babyBirthDate && (stats.babyGender === 'MALE' || stats.babyGender === 'FEMALE') && (() => {
                  const gender = stats.babyGender
                  const birthStartMs = getBeijingDateStartMs(getBeijingDateStr(stats.babyBirthDate!))

                  // Convert weight records to age-in-months data points (0-24m WHO reference)
                  const allWeightAgeData = (stats.weightTrend || []).map(p => {
                    const recordDate = new Date(p.recordedAt)
                    const ageMonths = (recordDate.getTime() - birthStartMs) / (DAY_MS * 30.4375)
                    return {
                      ageMonths: Number(ageMonths.toFixed(2)),
                      value: p.weight,
                      date: p.date,
                    }
                  }).filter(p => p.ageMonths >= 0)
                  const weightAgeData = allWeightAgeData.filter(p => p.ageMonths <= 24)
                  const hasOver24mWeight = allWeightAgeData.length > weightAgeData.length

                  if (weightAgeData.length === 0) return null

                  const minMonth = Math.max(0, Math.floor(Math.min(...weightAgeData.map(p => p.ageMonths))) - 1)
                  const maxMonth = Math.min(24, Math.ceil(Math.max(...weightAgeData.map(p => p.ageMonths))) + 1)
                  const whoCurve = generateWHOCurve(gender, 'weight', minMonth, maxMonth)

                  // Merge WHO curve and baby data without duplicate ageMonths collisions
                  const byAge = new Map<number, {
                    ageMonths: number; label: string; rawDate?: string;
                    P3: number; P15: number; P50: number; P85: number; P97: number;
                    outerBand: [number, number]; innerBand: [number, number];
                    宝宝体重: number | undefined;
                  }>()
                  whoCurve.forEach(who => {
                    byAge.set(who.ageMonths, {
                      ageMonths: who.ageMonths, label: who.label,
                      P3: who.P3, P15: who.P15, P50: who.P50, P85: who.P85, P97: who.P97,
                      outerBand: [who.P3, who.P97], innerBand: [who.P15, who.P85],
                      宝宝体重: undefined,
                    })
                  })
                  weightAgeData.forEach(p => {
                    const existing = byAge.get(p.ageMonths)
                    if (existing) {
                      existing.宝宝体重 = p.value
                      existing.rawDate = p.date
                    } else {
                      byAge.set(p.ageMonths, {
                        ageMonths: p.ageMonths, label: `${p.ageMonths.toFixed(1)}月龄`, rawDate: p.date,
                        P3: 0, P15: 0, P50: 0, P85: 0, P97: 0,
                        outerBand: [0, 0], innerBand: [0, 0],
                        宝宝体重: p.value,
                      })
                    }
                  })
                  const mergedData = Array.from(byAge.values())

                  // Sort and interpolate WHO values for baby data points
                  mergedData.sort((a, b) => a.ageMonths - b.ageMonths)

                  // Re-interpolate WHO values for all points to ensure smooth areas
                  const whoFull = generateWHOCurve(gender, 'weight', minMonth, maxMonth)
                  mergedData.forEach(point => {
                    // Find surrounding WHO points for interpolation
                    const lower = whoFull.filter(w => w.ageMonths <= point.ageMonths).pop()
                    const upper = whoFull.find(w => w.ageMonths >= point.ageMonths)
                    if (lower && upper && lower.ageMonths !== upper.ageMonths) {
                      const t = (point.ageMonths - lower.ageMonths) / (upper.ageMonths - lower.ageMonths)
                      point.P3 = Number((lower.P3 + t * (upper.P3 - lower.P3)).toFixed(2))
                      point.P15 = Number((lower.P15 + t * (upper.P15 - lower.P15)).toFixed(2))
                      point.P50 = Number((lower.P50 + t * (upper.P50 - lower.P50)).toFixed(2))
                      point.P85 = Number((lower.P85 + t * (upper.P85 - lower.P85)).toFixed(2))
                      point.P97 = Number((lower.P97 + t * (upper.P97 - lower.P97)).toFixed(2))
                    } else if (lower) {
                      point.P3 = lower.P3; point.P15 = lower.P15; point.P50 = lower.P50
                      point.P85 = lower.P85; point.P97 = lower.P97
                    }
                    point.outerBand = [point.P3, point.P97]
                    point.innerBand = [point.P15, point.P85]
                  })

                  const weightBabyIndices = mergedData
                    .map((d, i) => d.宝宝体重 !== undefined ? i : -1)
                    .filter(i => i >= 0)

                  const genderLabel = gender === 'FEMALE' ? '女' : '男'

                  return (
                    <div className="min-w-0 rounded-card border border-border-strong bg-surface p-3 shadow-card">
                      <div className="mb-3">
                        <p className="flex items-center gap-1.5 text-sm font-semibold text-foreground"><Scale size={15} className="text-sage-700" aria-hidden="true" />体重-月龄 WHO 成长曲线（{genderLabel}）</p>
                        <p className="mt-1 text-xs text-sage-700">宝宝 0–24 月龄体重与 WHO 标准百分位（P3–P97）对比{hasOver24mWeight ? '（超过 24 月龄记录未纳入）' : ''}</p>
                      </div>
                      <StableResponsiveChart className="min-w-0 h-64 sm:h-80 -ml-2">
                        <ComposedChart data={mergedData} margin={{ top: 10, right: 15, left: -5, bottom: 0 }} style={{ outline: 'none' }}>
                          <defs>
                            <linearGradient id="whoWeightOuter" x1="0" y1="0" x2="0" y2="1">
                              <stop offset="0%" stopColor="#6b9a7c" stopOpacity={0.08} />
                              <stop offset="100%" stopColor="#6b9a7c" stopOpacity={0.03} />
                            </linearGradient>
                            <linearGradient id="whoWeightInner" x1="0" y1="0" x2="0" y2="1">
                              <stop offset="0%" stopColor="#6b9a7c" stopOpacity={0.18} />
                              <stop offset="100%" stopColor="#6b9a7c" stopOpacity={0.08} />
                            </linearGradient>
                          </defs>
                          <CartesianGrid strokeDasharray="3 3" stroke="var(--chart-grid)" />
                          <XAxis
                            dataKey="ageMonths"
                            type="number"
                            domain={[minMonth, maxMonth]}
                            tick={{ fontSize: 11, fill: 'var(--chart-tick)' }}
                            tickFormatter={(v) => `${v}月`}
                            axisLine={{ stroke: 'var(--chart-axis)' }}
                            tickLine={{ stroke: 'var(--chart-axis)' }}
                          />
                          <YAxis
                            tick={{ fontSize: 11, fill: 'var(--chart-tick)' }}
                            tickFormatter={(v) => `${v}kg`}
                            axisLine={{ stroke: 'var(--chart-axis)' }}
                            tickLine={{ stroke: 'var(--chart-axis)' }}
                          />
                          <Tooltip
                            content={({ active, payload }) => {
                              if (!active || !payload?.length) return null
                              const data = payload[0]?.payload
                              if (!data) return null
                              const ageMonths = data.ageMonths as number
                              const months = Math.floor(ageMonths)
                              const days = Math.round((ageMonths - months) * 30.4375)
                              const ageDisplay = months > 0 ? `${months}月${days}天` : `${Math.round(ageMonths * 30.4375)}天`
                              return (
                                <div className="rounded-lg border border-[color:var(--chart-tooltip-border)] bg-[color:var(--chart-tooltip-bg)] px-3 py-2 text-xs shadow-md">
                                  <p className="mb-1 font-medium text-foreground-soft">{data.label || `${ageMonths.toFixed(1)}月龄`}<span className="ml-1.5 font-normal text-foreground-subtle">({ageDisplay})</span></p>
                                  {data.宝宝体重 !== undefined && (
                                    <p className="text-sage-600 font-bold">宝宝: {data.宝宝体重} kg</p>
                                  )}
                                  <div className="mt-1 space-y-0.5 text-foreground-muted">
                                    <p>P97: {data.P97}kg</p>
                                    <p>P85: {data.P85}kg</p>
                                    <p className="font-medium text-sage-600">P50: {data.P50}kg（中位数）</p>
                                    <p>P15: {data.P15}kg</p>
                                    <p>P3: {data.P3}kg</p>
                                  </div>
                                </div>
                              )
                            }}
                          />
                          {/* WHO percentile ranged bands (P3-P97 outer, P15-P85 inner) without opaque masks */}
                          <Area type="monotone" dataKey="outerBand" stroke="none" fill="url(#whoWeightOuter)" connectNulls isAnimationActive={false} />
                          <Area type="monotone" dataKey="innerBand" stroke="none" fill="url(#whoWeightInner)" connectNulls isAnimationActive={false} />
                          {/* WHO percentile lines */}
                          <Line type="monotone" dataKey="P3" stroke="#c8ded0" strokeWidth={1} strokeDasharray="4 3" dot={false} connectNulls />
                          <Line type="monotone" dataKey="P15" stroke="#86b096" strokeWidth={1} strokeDasharray="4 3" dot={false} connectNulls />
                          <Line type="monotone" dataKey="P50" stroke="#6b9a7c" strokeWidth={1.5} strokeDasharray="6 3" dot={false} connectNulls />
                          <Line type="monotone" dataKey="P85" stroke="#86b096" strokeWidth={1} strokeDasharray="4 3" dot={false} connectNulls />
                          <Line type="monotone" dataKey="P97" stroke="#c8ded0" strokeWidth={1} strokeDasharray="4 3" dot={false} connectNulls />
                          {/* Baby's actual data */}
                          <Line
                            type="monotone"
                            dataKey="宝宝体重"
                            stroke={palette.sage}
                            strokeWidth={2.5}
                            dot={{ fill: palette.sage, r: 5, strokeWidth: 2, stroke: 'var(--chart-mask)' }}
                            activeDot={{ r: 7 }}
                            connectNulls
                          >
                            <LabelList
                              dataKey="宝宝体重"
                              content={makeWHOSparseLabel('宝宝体重', palette.sage, 'kg', weightBabyIndices)}
                            />
                          </Line>
                        </ComposedChart>
                      </StableResponsiveChart>
                      {/* Legend */}
                      <div className="mt-2 flex flex-wrap items-center justify-center gap-x-4 gap-y-1 text-[11px] text-foreground-muted">
                        <span className="flex items-center gap-1"><span className="inline-block h-2.5 w-2.5 rounded-full" style={{ backgroundColor: palette.sage }} />宝宝实际</span>
                        <span className="flex items-center gap-1"><span className="inline-block h-0.5 w-4 border-t-2 border-dashed" style={{ borderColor: '#6b9a7c' }} />P50 中位数</span>
                        <span className="flex items-center gap-1"><span className="inline-block h-3 w-4 rounded" style={{ backgroundColor: 'rgba(107,154,124,0.15)' }} />P15–P85</span>
                        <span className="flex items-center gap-1"><span className="inline-block h-3 w-4 rounded" style={{ backgroundColor: 'rgba(107,154,124,0.06)' }} />P3–P97</span>
                      </div>
                    </div>
                  )
                })()}

                {/* WHO Growth Curve - Height */}
                {stats.babyBirthDate && (stats.babyGender === 'MALE' || stats.babyGender === 'FEMALE') && (() => {
                  const gender = stats.babyGender
                  const birthStartMs = getBeijingDateStartMs(getBeijingDateStr(stats.babyBirthDate!))

                  const allHeightAgeData = (stats.heightTrend || []).map(p => {
                    const recordDate = new Date(p.recordedAt)
                    const ageMonths = (recordDate.getTime() - birthStartMs) / (DAY_MS * 30.4375)
                    return {
                      ageMonths: Number(ageMonths.toFixed(2)),
                      value: p.height,
                      date: p.date,
                    }
                  }).filter(p => p.ageMonths >= 0)
                  const heightAgeData = allHeightAgeData.filter(p => p.ageMonths <= 24)
                  const hasOver24mHeight = allHeightAgeData.length > heightAgeData.length

                  if (heightAgeData.length === 0) return null

                  const minMonth = Math.max(0, Math.floor(Math.min(...heightAgeData.map(p => p.ageMonths))) - 1)
                  const maxMonth = Math.min(24, Math.ceil(Math.max(...heightAgeData.map(p => p.ageMonths))) + 1)
                  const whoCurve = generateWHOCurve(gender, 'height', minMonth, maxMonth)

                  const byAge = new Map<number, {
                    ageMonths: number; label: string; rawDate?: string;
                    P3: number; P15: number; P50: number; P85: number; P97: number;
                    outerBand: [number, number]; innerBand: [number, number];
                    宝宝身高: number | undefined;
                  }>()
                  whoCurve.forEach(who => {
                    byAge.set(who.ageMonths, {
                      ageMonths: who.ageMonths, label: who.label,
                      P3: who.P3, P15: who.P15, P50: who.P50, P85: who.P85, P97: who.P97,
                      outerBand: [who.P3, who.P97], innerBand: [who.P15, who.P85],
                      宝宝身高: undefined,
                    })
                  })
                  heightAgeData.forEach(p => {
                    const existing = byAge.get(p.ageMonths)
                    if (existing) {
                      existing.宝宝身高 = p.value
                      existing.rawDate = p.date
                    } else {
                      byAge.set(p.ageMonths, {
                        ageMonths: p.ageMonths, label: `${p.ageMonths.toFixed(1)}月龄`, rawDate: p.date,
                        P3: 0, P15: 0, P50: 0, P85: 0, P97: 0,
                        outerBand: [0, 0], innerBand: [0, 0],
                        宝宝身高: p.value,
                      })
                    }
                  })
                  const mergedData = Array.from(byAge.values())

                  mergedData.sort((a, b) => a.ageMonths - b.ageMonths)

                  const whoFull = generateWHOCurve(gender, 'height', minMonth, maxMonth)
                  mergedData.forEach(point => {
                    const lower = whoFull.filter(w => w.ageMonths <= point.ageMonths).pop()
                    const upper = whoFull.find(w => w.ageMonths >= point.ageMonths)
                    if (lower && upper && lower.ageMonths !== upper.ageMonths) {
                      const t = (point.ageMonths - lower.ageMonths) / (upper.ageMonths - lower.ageMonths)
                      point.P3 = Number((lower.P3 + t * (upper.P3 - lower.P3)).toFixed(2))
                      point.P15 = Number((lower.P15 + t * (upper.P15 - lower.P15)).toFixed(2))
                      point.P50 = Number((lower.P50 + t * (upper.P50 - lower.P50)).toFixed(2))
                      point.P85 = Number((lower.P85 + t * (upper.P85 - lower.P85)).toFixed(2))
                      point.P97 = Number((lower.P97 + t * (upper.P97 - lower.P97)).toFixed(2))
                    } else if (lower) {
                      point.P3 = lower.P3; point.P15 = lower.P15; point.P50 = lower.P50
                      point.P85 = lower.P85; point.P97 = lower.P97
                    }
                    point.outerBand = [point.P3, point.P97]
                    point.innerBand = [point.P15, point.P85]
                  })

                  const heightBabyIndices = mergedData
                    .map((d, i) => d.宝宝身高 !== undefined ? i : -1)
                    .filter(i => i >= 0)

                  const genderLabel = gender === 'FEMALE' ? '女' : '男'

                  return (
                    <div className="min-w-0 rounded-card border border-border-strong bg-surface p-3 shadow-card">
                      <div className="mb-3">
                        <p className="flex items-center gap-1.5 text-sm font-semibold text-foreground"><Ruler size={15} className="text-brand-700" aria-hidden="true" />身高-月龄 WHO 成长曲线（{genderLabel}）</p>
                        <p className="mt-1 text-xs text-foreground-muted">宝宝 0–24 月龄身高与 WHO 标准百分位（P3–P97）对比{hasOver24mHeight ? '（超过 24 月龄记录未纳入）' : ''}</p>
                      </div>
                      <StableResponsiveChart className="min-w-0 h-64 sm:h-80 -ml-2">
                        <ComposedChart data={mergedData} margin={{ top: 10, right: 15, left: -5, bottom: 0 }} style={{ outline: 'none' }}>
                          <defs>
                            <linearGradient id="whoHeightOuter" x1="0" y1="0" x2="0" y2="1">
                              <stop offset="0%" stopColor="#c08552" stopOpacity={0.08} />
                              <stop offset="100%" stopColor="#c08552" stopOpacity={0.03} />
                            </linearGradient>
                            <linearGradient id="whoHeightInner" x1="0" y1="0" x2="0" y2="1">
                              <stop offset="0%" stopColor="#c08552" stopOpacity={0.18} />
                              <stop offset="100%" stopColor="#c08552" stopOpacity={0.08} />
                            </linearGradient>
                          </defs>
                          <CartesianGrid strokeDasharray="3 3" stroke="var(--chart-grid)" />
                          <XAxis
                            dataKey="ageMonths"
                            type="number"
                            domain={[minMonth, maxMonth]}
                            tick={{ fontSize: 11, fill: 'var(--chart-tick)' }}
                            tickFormatter={(v) => `${v}月`}
                            axisLine={{ stroke: 'var(--chart-axis)' }}
                            tickLine={{ stroke: 'var(--chart-axis)' }}
                          />
                          <YAxis
                            tick={{ fontSize: 11, fill: 'var(--chart-tick)' }}
                            tickFormatter={(v) => `${v}cm`}
                            axisLine={{ stroke: 'var(--chart-axis)' }}
                            tickLine={{ stroke: 'var(--chart-axis)' }}
                          />
                          <Tooltip
                            content={({ active, payload }) => {
                              if (!active || !payload?.length) return null
                              const data = payload[0]?.payload
                              if (!data) return null
                              const ageMonths = data.ageMonths as number
                              const months = Math.floor(ageMonths)
                              const days = Math.round((ageMonths - months) * 30.4375)
                              const ageDisplay = months > 0 ? `${months}月${days}天` : `${Math.round(ageMonths * 30.4375)}天`
                              return (
                                <div className="rounded-lg border border-[color:var(--chart-tooltip-border)] bg-[color:var(--chart-tooltip-bg)] px-3 py-2 text-xs shadow-md">
                                  <p className="mb-1 font-medium text-foreground-soft">{data.label || `${ageMonths.toFixed(1)}月龄`}<span className="ml-1.5 font-normal text-foreground-subtle">({ageDisplay})</span></p>
                                  {data.宝宝身高 !== undefined && (
                                    <p className="text-clay-600 font-bold">宝宝: {data.宝宝身高} cm</p>
                                  )}
                                  <div className="mt-1 space-y-0.5 text-foreground-muted">
                                    <p>P97: {data.P97}cm</p>
                                    <p>P85: {data.P85}cm</p>
                                    <p className="font-medium text-plum-600">P50: {data.P50}cm（中位数）</p>
                                    <p>P15: {data.P15}cm</p>
                                    <p>P3: {data.P3}cm</p>
                                  </div>
                                </div>
                              )
                            }}
                          />
                          <Area type="monotone" dataKey="outerBand" stroke="none" fill="url(#whoHeightOuter)" connectNulls isAnimationActive={false} />
                          <Area type="monotone" dataKey="innerBand" stroke="none" fill="url(#whoHeightInner)" connectNulls isAnimationActive={false} />
                          <Line type="monotone" dataKey="P3" stroke="#ecd0b4" strokeWidth={1} strokeDasharray="4 3" dot={false} connectNulls />
                          <Line type="monotone" dataKey="P15" stroke="#dcb18c" strokeWidth={1} strokeDasharray="4 3" dot={false} connectNulls />
                          <Line type="monotone" dataKey="P50" stroke="#c08552" strokeWidth={1.5} strokeDasharray="6 3" dot={false} connectNulls />
                          <Line type="monotone" dataKey="P85" stroke="#dcb18c" strokeWidth={1} strokeDasharray="4 3" dot={false} connectNulls />
                          <Line type="monotone" dataKey="P97" stroke="#ecd0b4" strokeWidth={1} strokeDasharray="4 3" dot={false} connectNulls />
                          <Line
                            type="monotone"
                            dataKey="宝宝身高"
                            stroke={palette.clay}
                            strokeWidth={2.5}
                            dot={{ fill: palette.clay, r: 5, strokeWidth: 2, stroke: 'var(--chart-mask)' }}
                            activeDot={{ r: 7 }}
                            connectNulls
                          >
                            <LabelList
                              dataKey="宝宝身高"
                              content={makeWHOSparseLabel('宝宝身高', palette.clay, 'cm', heightBabyIndices)}
                            />
                          </Line>
                        </ComposedChart>
                      </StableResponsiveChart>
                      <div className="mt-2 flex flex-wrap items-center justify-center gap-x-4 gap-y-1 text-[11px] text-foreground-muted">
                        <span className="flex items-center gap-1"><span className="inline-block h-2.5 w-2.5 rounded-full" style={{ backgroundColor: palette.clay }} />宝宝实际</span>
                        <span className="flex items-center gap-1"><span className="inline-block h-0.5 w-4 border-t-2 border-dashed" style={{ borderColor: '#c08552' }} />P50 中位数</span>
                        <span className="flex items-center gap-1"><span className="inline-block h-3 w-4 rounded" style={{ backgroundColor: 'rgba(192,133,82,0.15)' }} />P15–P85</span>
                        <span className="flex items-center gap-1"><span className="inline-block h-3 w-4 rounded" style={{ backgroundColor: 'rgba(192,133,82,0.06)' }} />P3–P97</span>
                      </div>
                    </div>
                  )
                })()}
              </div>

              {recentVaccineCard}
            </div>
          )}
        </>
      )}

    </div>
  )
}
