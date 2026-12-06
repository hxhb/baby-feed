'use client'

export interface QuickPillOption {
  label: string
  value: string
  ariaLabel?: string
}

interface QuickPillGroupProps {
  options: QuickPillOption[]
  activeValue?: string
  onSelect: (value: string) => void
  label?: string
  columns?: number
  className?: string
}

export default function QuickPillGroup({
  options,
  activeValue,
  onSelect,
  label,
  columns,
  className = '',
}: QuickPillGroupProps) {
  const columnCount = columns ?? options.length

  return (
    <div
      role="group"
      aria-label={label}
      className={`quick-pill-group grid gap-1 ${className}`}
      style={{ gridTemplateColumns: `repeat(${columnCount}, minmax(0, 1fr))` }}
    >
      {options.map(option => {
        const active = activeValue === option.value
        return (
          <button
            key={option.value}
            type="button"
            aria-pressed={active}
            aria-label={option.ariaLabel ?? option.label}
            onClick={() => onSelect(option.value)}
            className={`quick-pill flex h-8 items-center justify-center rounded-full border px-1 text-[11px] font-semibold leading-none transition ${
              active
                ? 'border-brand-500 bg-brand-500 text-white shadow-pressed'
                : 'border-[color:var(--border-soft)] bg-[color:var(--surface)] text-[color:var(--foreground-muted)] hover:border-brand-300 hover:text-brand-600'
            }`}
          >
            {option.label}
          </button>
        )
      })}
    </div>
  )
}
