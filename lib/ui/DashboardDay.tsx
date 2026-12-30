import { useEffect, useState, type ReactNode } from 'react'
import { Action, Box, Feedback, Icon, Label } from '@platform/ui'
import { getBeijingTodayStr, getBeijingTimeStr } from '../beijing-date'
import { fetchDashboard, type DashboardDay } from '../dashboard'
import type { RequestJson } from '../family-client'
import type { ActiveOngoingSleep } from '../sleep-trend'
import { formatDurationChinese } from '../time'
import { DailyOverview } from './DailyOverview'

interface Props {
  babyId: string
  request: RequestJson
  initial?: DashboardDay | null
  children?: ReactNode | ((day: DashboardDay) => ReactNode)
  header?: ReactNode
  onWake?: (sleep: ActiveOngoingSleep) => void
  recordsLink?: ReactNode
  memoLink?: ReactNode
  recordIcon?: (type: string) => ReactNode
}

export function RecentMemos({ memos, link }: { memos: DashboardDay['memos']; link?: ReactNode }) {
  if (!memos.length) return null
  return (
    <Box className="bf-card bf-memos">
      <Box className="bf-row bf-memo-heading"><Icon name="ClipboardList" size={14} /><Label className="bf-grow">近期备忘</Label>{link}</Box>
      <Box className="bf-row bf-wrap">
        {memos.map(memo => (
          <Box key={memo.id} className={`bf-row bf-memo ${memo.overdue ? 'bf-temp' : memo.today ? 'bf-food' : 'bf-future'}`}>
            <Label className="bf-memo-title">{memo.title}</Label>
            <Label className="bf-due">{memo.due}</Label>
          </Box>
        ))}
      </Box>
    </Box>
  )
}

export function RecordList({ records, link, icon, canRecord }: {
  records: DashboardDay['records']; link?: ReactNode; icon?: Props['recordIcon']; canRecord: boolean
}) {
  return (
    <Box className="bf-card bf-records">
      <Box className="bf-row bf-record-heading">
        <Label className="bf-strong">今日记录</Label>
        <Box className="bf-grow"><Label className="bf-count">共 {records.length} 条</Label></Box>
        {link}
      </Box>
      {!records.length && <Box className="bf-empty">今天还没有记录
        {canRecord && <Label className="bf-muted">点击上方快捷按钮，3秒完成一次记录</Label>}
      </Box>}
      <Box>
        {records.map(record => (
          <Box className="bf-row bf-record" key={record.id}>
            <Label className="bf-record-time">{getBeijingTimeStr(record.time)}</Label>
            {icon && <Box className="bf-record-icon">{icon(record.type)}</Box>}
            <Box className="bf-grow">
              <Label className="bf-record-title">{record.title}</Label>
              {record.notes && <Label className="bf-muted">{record.notes}</Label>}
            </Box>
          </Box>
        ))}
      </Box>
    </Box>
  )
}

function LiveStatus({ day, now, onWake }: { day: DashboardDay; now?: number; onWake?: Props['onWake'] }) {
  const sleep = day.summary.activeOngoingSleep
  if (!sleep && !day.lastMilk) return null
  const elapsed = (time: string) => Math.max(0, Math.floor(((now ?? 0) - Date.parse(time)) / 60_000))
  const milkMinutes = day.lastMilk && now ? elapsed(day.lastMilk) : null
  return (
    <Box className="bf-row bf-wrap bf-status">
      {sleep && <Box className="bf-tag bf-sleeping">
        <Label className="bf-pulse" />
        <Label>正在睡觉 · {getBeijingTimeStr(sleep.startTime)}入睡
          {now && `（已睡${formatDurationChinese(Math.max(1, elapsed(sleep.startTime)), true)}）`}</Label>
        {onWake && <Action className="bf-wake" onClick={() => onWake(sleep)}>醒了</Action>}
      </Box>}
      {day.lastMilk && <Box className="bf-tag bf-last-milk"><Icon name="Clock" size={12} />
        <Label>上次喂奶 {day.summary.lastMilkFeedingTime ? '' : '昨天 '}{getBeijingTimeStr(day.lastMilk)}
          {milkMinutes !== null && (milkMinutes ? ` · 已过${formatDurationChinese(milkMinutes, true)}` : ' · 刚刚')}</Label>
      </Box>}
    </Box>
  )
}

export function DayPanel({ babyId, request, initial, header, children, onWake, recordsLink, memoLink, recordIcon }: Props) {
  const [now, setNow] = useState<number>()
  const [date, setDate] = useState(() => initial?.summary.date ?? getBeijingTodayStr())
  const [data, setData] = useState(initial)
  const [error, setError] = useState('')
  const [revision, setRevision] = useState(0)
  const day = data?.babyId === babyId && data.summary.date === date ? data : null
  useEffect(() => {
    const tick = () => {
      const timestamp = Date.now()
      setNow(timestamp)
      setDate(getBeijingTodayStr(timestamp))
    }
    tick()
    const timer = setInterval(tick, 60_000)
    return () => clearInterval(timer)
  }, [])
  useEffect(() => {
    setError('')
    if (!revision && initial?.babyId === babyId && initial.summary.date === date) {
      setData(initial)
      return
    }
    let active = true
    fetchDashboard(request, babyId, date).then(result => {
      if (active) setData(result)
    }).catch(failure => {
      if (active) setError(failure instanceof Error ? failure.message : '读取今日数据失败')
    })
    return () => { active = false }
  }, [babyId, date, initial, request, revision])

  return (
    <Box className="bf-stack bf-dashboard">
      <Box className="bf-card dashboard-hero">
        {header}
        {day && <LiveStatus day={day} now={now} onWake={onWake} />}
      </Box>
      {error && <Box><Feedback error>{error}</Feedback><Action onClick={() => setRevision(value => value + 1)}>重新加载</Action></Box>}
      {!day && !error && <Label className="bf-muted">正在读取今日记录…</Label>}
      {day && <>
        <DailyOverview summary={day.summary} />
        <RecentMemos memos={day.memos} link={memoLink} />
      </>}
      {typeof children === 'function' ? day && children(day) : children}
      {day && <RecordList records={day.records} link={recordsLink} icon={recordIcon} canRecord={Boolean(children)} />}
    </Box>
  )
}
