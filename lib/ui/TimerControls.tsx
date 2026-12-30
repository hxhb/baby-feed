import { Action, Box, Feedback, Icon, Label } from '@platform/ui'
import type { ActiveRecordTimer } from '../record-types'
import { formatElapsed, getBreastTimerSeconds } from '../record-timer'
import { getBeijingTimeStr } from '../beijing-date'

export function TimerChoice({ breast, live, change, disabled }: {
  breast: boolean; live: boolean; change: (value: boolean) => void; disabled?: boolean
}) {
  return <Box className="bf-timer-choice">
    <Label className="bf-label">记录方式</Label>
    <Box className="bf-row bf-actions">
      {[true, false].map(timer => (
        <Action key={String(timer)} className={live === timer ? (breast ? 'bf-breast-active' : 'bf-sleep-active') : ''}
          selected={live === timer} disabled={disabled} onClick={() => change(timer)}>
          <Icon name={timer ? 'Timer' : 'PenLine'} size={17} />
          <Box className="bf-grow">
            <Label>{timer ? (breast ? '实时计时' : '现在入睡') : (breast ? '补记时长' : '补记睡眠')}</Label>
            <Label className="bf-muted">{timer ? (breast ? '边喂边记' : '开始计时') : (breast ? '事后填写' : '填写起止')}</Label>
          </Box>
          {live === timer && <Label>✓</Label>}
        </Action>
      ))}
    </Box>
  </Box>
}

export function TimerControls({ breast, timer, now, busy, error, startBreast, startSleep, switchSide, finish, cancel }: {
  breast: boolean
  timer: ActiveRecordTimer | null
  now: number
  busy?: boolean
  error?: string
  startBreast: (side: 'left' | 'right') => void
  startSleep: () => void
  switchSide: () => void
  finish: () => void
  cancel?: () => void
}) {
  const seconds = timer?.kind === 'breast' ? getBreastTimerSeconds(timer, now) : null
  return (
    <Box className={`bf-timer-controls ${breast ? 'bf-breast-active' : 'bf-sleep-active'}`}>
      {timer?.kind === 'breast' && seconds ? <>
        <Box className="bf-row">
          <Box className="bf-grow">
            <Label>正在计时 · {timer.side === 'left' ? '左侧' : '右侧'}</Label>
            <Label className="bf-elapsed">{formatElapsed(seconds[timer.side])}</Label>
          </Box>
          <Box><Label className="bf-muted">左侧 {formatElapsed(seconds.left)}</Label><Label className="bf-muted">右侧 {formatElapsed(seconds.right)}</Label></Box>
        </Box>
        <Box className="bf-row bf-actions">
          <Action disabled={busy} onClick={switchSide}><Icon name="RotateCcw" size={16} />切换到{timer.side === 'left' ? '右侧' : '左侧'}</Action>
          <Action className="bf-finish" disabled={busy} onClick={finish}><Icon name="Pause" size={16} />完成计时</Action>
        </Box>
      </> : timer?.kind === 'sleep' ? <>
        <Label>宝宝正在睡 · {getBeijingTimeStr(timer.startedAt)}入睡</Label>
        <Label className="bf-elapsed">{formatElapsed(Math.floor((now - timer.startedAt) / 1000))}</Label>
        <Action className="bf-finish" disabled={busy} onClick={finish}>醒了，确认时间</Action>
      </> : breast ? <>
        <Label>从哪一侧开始？</Label>
        <Label className="bf-muted">计时会在切换页面或刷新后继续保留。</Label>
        <Box className="bf-row bf-actions">
          <Action className="bf-start-left" disabled={busy} onClick={() => startBreast('left')}><Icon name="Play" size={17} />左侧开始</Action>
          <Action disabled={busy} onClick={() => startBreast('right')}>▷ 右侧开始</Action>
        </Box>
      </> : <>
        <Label>宝宝准备睡觉了吗？</Label>
        <Label className="bf-muted">开始后会同步保存，跨设备或次日都能结束睡眠。</Label>
        <Action className="bf-start-sleep" disabled={busy} onClick={startSleep}><Icon name="Play" size={17} />{busy ? '保存中…' : '开始睡眠'}</Action>
      </>}
      {timer && cancel && <Action className="bf-cancel" disabled={busy} onClick={cancel}>{breast ? '取消本次计时' : '取消本次入睡'}</Action>}
      {error && <Feedback error>{error}</Feedback>}
    </Box>
  )
}
