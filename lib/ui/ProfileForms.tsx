import { useState } from 'react'
import { Action, Box, Feedback, Field, Icon, Label } from '@platform/ui'
import { getBeijingTodayStr } from '../beijing-date'
import { extractDateStr, parseDateAsBeijing } from '../time'
import { familyCode, type BabyInput, type User } from '../family'
import type { FamilyClient } from '../family-client'
import { useAction } from './use-action'

type BabyFormProps = {
  client: FamilyClient
  initial?: { id: string; name: string; gender: string; birthDate: string }
  onSaved: (id: string) => Promise<void>
  onBusy?: (busy: boolean) => void
  canSave?: () => boolean
}

export function BabyForm({ client, initial, onSaved, onBusy, canSave }: BabyFormProps) {
  const [name, setName] = useState(initial?.name ?? '')
  const [birthday, setBirthday] = useState(() => initial ? extractDateStr(initial.birthDate) : '')
  const [gender, setGender] = useState(initial?.gender)
  const [createdId, setCreatedId] = useState('')
  const { busy, run, error } = useAction()
  const locked = busy || Boolean(createdId)
  const today = getBeijingTodayStr()
  const ready = name.trim() && birthday && birthday <= today && (gender === 'MALE' || gender === 'FEMALE')

  const save = () => run(async active => {
    if (!ready) return
    if (canSave && !canSave()) throw new Error('登录状态已变更，请重新打开宝宝档案')
    onBusy?.(true)
    try {
      const birthDate = initial && birthday === extractDateStr(initial.birthDate)
        ? initial.birthDate : parseDateAsBeijing(birthday).toISOString()
      const input: BabyInput = { name: name.trim(), birthDate, gender }
      if (initial) {
        await client.updateBaby(initial.id, input)
        if (active()) await onSaved(initial.id)
      } else {
        const id = createdId || await client.createBaby(input)
        if (!active()) return
        setCreatedId(id)
        await onSaved(id)
      }
    } finally {
      onBusy?.(false)
    }
  })

  return (
    <Box className="bf-form bf-baby-form">
      <Box className="bf-fields">
        <Field label="宝宝姓名" value={name} onChange={setName} disabled={locked} maxLength={50}
          autoFocus placeholder="请输入宝宝姓名" onSubmit={save} />
        <Field label="出生日期" value={birthday} onChange={setBirthday} disabled={locked} maxDate={today} placeholder="选择出生日期" />
        <Label className="bf-label">性别</Label>
        <Box className="bf-row bf-actions bf-gender">
          {(['MALE', 'FEMALE'] as const).map(value => (
            <Action key={value} className={gender === value ? 'bf-chosen' : ''} selected={gender === value}
              disabled={locked} onClick={() => setGender(value)}>
              <Icon name={value === 'MALE' ? 'Mars' : 'Venus'} size={17} />{value === 'MALE' ? '男宝' : '女宝'}
            </Action>
          ))}
        </Box>
        {birthday > today && <Feedback error>出生日期不能晚于今天</Feedback>}
        {createdId && !busy && <Feedback>宝宝档案已创建，重试只会切换宝宝。</Feedback>}
        {error && <Feedback error>{error}</Feedback>}
      </Box>
      <Box className="bf-form-footer">
        <Action className="bf-primary" disabled={busy || !ready} onClick={save}>
          {busy ? '保存中…' : initial ? '保存修改' : createdId ? '切换到新宝宝' : '保存并设为当前宝宝'}
        </Action>
      </Box>
    </Box>
  )
}

export function NicknameForm({ name, save, disabled }: {
  name: string; save: (name: string) => Promise<void>; disabled?: boolean
}) {
  const [draft, setDraft] = useState<string>()
  const { run, busy, error, message, reset } = useAction()
  const value = draft ?? name
  const locked = busy || disabled
  const changed = Boolean(value.trim()) && value.trim() !== name
  const submit = () => run(async active => {
    if (locked || !changed) return
    await save(value.trim())
    if (active()) setDraft(undefined)
    return '昵称已保存'
  })
  return (
    <Box className="bf-form bf-nickname">
      <Field label="家庭昵称" value={value} maxLength={50} disabled={locked} onSubmit={submit}
        onChange={next => { reset(); setDraft(next) }} placeholder="输入昵称" />
      {error && <Feedback error>{error}</Feedback>}
      {message && <Feedback>{message}</Feedback>}
      <Action className="bf-primary" disabled={!changed || locked} onClick={submit}>{busy ? '保存中…' : '保存昵称'}</Action>
    </Box>
  )
}

type Joined = Awaited<ReturnType<FamilyClient['acceptInvite']>>

export function JoinFamily({ client, initialCode, onJoined, login, user }: {
  client: FamilyClient
  initialCode?: string
  onJoined: (babyId: string) => Promise<void>
  login?: (code: string) => Promise<void>
  user?: Pick<User, 'name'>
}) {
  const [code, setCode] = useState(() => familyCode(initialCode))
  const [joined, setJoined] = useState<Joined>()
  const { busy, error, message, run, reset } = useAction()
  const valid = familyCode(code)
  const submit = () => run(async active => {
    if (!valid || busy) return
    if (login) return login(valid)
    const result = joined ?? await client.acceptInvite(valid)
    if (!active()) return
    setJoined(result)
    await onJoined(result.babyId)
    if (!active()) return
    setJoined(undefined)
    setCode('')
    return `${result.alreadyMember ? '已是家庭成员' : '已加入家庭'} · ${result.name}`
  })

  return (
    <Box className="bf-card bf-join">
      <Box className="bf-row bf-join-title"><Icon name="Link2" size={13} />使用邀请码加入</Box>
      <Box className="bf-row bf-join-fields">
        <Field label="家庭邀请码" value={code} maxLength={32} disabled={busy || Boolean(joined)} placeholder="输入 12 位邀请码"
          onChange={next => { reset(); setCode(next.trim()) }} onSubmit={submit} />
        <Action className="bf-join-button" disabled={busy || !valid} onClick={submit}>
          <Icon name="Check" size={13} />
          {busy ? '处理中…' : joined ? '切换宝宝' : login ? '先登录微信' : '加入'}
        </Action>
      </Box>
      {(login || code) && (
        <Label className="bf-muted">{login ? '登录后确认加入，或用邀请码创建新账号。'
          : `${user?.name ? `以「${user.name}」加入，` : ''}家庭成员将看到你的昵称和已绑定邮箱。`}</Label>
      )}
      {code && !valid && <Feedback error>邀请码由 12 位数字或字母 a–f 组成。</Feedback>}
      {joined && <Feedback>已加入「{joined.name}」，可以重试切换。</Feedback>}
      {error && <Feedback error>{error}</Feedback>}
      {message && <Feedback>{message}</Feedback>}
    </Box>
  )
}
