import type { PropsWithChildren } from 'react'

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
  onSubmit?: () => void
}
export type SelectProps = {
  label: string
  options: readonly string[]
  index: number
  onChange: (index: number) => void
  disabled?: boolean
}
