import { Action, Box, Choice, DateTimeField, Feedback, Field, Label } from '@platform/ui'
import { abilities } from '../milestones'
import { getQuickFeedingAmounts, QUICK_BREAST_DURATIONS, type FeedingType } from '../feeding-records'
import { PRIMARY_TEETH } from '../tooth-eruptions'
import { formatDurationChinese, getBeijingNow, getBeijingToday } from '../time'
import { sleepDraftMinutes, sleepEndFromDuration, sleepPresets } from '../record-timer'
import type { ComposerDraft, ComposerRecordType, DraftPatch } from '../record-types'

interface Props {
  type: ComposerRecordType
  draft: ComposerDraft
  update: (patch: DraftPatch) => void
  disabled?: boolean
}

const measurements = {
  WEIGHT: ['weight', '体重（kg）'],
  HEIGHT: ['height', '身高（cm）'],
  TEMPERATURE: ['temperature', '体温（°C）'],
} as const

type SleepValues = Pick<ComposerDraft, 'sleepStartTime' | 'sleepEndTime' | 'sleepQuality'>

export function SleepFields({ values, update, disabled, closing, error }: {
  values: SleepValues
  update: (patch: Partial<SleepValues>) => void
  disabled?: boolean
  closing?: boolean
  error?: string
}) {
  const duration = sleepDraftMinutes(values.sleepStartTime, values.sleepEndTime)
  const fillDuration = (minutes: number) => update({ sleepEndTime: sleepEndFromDuration(values.sleepStartTime, minutes) })
  return <Box className="bf-sleep-fields">
    <DateTimeField label="入睡时间" value={values.sleepStartTime} disabled={disabled} onChange={sleepStartTime => update({
      sleepStartTime,
      ...(duration && !closing ? { sleepEndTime: sleepEndFromDuration(sleepStartTime, duration) } : {}),
    })} />
    <Box className="bf-row">
      <Label className="bf-grow">睡眠时长（可选）</Label>
      {duration > 0 && <Label className="bf-tag">{formatDurationChinese(duration)}</Label>}
    </Box>
    <Box className="bf-presets">
      {sleepPresets.map(preset => (
        <Action key={preset.minutes} disabled={disabled || !values.sleepStartTime} selected={duration === preset.minutes}
          className={duration === preset.minutes ? 'bf-chosen' : ''} onClick={() => fillDuration(preset.minutes)}>
          {preset.label}
        </Action>
      ))}
    </Box>
    <Field label="自定义分钟数" keyboard="number" placeholder="输入分钟数" maxLength={4}
      disabled={disabled || !values.sleepStartTime} value={duration ? String(duration) : ''}
      onChange={value => fillDuration(Number(value))} />
    {values.sleepEndTime || closing
      ? <DateTimeField label="醒来时间" value={values.sleepEndTime} disabled={disabled} onChange={sleepEndTime => update({ sleepEndTime })} />
      : <Label className="bf-muted">未填写醒来时间，保存后将显示为睡眠中。</Label>}
    {!closing && <Action disabled={disabled} onClick={() => update({ sleepEndTime: values.sleepEndTime ? '' : getBeijingNow() })}>
      {values.sleepEndTime ? '还没醒' : '填写醒来时间'}
    </Action>}
    <Field label="睡眠质量（可选）" value={values.sleepQuality} maxLength={200} placeholder="例如：安稳、易醒"
      disabled={disabled} onChange={sleepQuality => update({ sleepQuality })} />
    {error && <Feedback error>{error}</Feedback>}
  </Box>
}

