'use client'

import { useEffect, useMemo, useRef, useState } from 'react'
import { Moon } from 'lucide-react'
import { formatBeijingTime } from '@/lib/time'
import {
  MIDNIGHT_OFFSET_MINUTES,
  buildNightSleepBars,
  computeNightSleepWindow,
  formatNightDateLabel,
  formatNightSplitText,
  formatSleepDuration,
  offsetToClockText,
  summarizeNightSleep,
  type NightSleepBarPhase,
  type NightSleepEntry,
} from '@/lib/sleep-trend'

const NIGHT_VISIBLE_ROWS = 7
const NIGHT_ROW_GAP_PX = 2

/** 0 点前 / 0 点后 与主题色一一对应，深色模式随 --night-sleep-* 一起切换。 */
const PHASE_BAR_COLOR: Record<NightSleepBarPhase, string> = {
  before: 'var(--night-sleep-before)',
  after: 'var(--night-sleep-after)',
}

const PHASE_CHIP_TEXT: Record<NightSleepBarPhase, string> = {
  before: 'text-plum-700',
  after: 'text-plum-500',
}

interface NightSleepTrendCardProps {
  entries: NightSleepEntry[]
  selectedDate?: string | null
  onSelectDate?: (date: string | null) => void
  hasDaytimeSleep?: boolean
}

function SplitDot({ phase }: { phase: NightSleepBarPhase }) {
  return (
    <span
      aria-hidden="true"
      className="h-1.5 w-1.5 shrink-0 rounded-full"
      style={{ backgroundColor: PHASE_BAR_COLOR[phase] }}
    />
  )
}

function StatItem({ label, value, title }: { label: string; value: string; title?: string }) {
  return (
    <span className="flex items-baseline gap-1 whitespace-nowrap" title={title}>
      <span className="text-[10px] text-plum-600">{label}</span>
      <span className="text-[11px] font-semibold tabular-nums text-plum-800">{value}</span>
    </span>
  )
}

/** 行内 0 点拆分：常驻可见，色点与进度条一一对应。 */
function NightSplitInline({ entry }: { entry: NightSleepEntry }) {
  const before = entry.beforeMidnightMinutes
  const after = entry.afterMidnightMinutes

  if (before <= 0 && after <= 0) {
    return null
  }

  return (
    <span className="flex shrink-0 items-center gap-1.5 text-[9px] leading-none tabular-nums sm:text-[10px]">
      {before > 0 ? (
        <span className="flex items-center gap-0.5">
          <SplitDot phase="before" />
          <span className="text-foreground-muted">前</span>
          <span className={'font-semibold ' + PHASE_CHIP_TEXT.before}>{formatSleepDuration(before)}</span>
        </span>
      ) : null}
      {after > 0 ? (
        <span className="flex items-center gap-0.5">
          <SplitDot phase="after" />
          <span className="text-foreground-muted">后</span>
          <span className={'font-semibold ' + PHASE_CHIP_TEXT.after}>{formatSleepDuration(after)}</span>
        </span>
      ) : null}
    </span>
  )
}

function NightRowTrack({
  entry,
  windowStart,
  windowSpan,
}: {
  entry: NightSleepEntry
  windowStart: number
  windowSpan: number
}) {
  const bars = buildNightSleepBars(entry)
  const toPercent = (offset: number) => ((offset - windowStart) / windowSpan) * 100

  return (
    <div
      className="relative h-2.5 overflow-hidden rounded-full sm:h-3"
      style={{ backgroundColor: 'var(--night-sleep-track)' }}
    >
      {bars.map((bar, index) => {
        const left = Math.max(0, toPercent(bar.startOffsetMinutes))
        const right = Math.min(100, toPercent(bar.endOffsetMinutes))
        if (right <= left) {
          return null
        }

        return (
          <span
            key={bar.segmentId + '-' + bar.phase + '-' + index}
            className="absolute inset-y-0"
            style={{
              left: left + '%',
              width: Math.max(0.6, right - left) + '%',
              backgroundColor: PHASE_BAR_COLOR[bar.phase],
            }}
          />
        )
      })}
      <span
        aria-hidden="true"
        className="absolute inset-y-0 w-px"
        style={{
          left: toPercent(MIDNIGHT_OFFSET_MINUTES) + '%',
          backgroundColor: 'var(--night-sleep-midnight)',
        }}
      />
    </div>
  )
}

