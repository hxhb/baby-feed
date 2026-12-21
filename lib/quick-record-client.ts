import { normalizeQuickRecordKeys, validateQuickRecordKeys, type QuickRecordKey } from './quick-records.ts'
import type { RequestJson } from './family-client.ts'

export function sameKeys(left: QuickRecordKey[], right: QuickRecordKey[]) {
  return left.length === right.length && left.every((key, index) => key === right[index])
}

export function moveKeyToIndex(keys: QuickRecordKey[], key: QuickRecordKey, targetIndex: number) {
  const sourceIndex = keys.indexOf(key)
  const boundedTargetIndex = Math.max(0, Math.min(targetIndex, keys.length - 1))
  if (sourceIndex < 0 || sourceIndex === boundedTargetIndex) return keys

  const next = [...keys]
  const [moved] = next.splice(sourceIndex, 1)
  next.splice(boundedTargetIndex, 0, moved)
  return next
}

export function toggleShortcut(keys: QuickRecordKey[], key: QuickRecordKey) {
  if (!keys.includes(key)) return [...keys, key]
  if (keys.length === 1) throw new Error('请至少保留一个快捷记录')
  return keys.filter(item => item !== key)
}

export async function quickRecordSettings(request: RequestJson, keys?: QuickRecordKey[]) {
  if (keys) {
    const error = validateQuickRecordKeys(keys)
    if (error) throw new Error(error)
  }
  const result = await request<{ keys: QuickRecordKey[] }>('/api/user/quick-records', keys ? { method: 'PUT', data: { keys } } : undefined)
  if (!Array.isArray(result?.keys)) throw new Error('快捷记录配置格式不正确')
  return normalizeQuickRecordKeys(result.keys)
}
