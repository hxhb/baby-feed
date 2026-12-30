import { useEffect, useState } from 'react'
import { Action, Box, DateTimeField, Feedback, Field, Icon, Label, ScrollArea, confirmAction } from '@platform/ui'
import type { RequestJson } from '../family-client'
import { getBeijingNow } from '../time'
import { createComposerDraft, getRecordTypeMeta, type ActiveRecordTimer, type BabyOption, type ComposerRecordType, type DraftPatch } from '../record-types'
import { cancelSleep, finishBreast, formatElapsed, getBreastTimerSeconds, startBreast, startSleep, switchSide, wakeDraft, type BreastTimer, type SleepTimer } from '../record-timer'
import { saveRecord } from '../record-client'
import { RecordFields } from './RecordFields'
import { RecordLauncher } from './QuickRecords'
import { TimerChoice, TimerControls } from './TimerControls'
import { useAction } from './use-action'

export type RecordTarget = ComposerRecordType | 'GROUP_FEEDING' | 'GROUP_HEALTH' | 'all' | 'wake' | 'finish-breast'

export function useTimerClock(running: boolean) {
  const [now, setNow] = useState(Date.now)
  useEffect(() => {
    if (!running) return
    setNow(Date.now())
    const interval = setInterval(() => setNow(Date.now()), 1000)
    return () => clearInterval(interval)
  }, [running])
  return now
}

export function TimerPill({ timer, babyName, open, changeSide, finish, collapsed, onCollapse }: {
  timer: ActiveRecordTimer
  babyName?: string
  open: () => void
  changeSide: () => void
  finish: () => void
  collapsed: boolean
  onCollapse: (value: boolean) => void
}) {
  const now = useTimerClock(true)
  const nursing = timer.kind === 'breast'
  const seconds = nursing ? getBreastTimerSeconds(timer, now)[timer.side] : Math.floor((now - timer.startedAt) / 1000)
  const title = (babyName ? `${babyName} · ` : '') + (nursing ? `亲喂 · ${timer.side === 'left' ? '左侧' : '右侧'}` : '宝宝正在睡')
  return (
    <Box className={`bf-timer-pill bf-row ${nursing ? 'bf-nursing' : 'bf-asleep'}`}>
      <Action className="bf-timer-open" label={`${title}，${collapsed ? '展开计时条' : '打开记录面板'}`} onClick={() => collapsed ? onCollapse(false) : open()}>
        <Box className="bf-timer-icon"><Icon name={nursing ? 'RotateCcw' : 'Moon'} size={18} /></Box>
        <Box>
          {!collapsed && <Label className="bf-muted">{title}</Label>}
          <Label className="bf-clock">{formatElapsed(seconds, false)}</Label>
        </Box>
      </Action>
      {!collapsed && <>
        {nursing && <Action onClick={changeSide}>换侧</Action>}
        <Action className="bf-timer-done" onClick={finish}>{nursing ? '完成' : '醒了'}</Action>
        <Action label="收起计时条" onClick={() => onCollapse(true)}><Icon name="ChevronDown" size={15} /></Action>
      </>}
    </Box>
  )
}

interface Props {
  baby: BabyOption
  target: RecordTarget
  breast: BreastTimer | null
  sleep: SleepTimer | null
  setBreast: (timer: BreastTimer | null) => void
  request: RequestJson
  close: () => void
  saved: (message: string) => void
}

function initialEditor(target: RecordTarget, babyId: string, breast: BreastTimer | null, sleep: SleepTimer | null) {
  const draft = createComposerDraft(babyId, getBeijingNow())
  if (target === 'wake' && sleep) {
    return { type: 'SLEEP' as const, draft: wakeDraft(babyId, new Date(sleep.startedAt).toISOString(), sleep.recordId) }
  }
  if (target === 'finish-breast' && breast) {
    return { type: 'BREAST_MILK' as const, draft: { ...draft, ...finishBreast(breast) } }
  }
  if (target === 'wake' || target === 'finish-breast') return { type: null, draft }
  if (target === 'GROUP_FEEDING' || target === 'GROUP_HEALTH' || target === 'all') return { type: null, draft }
  const type = target
  if (type === 'SLEEP') draft.sleepStartTime = draft.eventTime
  return { type, draft }
}