export function RecordFields({ type, draft, update, disabled }: Props) {
  function field(key: keyof ComposerDraft, label: string, placeholder: string, maxLength = 200, keyboard?: 'digit' | 'number') {
    return <Field label={label} value={String(draft[key])} onChange={value => update({ [key]: value })}
      disabled={disabled} placeholder={placeholder} maxLength={maxLength} keyboard={keyboard} />
  }
  function amount(feeding: FeedingType, key: 'leftBreastDuration' | 'rightBreastDuration' | 'breastMilkAmount' | 'formulaAmount', label: string) {
    const minutes = feeding === 'BREAST_MILK'
    const options = minutes ? QUICK_BREAST_DURATIONS : getQuickFeedingAmounts(feeding)
    return (
      <Box className="bf-grow bf-amount">
        <Box className="bf-row">
          <Label className="bf-grow">{label}</Label>
          {!minutes && <Label className="bf-muted">快捷填入</Label>}
        </Box>
        <Box className="bf-row bf-pills">
          {options.map(value => (
            <Action key={value} className={draft[key] === String(value) ? 'bf-picked' : ''}
              selected={draft[key] === String(value)} disabled={disabled} label={`${label} ${value}`}
              onClick={() => update({ [key]: String(value) })}>{value}{minutes ? '' : 'ml'}</Action>
          ))}
        </Box>
        {field(key, label, minutes ? '10' : '例如：60', 8, minutes ? 'number' : 'digit')}
      </Box>
    )
  }
  switch (type) {
    case 'BREAST_MILK':
      return <Box className="bf-row">{amount(type, 'leftBreastDuration', '左侧 · 分钟')}{amount(type, 'rightBreastDuration', '右侧 · 分钟')}</Box>
    case 'BREAST_MILK_BOTTLE':
      return amount(type, 'breastMilkAmount', '母乳量（毫升）')
    case 'FORMULA':
      return amount(type, 'formulaAmount', '奶粉量（毫升）')
    case 'SOLID_FOOD':
      return <>{field('solidFoodName', '辅食名称', '例如：米粉、南瓜泥、蛋黄')}{field('solidFoodAmount', '辅食量（可选）', '例如：半碗、30g')}</>
    case 'DIAPER':
      return <>
        <Box className="bf-row bf-actions bf-diaper-options">
          {([['PEE', '💧', '小便'], ['POOP', '💩', '大便'], ['BOTH', '💧💩', '都有']] as const).map(([value, icon, text]) => (
            <Action key={value} selected={draft.diaperType === value} disabled={disabled}
              className={draft.diaperType === value ? 'bf-diaper-selected' : ''} onClick={() => update({ diaperType: value })}>
              <Label>{icon}</Label><Label>{text}</Label>
            </Action>
          ))}
        </Box>
        {field('diaperStatus', '状态（可选）', '例如：正常、稀便等')}
      </>
    case 'AD_VITAMIN':
      return <>
        <Label className="bf-label">本次补充</Label>
        <Box className="bf-row bf-actions">
          {([['adGiven', 'AD'], ['vitaminDGiven', '维生素D']] as const).map(([key, label]) => (
            <Action key={key} selected={draft[key]} disabled={disabled} className={draft[key] ? 'bf-chosen' : ''}
              onClick={() => update({ [key]: !draft[key] })}>{draft[key] ? '☑' : '☐'}　{label}</Action>
          ))}
        </Box>
      </>
    case 'SLEEP':
      return <SleepFields values={draft} disabled={disabled} closing={Boolean(draft.editingRecordId)} update={update} />
    case 'MILESTONE':
      return <>
        <Label className="bf-label">看到了什么新本领？</Label>
        <Choice label="观察项目" disabled={disabled} options={['选择一项表现', ...abilities.map(([, area, title]) => `${area} · ${title}`)]}
          index={abilities.findIndex(([code]) => code === draft.skill) + 1}
          onChange={index => update({ skill: abilities[index - 1]?.[0] ?? '' })} />
        <Field label="观察日期" disabled={disabled} maxDate={getBeijingToday()} value={draft.eventTime.slice(0, 10)}
          onChange={date => update({ eventTime: date ? `${date}T12:00` : '' })} />
        <Field label="当时发生了什么？（选填）" disabled={disabled} multiline maxLength={500} value={draft.notes}
          placeholder="比如，第一次自己翻身去够小球" onChange={notes => update({ notes })} />
      </>
    case 'MEMO':
      return <>
        {field('memoTitle', '备忘标题', '例如：接种第二针乙肝疫苗', 100)}
        <Field label="详细描述（可选）" multiline disabled={disabled} value={draft.memoContent} maxLength={500}
          placeholder="添加需要记住的内容" onChange={memoContent => update({ memoContent })} />
      </>
    case 'WEIGHT':
    case 'HEIGHT':
    case 'TEMPERATURE': {
      const [key, label] = measurements[type]
      return field(key, label, `输入${label}`, 8, 'digit')
    }
    case 'MEDICATION':
      return <>{field('medicationName', '药物名称', '输入药物名称')}{field('medicationDose', '剂量（可选）', '输入用量和单位')}</>
    case 'VACCINE':
      return <>
        {field('vaccineName', '疫苗名称', '输入疫苗名称')}
        {field('vaccineManufacturer', '生产厂商（可选）', '输入生产厂商')}
        <Box className="bf-row">
          {field('vaccineDoseNumber', '当前针次', '1', 2, 'number')}
          {field('vaccineTotalDoses', '总针数', '2', 2, 'number')}
        </Box>
      </>
    case 'TOOTH_ERUPTION':
      return <Box className="bf-teeth">
        {PRIMARY_TEETH.map(({ code, shortName }) => {
          const checked = draft.toothCodes.includes(code)
          return <Action key={code} disabled={disabled} selected={checked} className={checked ? 'bf-chosen' : ''}
            onClick={() => update({ toothCodes: checked ? draft.toothCodes.filter(item => item !== code) : [...draft.toothCodes, code] })}>
            {shortName}
          </Action>
        })}
      </Box>
    case 'CUSTOM':
      return field('customName', '记录名称', '例如：皮肤状态、康复训练', 100)
  }
}
