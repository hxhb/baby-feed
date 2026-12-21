'use client'

import { CalendarCheck, FilePenLine, SmilePlus, Syringe, UtensilsCrossed, SlidersHorizontal, RotateCcw,
  Play, Pause, Timer, PenLine, ChevronDown, MessageSquarePlus,
  Baby, Droplets, Milk, Moon, Pill, Scale, Thermometer, Ruler, Utensils, Clock,
  ClipboardList, Mars, Venus, Trash2, Copy, UserPlus, Pencil, Link2, Check } from 'lucide-react'
import type { ActionProps, BlockProps, FieldProps, SelectProps, IconProps, DateTimeProps } from '@/lib/ui/controls'

export const icons = { CalendarCheck, FilePenLine, SmilePlus, Syringe, UtensilsCrossed, SlidersHorizontal, RotateCcw,
  Play, Pause, Timer, PenLine, ChevronDown, MessageSquarePlus,
  Baby, Diaper: Baby, Droplets, Milk, Moon, Pill, Scale, Thermometer, Ruler, Utensils, Clock,
  ClipboardList, Mars, Venus, Trash2, Copy, UserPlus, Pencil, Link2, Check }

export function Icon({ name, size, className, tone }: IconProps) {
  const Graphic = icons[name]
  return <Graphic size={size} className={tone ? `bf-tone-${tone} bf-record-glyph` : className} aria-hidden="true" />
}

export function Box({ children, className }: BlockProps) {
  return <div className={className}>{children}</div>
}

export const ScrollArea = Box

export function Label({ children, className }: BlockProps) {
  return <span className={className}>{children}</span>
}

export function Action({ children, className, disabled, selected, label, onClick }: ActionProps) {
  return <button type="button" aria-label={label} aria-pressed={selected} disabled={disabled}
    className={`bf-button ${className ?? ''}`} onClick={onClick}>{children}</button>
}

export function DateTimeField({ label, value, onChange, disabled }: DateTimeProps) {
  return <label className="bf-field"><span className="bf-label">{label}</span>
    <input className="bf-input" type="datetime-local" value={value} disabled={disabled} onChange={event => onChange(event.target.value)} />
  </label>
}

export function Field({ label, value, onChange, disabled, placeholder, maxLength, autoFocus, maxDate, onSubmit, keyboard, multiline }: FieldProps) {
  if (multiline) return <label className="bf-field"><span className="bf-label">{label}</span>
    <textarea className="bf-input bf-textarea" value={value} onChange={event => onChange(event.target.value)}
      disabled={disabled} maxLength={maxLength} placeholder={placeholder} /></label>
  return (
    <label className="bf-field">
      <span className="bf-label">{label}</span>
      <input className="bf-input" type={maxDate ? 'date' : keyboard ? 'number' : 'text'} max={maxDate} data-autofocus={autoFocus}
        min={keyboard ? 0 : undefined} step={keyboard === 'digit' ? 'any' : undefined}
        inputMode={keyboard === 'number' ? 'numeric' : keyboard === 'digit' ? 'decimal' : undefined}
        value={value} onChange={event => onChange(event.target.value)} disabled={disabled}
        placeholder={placeholder} maxLength={maxLength} onKeyDown={event => {
          if (event.key === 'Enter' && !event.nativeEvent.isComposing && onSubmit) {
            event.preventDefault()
            onSubmit()
          }
        }} />
    </label>
  )
}

export function Choice({ label, options, index, onChange, disabled }: SelectProps) {
  return (
    <select className="bf-button" aria-label={label} value={index} disabled={disabled}
      onChange={event => onChange(Number(event.target.value))}>
      {options.map((text, position) => <option key={text} value={position}>{text}</option>)}
    </select>
  )
}

export async function confirmAction(title: string, description: string) {
  return window.confirm(`${title}\n${description}`)
}

export function Feedback({ children, error }: BlockProps & { error?: boolean }) {
  return <div role={error ? 'alert' : 'status'} className={error ? 'bf-error' : 'bf-notice'}>{children}</div>
}