export function RecordComposer({ baby, target, breast, sleep, setBreast, request, close, saved }: Props) {
  const [editor, setEditor] = useState(() => initialEditor(target, baby.id, breast, sleep))
  const [live, setLive] = useState(false)
  const [finished, setFinished] = useState(target === 'finish-breast' && Boolean(breast))
  const [showNotes, setShowNotes] = useState(false)
  const [showTime, setShowTime] = useState(false)
  const { busy, error, run, reset } = useAction()
  const { type, draft } = editor
  const closing = Boolean(draft.editingRecordId)
  const timer = type === 'SLEEP' && !closing ? sleep : type === 'BREAST_MILK' && !finished ? breast : null
  const now = useTimerClock(Boolean(timer))
  const canTime = (type === 'BREAST_MILK' && !finished) || (type === 'SLEEP' && !closing)
  const timing = canTime && (live || Boolean(timer))
  const meta = type ? getRecordTypeMeta(type) : null
  const scope = target === 'GROUP_FEEDING' || target === 'GROUP_HEALTH' ? target : 'all'
  const update = (patch: DraftPatch) => {
    if (busy) return
    reset()
    setEditor(current => ({ ...current, draft: { ...current.draft, ...patch, dirty: true } }))
  }
  const leave = (back: boolean) => run(async active => {
    if (draft.dirty && !await confirmAction('放弃修改？', '尚未保存的内容会丢失，正在进行的计时会保留。')) return
    if (!active()) return
    if (!back) return close()
    setEditor(initialEditor(scope, baby.id, breast, sleep))
    setLive(false)
    setFinished(false)
    setShowTime(false)
    setShowNotes(false)
  })
  const start = () => run(async active => {
    await startSleep(request, baby.id)
    if (active()) saved('已记录入睡时间')
  })
  const finish = () => {
    if (!timer) return
    setLive(false)
    setFinished(timer.kind === 'breast')
    const next = initialEditor(timer.kind === 'breast' ? 'finish-breast' : 'wake', baby.id, breast, sleep)
    setEditor({ ...next, draft: { ...next.draft, notes: draft.notes } })
  }
  const cancel = () => run(async active => {
    if (!timer) return
    const nursing = timer.kind === 'breast'
    if (!await confirmAction('取消本次计时？', nursing ? '将清除本次亲喂计时。' : '将删除这条未结束的睡眠记录。') || !active()) return
    if (nursing) setBreast(null)
    else if (timer.recordId) await cancelSleep(request, baby.id, timer.recordId, new Date(timer.startedAt).toISOString())
    if (active()) saved('计时已取消')
  })
  const submit = () => run(async active => {
    if (!type || timing) return
    const result = await saveRecord(request, type, draft)
    if (finished && breast) {
      try {
        setBreast(null)
      } catch {
        if (active()) saved('记录已保存，清除本地计时失败，请勿重复提交')
        return
      }
    }
    if (active()) saved(result.summary)
  })

  return (
    <Box className="bf-sheet">
      <Box className="bf-row bf-sheet-header">
        {type && <Action label="返回记录类型" disabled={busy} onClick={() => leave(true)}>‹</Action>}
        {meta && <Box className={`bf-launcher-icon bf-tone-${meta.tone}`}><Icon name={meta.icon} tone={meta.tone} size={20} /></Box>}
        <Box className="bf-grow">
          <Label className="bf-heading">{meta?.label ?? (scope === 'GROUP_FEEDING' ? '喂养记录' : scope === 'GROUP_HEALTH' ? '健康记录' : '添加记录')}</Label>
          <Label className="bf-muted">{baby.name} · {meta?.description ?? '选择要添加的项目'}</Label>
        </Box>
        <Action label="关闭记录面板" disabled={busy} onClick={() => leave(false)}>×</Action>
      </Box>
      <ScrollArea className="bf-sheet-body">
        {!type ? <RecordLauncher scope={scope} onSelect={selected => setEditor(initialEditor(selected, baby.id, breast, sleep))} /> : <>
          {canTime && !timer && <TimerChoice breast={type === 'BREAST_MILK'} live={live} disabled={busy} change={setLive} />}
          {timing ? <TimerControls breast={type === 'BREAST_MILK'} timer={timer} now={now} busy={busy}
            startBreast={side => run(async () => { setBreast(startBreast(baby.id, side)) })}
            startSleep={start} switchSide={() => run(async () => { if (breast) setBreast(switchSide(breast)) })}
            finish={finish} cancel={cancel} /> : <>
            {closing && <Label className="bf-muted">确认起止时间后保存，将更新原入睡记录。</Label>}
            <RecordFields type={type} draft={draft} update={update} disabled={busy} />
            {type !== 'MILESTONE' && <Box className="bf-record-meta">
              {type !== 'MEMO' && <Box className="bf-row">
                <Action disabled={busy} onClick={() => setShowNotes(!showNotes)}><Icon name="MessageSquarePlus" size={17} />{showNotes ? '收起备注' : '添加备注'}</Action>
                {type !== 'SLEEP' && <Action disabled={busy} onClick={() => setShowTime(!showTime)}>
                  <Icon name="Clock" size={17} />记录时间 · {draft.eventTime.slice(11)}
                </Action>}
              </Box>}
              {(type === 'MEMO' || (showTime && type !== 'SLEEP')) && <DateTimeField label={type === 'MEMO' ? '备忘时间' : '记录时间'}
                value={draft.eventTime} disabled={busy} onChange={eventTime => update({ eventTime })} />}
              {showNotes && <Field label="备注（可选）" value={draft.notes} maxLength={1000} multiline disabled={busy}
                placeholder="添加这次记录的补充信息" onChange={notes => update({ notes })} />}
            </Box>}
          </>}
        </>}
      </ScrollArea>
      {error && <Feedback error>{error}</Feedback>}
      {meta && !timing && <Box className="bf-form-footer">
        <Action className="bf-primary" disabled={busy} onClick={submit}>
          {busy ? '保存中…' : closing ? '确认醒来并保存' : `保存${meta.label}记录`}
        </Action>
      </Box>}
    </Box>
  )
}
