import { useEffect, useState, type ReactNode } from 'react'
import { Action, Box, Feedback, Icon, Label } from '@platform/ui'
import type { RequestJson } from '../family-client'
import { DEFAULT_QUICK_RECORD_KEYS, isQuickRecordKey, type QuickRecordKey } from '../quick-records'
import { getQuickRecordMeta, quickRecordGroupMeta, recordTypeGroups, recordTypes, type ComposerRecordType } from '../record-types'
import { moveKeyToIndex, quickRecordSettings, sameKeys, toggleShortcut } from '../quick-record-client'
import { useAction } from './use-action'

export function RecordIcon({ type }: { type: string }) {
  const item = recordTypes.find(record => record.type === type)
  if (!item) return null
  return <Icon name={item.icon} tone={item.tone} size={20} />
}

export function QuickRecordPanel({ keys, onSelect, customize }: {
  keys: readonly QuickRecordKey[]
  onSelect: (key: QuickRecordKey) => void
  customize: ReactNode
}) {
  return (
    <Box className="bf-card bf-shortcuts">
      <Box className="bf-row bf-record-heading">
        <Label className="bf-strong bf-grow">快捷记录</Label>
        {customize}
      </Box>
      <Box className="bf-shortcut-grid">
        {keys.map(key => {
          const item = getQuickRecordMeta(key)
          return (
            <Action key={key} className={`bf-shortcut bf-tone-${item.tone}`} label={`添加${item.label}记录`} onClick={() => onSelect(key)}>
              <Icon name={item.icon} tone={item.tone} size={20} />
              <Label className="bf-shortcut-text">{item.label}</Label>
            </Action>
          )
        })}
      </Box>
    </Box>
  )
}

export function RecordLauncher({ scope, onSelect }: {
  scope: 'GROUP_FEEDING' | 'GROUP_HEALTH' | 'all'
  onSelect: (type: ComposerRecordType) => void
}) {
  return (
    <Box className="bf-stack bf-launcher">
      {recordTypeGroups.filter(group => scope === 'all' || group.scope === scope).map(group => (
        <Box key={group.label}>
          <Label className="bf-label">{group.label}</Label>
          <Box className="bf-shortcut-grid">
            {group.types.map(item => (
              <Action key={item.type} className={`bf-shortcut bf-tone-${item.tone}`} onClick={() => onSelect(item.type)}>
                <Box className="bf-launcher-icon"><Icon name={item.icon} tone={item.tone} size={20} /></Box>
                <Label className="bf-shortcut-text">{item.label}</Label>
              </Action>
            ))}
          </Box>
        </Box>
      ))}
    </Box>
  )
}

export const shortcutSections = [
  { label: '一级入口', items: quickRecordGroupMeta },
  ...recordTypeGroups.map(group => ({
    label: group.label,
    items: group.types.flatMap(item => isQuickRecordKey(item.type) ? [getQuickRecordMeta(item.type)] : []),
  })),
]

export function useShortcutSettings(request: RequestJson) {
  const [keys, setKeys] = useState<QuickRecordKey[]>([])
  const [saved, setSaved] = useState<QuickRecordKey[]>([])
  const [loading, setLoading] = useState(true)
  const [failure, setFailure] = useState('')
  const [revision, setRevision] = useState(0)
  const action = useAction()
  useEffect(() => {
    let active = true
    setLoading(true)
    setFailure('')
    quickRecordSettings(request).then(result => {
      if (!active) return
      setKeys(result)
      setSaved(result)
    }).catch(error => {
      if (active) setFailure(error instanceof Error ? error.message : '读取偏好失败')
    }).finally(() => { if (active) setLoading(false) })
    return () => { active = false }
  }, [request, revision])

  function toggleKey(key: QuickRecordKey) {
    if (action.busy) return
    action.reset()
    setFailure('')
    try {
      setKeys(toggleShortcut(keys, key))
    } catch (error) {
      setFailure(error instanceof Error ? error.message : '快捷记录更新失败')
    }
  }
  function saveSettings(onSaved: () => void) {
    return action.run(async active => {
      const updated = await quickRecordSettings(request, keys)
      if (!active()) return
      setSaved(updated)
      setKeys(updated)
      setFailure('')
      onSaved()
    })
  }
  return {
    keys, setKeys, loading, saving: action.busy, error: action.error || failure, toggleKey, saveSettings,
    dirty: !sameKeys(keys, saved), retry: () => setRevision(value => value + 1),
  }
}

export function ShortcutPreferences({ request, onSaved }: { request: RequestJson; onSaved: () => void }) {
  const { keys, setKeys, loading, saving, error, toggleKey, saveSettings, dirty, retry } = useShortcutSettings(request)
  if (loading) return <Label className="bf-muted">正在加载快捷记录…</Label>
  if (!keys.length) return <Box><Feedback error>{error}</Feedback><Action onClick={retry}>重新加载</Action></Box>
  return (
    <Box className="bf-stack">
      <Box className="bf-card">
        <Box className="bf-row">
          <Label className="bf-heading bf-grow">首页快捷记录 · {keys.length} 项</Label>
          <Action disabled={!dirty || saving} className="bf-save" onClick={() => saveSettings(onSaved)}>{saving ? '保存中…' : '保存'}</Action>
        </Box>
        {error && <Feedback error>{error}</Feedback>}
        {keys.map((key, index) => {
          const item = getQuickRecordMeta(key)
          return (
            <Box key={key} className="bf-row bf-record">
              <Icon name={item.icon} tone={item.tone} size={18} />
              <Label className="bf-grow">{item.label}</Label>
              {[-1, 1].map(step => (
                <Action key={step} label={`${step < 0 ? '上移' : '下移'}${item.label}`}
                  disabled={saving || index + step < 0 || index + step >= keys.length}
                  onClick={() => setKeys(moveKeyToIndex(keys, key, index + step))}>{step < 0 ? '↑' : '↓'}</Action>
              ))}
            </Box>
          )
        })}
        <Action disabled={saving} onClick={() => setKeys([...DEFAULT_QUICK_RECORD_KEYS])}>恢复默认</Action>
      </Box>
      <Box className="bf-card">
        <Label className="bf-heading">全部项目</Label>
        {shortcutSections.map(section => (
          <Box key={section.label}>
            <Label className="bf-label">{section.label}</Label>
            {section.items.map(item => (
              <Action key={item.key} className="bf-pref" selected={keys.includes(item.key)} disabled={saving} onClick={() => toggleKey(item.key)}>
                <Icon name={item.icon} tone={item.tone} size={18} />
                <Box className="bf-grow"><Label>{item.label}</Label><Label className="bf-muted">{item.description}</Label></Box>
                <Label>{keys.includes(item.key) ? '✓' : '＋'}</Label>
              </Action>
            ))}
          </Box>
        ))}
      </Box>
    </Box>
  )
}
