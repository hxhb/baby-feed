import type { PropsWithChildren } from 'react'
import type { RecordTypeMeta } from '../record-types'

export type IconName = 'Baby' | 'Droplets' | 'Milk' | 'Moon' | 'Pill' | 'Scale' | 'Thermometer'
  | 'Ruler' | 'Utensils' | 'Clock' | 'ClipboardList' | 'Mars' | 'Venus' | 'Trash2' | 'Copy'
  | 'UserPlus' | 'Pencil' | 'Link2' | 'Check' | 'Diaper' | 'SlidersHorizontal' | 'RotateCcw'
  | 'Play' | 'Pause' | 'Timer' | 'PenLine' | 'ChevronDown' | 'MessageSquarePlus' | RecordTypeMeta['icon']
export type IconProps = { name: IconName; size: number; className?: string; tone?: RecordTypeMeta['tone'] }

export type BlockProps = PropsWithChildren<{ className?: string }>
export type ActionProps = BlockProps & {
  onClick: () => void
  disabled?: boolean
  selected?: boolean
  label?: string
}
export type FieldProps = {
  label: string
  value: string
  onChange: (value: string) => void
  disabled?: boolean
  placeholder?: string
  maxLength?: number
  autoFocus?: boolean
  maxDate?: string
  keyboard?: 'number' | 'digit'
  multiline?: boolean
  onSubmit?: () => void
}
export type DateTimeProps = Pick<FieldProps, 'label' | 'value' | 'onChange' | 'disabled'>
export type SelectProps = {
  label: string
  options: readonly string[]
  index: number
  onChange: (index: number) => void
  disabled?: boolean
}