export default function NightSleepTrendCard({
  entries,
  selectedDate = null,
  onSelectDate,
  hasDaytimeSleep = false,
}: NightSleepTrendCardProps) {
  const [expandedNight, setExpandedNight] = useState<string | null>(null)
  const listRef = useRef<HTMLDivElement | null>(null)
  const [listMaxHeight, setListMaxHeight] = useState<number | null>(null)
  const timeline = useMemo(() => computeNightSleepWindow(entries), [entries])
  const summary = useMemo(() => summarizeNightSleep(entries), [entries])
  const windowSpan = timeline.endOffsetMinutes - timeline.startOffsetMinutes
  const toPercent = (offset: number) => ((offset - timeline.startOffsetMinutes) / windowSpan) * 100

  const sortedEntries = useMemo(
    () => [...entries].sort((a, b) => b.nightDate.localeCompare(a.nightDate)),
    [entries],
  )

  useEffect(() => {
    const node = listRef.current
    if (!node || sortedEntries.length <= NIGHT_VISIBLE_ROWS) {
      setListMaxHeight(null)
      return
    }
    const measure = () => {
      const rows = Array.from(node.querySelectorAll<HTMLElement>('button')).slice(0, NIGHT_VISIBLE_ROWS)
      if (rows.length === 0) return
      const total = rows.reduce((sum, row) => sum + row.getBoundingClientRect().height, 0)
        + NIGHT_ROW_GAP_PX * (rows.length - 1)
      setListMaxHeight(Math.round(total))
    }
    measure()
    window.addEventListener('resize', measure)
    return () => window.removeEventListener('resize', measure)
  }, [sortedEntries])

  useEffect(() => {
    if (!selectedDate || !listRef.current) return
    const target = listRef.current.querySelector<HTMLElement>(`[data-night-row="${selectedDate}"]`)
    if (target) {
      target.scrollIntoView({ block: 'nearest', behavior: 'smooth' })
    }
  }, [selectedDate])

  const ongoingCount = entries.filter((entry) => entry.isOngoing).length
  // 7 晚以内整块展示，不出现滚动条；超出时按实测行高截到 7 行，行高随字号/换行自适应。
  const scrollable = sortedEntries.length > NIGHT_VISIBLE_ROWS
  const enoughNights = summary.completedCount >= 3
  const bedtimeLabel = enoughNights && summary.averageBedtime
    ? summary.averageWakeTime
      ? summary.averageBedtime + '→' + summary.averageWakeTime
      : summary.averageBedtime + '→'
    : '—'
  // 一周累计时长没有决策价值，改为展示单晚看不出来的质量指标。
  const wakeLabel =
    !enoughNights
      ? '—'
      : summary.totalWakeCount === 0
        ? '无间隔'
        : (Number.isInteger(summary.averageWakeCount)
            ? String(summary.averageWakeCount)
            : summary.averageWakeCount.toFixed(1)) + ' 次/晚'
  const wakeTitle =
    summary.completedCount > 0
      ? '共 ' + summary.totalWakeCount + ' 次记录间隔，最多一晚 ' + summary.maxWakeCount + ' 次'
      : undefined

  return (
    <div className="min-w-0 rounded-card border border-orange-100/90 bg-surface p-3 shadow-card sm:p-3.5">
      <div className="flex items-center gap-1.5">
        <Moon size={14} className="shrink-0 text-plum-600" aria-hidden="true" />
        <p className="text-sm font-semibold text-foreground">夜睡分布</p>
        <p className="hidden text-[11px] text-plum-700 sm:ml-1 sm:block">按入睡夜晚统计，竖线为 00:00</p>
      </div>

      {sortedEntries.length === 0 ? (
        <p className="mt-2 rounded-lg bg-plum-50 px-2.5 py-1.5 text-xs text-plum-700">
          {hasDaytimeSleep
            ? '所选周期内仅有白天小睡，暂无夜间睡眠记录'
            : '所选周期内暂无睡眠记录'}
        </p>
      ) : (
        <>
          <p className="mt-1 text-xs text-foreground-muted">
            按入睡夜晚统计，{summary.completedCount} 晚有已结束记录。记录间隔不等于实际夜醒。
            {!enoughNights && '不足 3 晚，暂不算平均值。'}
          </p>
          <div className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1">
            <StatItem
              label="平均/晚"
              value={enoughNights ? formatSleepDuration(summary.averageTotalMinutes) : '—'}
            />
            <StatItem label="夜醒" value={wakeLabel} title={wakeTitle} />
            <StatItem
              label="最长连续"
              value={
                summary.longestStretchMinutes > 0
                  ? formatSleepDuration(summary.longestStretchMinutes)
                  : '—'
              }
              title="已记录的最长单段时长"
            />
            <span className="flex items-baseline gap-1 whitespace-nowrap" title="平均入睡与醒来时间，± 为入睡时间的浮动幅度">
              <span className="text-[10px] text-plum-600">作息</span>
              <span className="text-[11px] font-semibold tabular-nums text-plum-800">{bedtimeLabel}</span>
              {enoughNights && summary.bedtimeSpreadMinutes > 0 ? (
                <span className="text-[9px] tabular-nums text-foreground-muted">
                  ±{summary.bedtimeSpreadMinutes}分
                </span>
              ) : null}
            </span>
            {ongoingCount > 0 ? (
              <span className="rounded-full bg-plum-100 px-1.5 text-[10px] font-medium text-plum-700">
                {ongoingCount} 晚进行中
              </span>
            ) : null}
          </div>

          <div className="relative mt-1.5 h-3.5 text-[9px] text-foreground-subtle sm:text-[10px]">
            {timeline.ticks.map((tick, index) => {
              const left = Math.min(100, Math.max(0, toPercent(tick)))
              const midnight = tick === MIDNIGHT_OFFSET_MINUTES
              const hideOnMobile = index % 2 === 1 && index !== timeline.ticks.length - 1
              const classes = [
                'absolute top-0 whitespace-nowrap tabular-nums',
                midnight ? 'font-semibold text-plum-600' : '',
                hideOnMobile ? 'hidden sm:inline' : '',
              ].join(' ')

              return (
                <span
                  key={tick}
                  className={classes}
                  style={{
                    left: left + '%',
                    transform: left < 2 ? 'none' : left > 98 ? 'translateX(-100%)' : 'translateX(-50%)',
                  }}
                >
                  {offsetToClockText(tick)}
                </span>
              )
            })}
          </div>

          <div
            ref={listRef}
            className={'space-y-0.5 pr-0.5 ' + (scrollable ? 'thin-scroll-region overflow-y-auto' : '')}
            style={listMaxHeight ? { maxHeight: listMaxHeight } : undefined}
            tabIndex={scrollable ? 0 : undefined}
            role={scrollable ? 'region' : undefined}
            aria-label={
              scrollable
                ? '夜睡分布，共 ' + sortedEntries.length + ' 晚，可滚动查看，首屏显示 ' + NIGHT_VISIBLE_ROWS + ' 晚'
                : undefined
            }
          >
            {sortedEntries.map((entry) => {
              const highlighted = selectedDate === entry.nightDate
              const isExpanded = expandedNight === entry.nightDate
              const nightLabel = formatNightDateLabel(entry.nightDate)
              const times =
                formatBeijingTime(entry.bedtime) +
                '→' +
                (entry.wakeTime ? formatBeijingTime(entry.wakeTime) : '睡眠中')
              const wakeText = entry.segmentCount > 1 ? '间隔' + (entry.segmentCount - 1) : null
              const rowClasses = [
                'rounded-lg transition-colors',
                highlighted ? 'bg-plum-50' : 'hover:bg-plum-50/60',
              ].join(' ')
              const ariaLabel = [
                nightLabel + ' 晚',
                times,
                '共 ' + formatSleepDuration(entry.totalMinutes),
                '0 点前 ' + formatSleepDuration(entry.beforeMidnightMinutes),
                '0 点后 ' + formatSleepDuration(entry.afterMidnightMinutes),
                wakeText ? wakeText + '次' : '',
                '点击查看分段明细',
              ]
                .filter(Boolean)
                .join('，')

              return (
                <div key={entry.nightDate} data-night-row={entry.nightDate} className={rowClasses}>
                  <button
                    type="button"
                    onClick={() => {
                      if (isExpanded) {
                        setExpandedNight(null)
                        if (highlighted) onSelectDate?.(null)
                      } else {
                        setExpandedNight(entry.nightDate)
                        onSelectDate?.(entry.nightDate)
                      }
                    }}
                    aria-expanded={isExpanded}
                    title={formatNightSplitText(entry)}
                    aria-label={ariaLabel}
                    className="block w-full rounded-lg px-1.5 py-1 text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-plum-500 focus-visible:ring-offset-2"
                  >
                    <div className="flex flex-wrap items-baseline gap-x-1.5 gap-y-0.5">
                      <span className="shrink-0 text-[11px] font-semibold text-foreground sm:text-xs">
                        {nightLabel} 晚
                      </span>
                      <span className="shrink-0 text-[9px] tabular-nums text-foreground-muted sm:text-[10px]">
                        {times}
                      </span>
                      {wakeText ? (
                        <span className="shrink-0 text-[9px] text-plum-600">{wakeText}</span>
                      ) : null}
                      {entry.isOngoing ? (
                        <span className="shrink-0 text-[9px] text-plum-600">进行中</span>
                      ) : null}
                      <span className="ml-auto flex shrink-0 items-center gap-1.5">
                        <NightSplitInline entry={entry} />
                        <span className="text-[11px] font-bold tabular-nums text-foreground sm:text-xs">
                          {formatSleepDuration(entry.totalMinutes)}
                        </span>
                      </span>
                    </div>
                    <div className="mt-1">
                      <NightRowTrack
                        entry={entry}
                        windowStart={timeline.startOffsetMinutes}
                        windowSpan={windowSpan}
                      />
                    </div>
                  </button>

                  {isExpanded ? (
                    <div className="mb-1 ml-1.5 border-l border-plum-200 pl-2">
                      <p className="text-[10px] tabular-nums text-plum-700">
                        {formatNightSplitText(entry)}
                        {entry.wakeGapMinutes > 0
                          ? ' · 记录间隔合计 ' + formatSleepDuration(entry.wakeGapMinutes)
                          : ''}
                      </p>
                      <ul className="mt-0.5 space-y-0.5">
                        {entry.segments.map((segment) => {
                          const multi = entry.segmentCount > 1
                          if (!multi && !segment.quality && !segment.notes) {
                            return null
                          }

                          return (
                            <li
                              key={segment.id}
                              className="flex flex-wrap items-center gap-x-1.5 text-[10px] text-foreground-muted"
                            >
                              {multi ? (
                                <>
                                  <span className="tabular-nums text-foreground-soft">
                                    {formatBeijingTime(segment.startTime)}→
                                    {segment.endTime ? formatBeijingTime(segment.endTime) : '进行中'}
                                  </span>
                                  <span className="tabular-nums">
                                    {formatSleepDuration(segment.durationMinutes)}
                                  </span>
                                  {segment.beforeMidnightMinutes > 0 ? (
                                    <span className="tabular-nums">
                                      前 {formatSleepDuration(segment.beforeMidnightMinutes)}
                                    </span>
                                  ) : null}
                                  {segment.afterMidnightMinutes > 0 ? (
                                    <span className="tabular-nums">
                                      后 {formatSleepDuration(segment.afterMidnightMinutes)}
                                    </span>
                                  ) : null}
                                </>
                              ) : null}
                              {segment.quality ? <span className="text-plum-700">{segment.quality}</span> : null}
                              {segment.notes ? <span className="min-w-0 truncate">备注：{segment.notes}</span> : null}
                            </li>
                          )
                        })}
                      </ul>
                    </div>
                  ) : null}
                </div>
              )
            })}
          </div>
          {scrollable ? (
            <p className="mt-1.5 text-center text-[10px] text-foreground-subtle">
              共 {sortedEntries.length} 晚 · 上下滑动查看更多
            </p>
          ) : null}
        </>
      )}
    </div>
  )
}
