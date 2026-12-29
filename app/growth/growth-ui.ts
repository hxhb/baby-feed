import type { ComposerRecordType, DraftPatch } from '@/components/record-composer/record-types'

export type Save = (body: Record<string, unknown>, path?: string, onConflict?: () => void) => Promise<boolean>
export type Compose = (type: ComposerRecordType, patch: DraftPatch) => void
export const card = 'min-w-0 rounded-card border border-border-soft bg-surface p-4 shadow-card'
export const button = 'inline-flex min-h-11 items-center justify-center gap-1 rounded-xl bg-sage-50 px-3 py-2 text-sm font-semibold text-sage-800 hover:bg-sage-100 disabled:opacity-50'
export const field = 'min-w-0 max-w-full rounded-xl border border-border-strong bg-surface px-3 py-2 text-sm text-foreground'
export const sectionHeading = 'text-xs font-bold tracking-wide text-foreground-muted'
