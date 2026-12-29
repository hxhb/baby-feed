import type { ActiveRecordTimer, BabyOption, ComposerDraft, ComposerRecordType, DraftPatch } from './record-types'

export type Drafts = Record<string, ComposerDraft>

export function canWrite(baby?: BabyOption) {
  return baby?.role === 'EDITOR' || baby?.role === 'OWNER'
}

export function resolveTarget(explicit: string | undefined, page: string | undefined, fallback: string | null) {
  return explicit ?? page ?? fallback
}

export function syncSleepTimer(current: ActiveRecordTimer | null, babyId: string, active: { startTime: string; id: string } | null) {
  if (current && (current.kind === 'breast' || current.babyId !== babyId)) return current
  if (!active) return current?.recordId ? null : current
  const startedAt = new Date(active.startTime).getTime()
  if (current?.recordId === active.id && current.startedAt === startedAt) return current
  return { kind: 'sleep' as const, babyId, startedAt, recordId: active.id }
}

export function draftKey(userId: string, babyId: string, type: ComposerRecordType) {
  return JSON.stringify([userId, babyId, type])
}

export function mergeDraft(base: ComposerDraft, patch: DraftPatch, dirty: boolean) {
  return { ...base, ...patch, babyId: base.babyId, dirty: dirty || base.dirty }
}

export function withoutBaby(drafts: Drafts, babyId: string) {
  return Object.fromEntries(Object.entries(drafts).filter(([, draft]) => draft.babyId !== babyId))
}

export function notifyAccessFailure(response: Response, babyId: string, onWriteDenied?: (babyId: string) => void) {
  const { status } = response
  if (status !== 401 && status !== 403 && status !== 404) return false
  if (status !== 401 && onWriteDenied) onWriteDenied(babyId)
  else window.dispatchEvent(new CustomEvent('baby-feed:access-revoked', { detail: { babyId, status } }))
  return true
}
