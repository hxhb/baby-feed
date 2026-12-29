import type { ComposerRecordType, DraftPatch } from '@/components/record-composer/record-types'

export type Save = (body: Record<string, unknown>, path?: string, onConflict?: () => void) => Promise<boolean>
export type Compose = (type: ComposerRecordType, patch: DraftPatch) => void
export const card = 'min-w-0 rounded-card border border-orange-100/80 bg-surface p-4 shadow-card'
export const primaryButton = 'inline-flex min-h-11 items-center justify-center gap-1.5 rounded-button gradient-primary px-4 py-2 text-sm font-semibold text-white shadow-elevated transition-opacity hover:opacity-95 disabled:opacity-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500'
export const button = 'inline-flex min-h-11 items-center justify-center gap-1.5 rounded-xl border border-border-strong bg-surface-muted px-3.5 py-2 text-sm font-medium text-foreground-soft transition-colors hover:bg-surface-sunken disabled:opacity-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500'
export const dangerButton = 'inline-flex min-h-11 items-center justify-center gap-1.5 rounded-xl border border-red-200 bg-red-50 px-3.5 py-2 text-sm font-semibold text-red-700 transition-colors hover:bg-red-100 disabled:opacity-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-red-500'
export const field = 'min-w-0 max-w-full rounded-xl border border-border-strong bg-surface px-3 py-2 text-sm text-foreground transition-colors focus:border-brand-400 focus:outline-none focus:ring-2 focus:ring-brand-500/20'
export const fieldLabel = 'block space-y-1.5 text-xs font-medium text-foreground-soft'
export const sectionHeading = 'text-xs font-bold tracking-wide text-foreground-muted'
