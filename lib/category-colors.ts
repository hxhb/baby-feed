export const CATEGORY_COLORS = {
  pink:   { border: 'border-brand-500', bg: 'bg-brand-50', text: 'text-brand-700', icon: 'text-brand-500' },
  blue:   { border: 'border-brand-500', bg: 'bg-brand-50', text: 'text-brand-700', icon: 'text-brand-500' },
  orange: { border: 'border-orange-500', bg: 'bg-orange-50', text: 'text-orange-700', icon: 'text-orange-500' },
  green:  { border: 'border-green-500', bg: 'bg-green-50', text: 'text-green-700', icon: 'text-green-500' },
  red:    { border: 'border-red-500', bg: 'bg-red-50', text: 'text-red-700', icon: 'text-red-500' },
  purple: { border: 'border-plum-500', bg: 'bg-plum-50', text: 'text-plum-700', icon: 'text-plum-500' },
  teal:   { border: 'border-sage-500', bg: 'bg-sage-50', text: 'text-sage-700', icon: 'text-sage-500' },
  amber:  { border: 'border-amber-500', bg: 'bg-amber-50', text: 'text-amber-700', icon: 'text-amber-500' },
  indigo: { border: 'border-clay-500', bg: 'bg-clay-50', text: 'text-clay-700', icon: 'text-clay-500' },
} as const

export type CategoryColor = keyof typeof CATEGORY_COLORS

export function getCategoryColorClasses(color: string, isSelected: boolean) {
  const c = CATEGORY_COLORS[color as CategoryColor] ?? CATEGORY_COLORS.green
  return isSelected
    ? c
    : {
        border: 'border-[color:var(--border-soft)]',
        bg: '',
        text: 'text-[color:var(--foreground-muted)]',
        icon: 'text-[color:var(--foreground-subtle)]',
      }
}
