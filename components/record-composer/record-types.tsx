import { icons } from '@/components/platform-ui'
import { getQuickRecordMeta as quickMeta, getRecordTypeMeta as recordMeta, type RecordTypeMeta, type ComposerRecordType } from '@/lib/record-types'
import type { QuickRecordKey } from '@/lib/quick-records'
export { getRecordKind, getComposerTypeFromQuery, createComposerDraft } from '@/lib/record-types'
export type { ActiveRecordTimer, BabyOption, ComposerDraft, ComposerRecordType, DraftPatch, SavedRecord } from '@/lib/record-types'

function withIcon<T extends { icon: RecordTypeMeta['icon'] }>(item: T) {
  const { icon, ...rest } = item
  return { ...rest, icon: icons[icon] }
}
export const getRecordTypeMeta = (type: ComposerRecordType) => withIcon(recordMeta(type))
export const getQuickRecordMeta = (key: QuickRecordKey) => withIcon(quickMeta(key))

export const toneClasses: Record<RecordTypeMeta['tone'], { icon: string; soft: string; border: string; text: string }> = {
  pink: { icon: 'text-pink-600', soft: 'bg-pink-50', border: 'border-pink-200', text: 'text-pink-700' },
  blue: { icon: 'text-brand-600', soft: 'bg-brand-50', border: 'border-brand-200', text: 'text-brand-700' },
  amber: { icon: 'text-amber-600', soft: 'bg-amber-50', border: 'border-amber-200', text: 'text-amber-700' },
  plum: { icon: 'text-plum-600', soft: 'bg-plum-50', border: 'border-plum-200', text: 'text-plum-700' },
  orange: { icon: 'text-orange-600', soft: 'bg-orange-50', border: 'border-orange-200', text: 'text-orange-700' },
  emerald: { icon: 'text-emerald-600', soft: 'bg-emerald-50', border: 'border-emerald-200', text: 'text-emerald-700' },
  red: { icon: 'text-red-600', soft: 'bg-red-50', border: 'border-red-200', text: 'text-red-700' },
  teal: { icon: 'text-sage-600', soft: 'bg-sage-50', border: 'border-sage-200', text: 'text-sage-700' },
  indigo: { icon: 'text-clay-600', soft: 'bg-clay-50', border: 'border-clay-200', text: 'text-clay-700' },
}
