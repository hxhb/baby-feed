import type { ActiveRecordTimer, BabyOption, ComposerDraft, ComposerRecordType, DraftPatch } from './record-types'
import type { RequestJson } from '../../lib/family-client.ts'
import { requestJson } from '../../lib/web-family-client.ts'
import { SleepChangedError } from '../../lib/record-timer.ts'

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

export function editDraft(drafts: Drafts, key: string, patch: DraftPatch, dirty: boolean) {
  const base = drafts[key]
  if (!base) return drafts
  return { ...drafts, [key]: mergeDraft(base, { ...patch, editingRecordId: base.editingRecordId }, dirty) }
}

export function clearSavedTimer(current: ActiveRecordTimer | null, reviewed: ActiveRecordTimer | null, babyId: string, id: string) {
  if (!current || current.babyId !== babyId) return current
  if (current.kind === 'sleep' && current.recordId) return current.recordId === id ? null : current
  return current === reviewed ? null : current
}

export function withoutBaby(drafts: Drafts, babyId: string) {
  return Object.fromEntries(Object.entries(drafts).filter(([, draft]) => draft.babyId !== babyId))
}

export function notifyAccessFailure(response: Pick<Response, 'status'>, babyId: string, onWriteDenied?: (babyId: string) => void) {
  const { status } = response
  if (status !== 401 && status !== 403 && status !== 404) return false
  if (status !== 401 && onWriteDenied) onWriteDenied(babyId)
  else window.dispatchEvent(new CustomEvent('baby-feed:access-revoked', { detail: { babyId, status } }))
  return true
}

export function recordRequest(babyId: string, onWriteDenied?: (babyId: string) => void, active: () => boolean = () => true): RequestJson {
  return async (path, options) => {
    if (!active()) throw new Error('记录对象已变更')
    try {
      return await requestJson(path, options)
    } catch (error) {
      if (active() && error && typeof error === 'object' && 'status' in error && typeof error.status === 'number') {
        const writing = options?.method && options.method !== 'GET'
        if (writing && (error.status === 404 || error.status === 409) && path.includes('expectOpen=true')) throw new SleepChangedError()
        notifyAccessFailure({ status: error.status }, babyId, writing ? onWriteDenied : undefined)
      }
      throw error
    }
  }
}
