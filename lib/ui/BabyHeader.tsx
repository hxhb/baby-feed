import { Action, Box, Label } from '@platform/ui'
import { calculateBeijingAge, extractDateStr } from '../time'
import { getBeijingTodayStr } from '../beijing-date'

type BabyOption = { id: string; name: string }

export function BabySelector({ babies, selectedId, choose }: {
  babies: BabyOption[]; selectedId?: string; choose: (id: string) => void
}) {
  if (babies.length < 2) return null
  return (
    <Box className="bf-row bf-wrap bf-item">
      <Label className="bf-muted">切换宝宝</Label>
      {babies.map(baby => (
        <Action key={baby.id} selected={selectedId === baby.id} className={selectedId === baby.id ? 'bf-chosen' : ''}
          onClick={() => choose(baby.id)}>{baby.name}</Action>
      ))}
    </Box>
  )
}

export function BabyHeader({ babies, current, choose, today = getBeijingTodayStr() }: {
  babies: BabyOption[]; current?: BabyOption & { birthDate: string }; choose: (id: string) => void; today?: string
}) {
  return (
    <Box className="bf-hero">
      <Box className="bf-row">
        <Label className="bf-avatar">{Array.from(current?.name ?? '')[0] || '宝'}</Label>
        <Box className="bf-grow">
          <Label className="bf-heading">{current?.name || '选择宝宝'}</Label>
          <Label className="bf-muted">{current
            ? `${calculateBeijingAge(current.birthDate, today)} · ${extractDateStr(current.birthDate).replace(/-/g, '.')}出生`
            : '请选择要查看的宝宝档案'}</Label>
        </Box>
        <Label className="bf-tag">{today.slice(5).replace('-', '月')}日</Label>
      </Box>
      <BabySelector babies={babies} selectedId={current?.id} choose={choose} />
    </Box>
  )
}
