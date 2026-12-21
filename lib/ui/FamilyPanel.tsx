import { useEffect, useState, type ReactNode } from 'react'
import { Action, Box, Choice, Feedback, Field, Label, confirmAction } from '@platform/ui'
import { BABY_ROLES, inviteAvailable, roleLabels, type Family, type Invite, type InviteRole, type Member } from '../family'
import type { FamilyClient } from '../family-client'
import { getBeijingDateStr, getBeijingTimeStr } from '../beijing-date'
import { useAction } from './use-action'

const roles = [...BABY_ROLES].reverse()
const periods = [1, 3, 7, 14, 30]
const inviteRoles: InviteRole[] = ['VIEWER', 'EDITOR']
type PanelProps = {
  baby: { id: string; name: string }
  client: FamilyClient
  copy: (code: string) => Promise<void>
  share?: (invite: Invite, disabled: boolean) => ReactNode
  onChanged: () => void
}
type Actions = PanelProps & {
  busy: boolean
  run: ReturnType<typeof useAction>['run']
  reload: () => void
}

export function MemberRow({ member, canManage, actions }: {
  member: Member; canManage: boolean; actions: Actions
}) {
  const { baby, client, busy, run, reload, onChanged } = actions
  const [editing, setEditing] = useState(false)
  const [label, setLabel] = useState('')
  const removeLabel = member.isMe ? '退出家庭' : '移除成员'

  const changeRole = (index: number) => run(async active => {
    const role = roles[index]
    if (!role || role === member.role) return
    const warning = role === 'OWNER' ? '所有者可以管理成员和删除宝宝。'
      : member.role === 'OWNER' ? '该成员签发的邀请码会被撤销。' : ''
    const confirmed = await confirmAction('修改家庭权限', `将「${member.name}」改为${roleLabels[role]}？${warning}`)
    if (!confirmed || !active()) return
    await client.editMember(baby.id, member.userId, { role })
    if (active()) {
      reload()
      if (member.isMe) onChanged()
    }
    return '权限已更新'
  })
  const remove = () => run(async active => {
    const description = member.isMe ? `退出后将无法查看「${baby.name}」的记录，已有记录会保留。`
      : `移除「${member.name}」后，对方无法继续查看「${baby.name}」的记录。`
    if (!await confirmAction(removeLabel, description) || !active()) return
    await client.removeMember(baby.id, member.userId)
    if (active()) {
      if (!member.isMe) reload()
      onChanged()
    }
    return member.isMe ? '已退出家庭' : '已移除成员'
  })
  const save = () => run(async active => {
    await client.editMember(baby.id, member.userId, { relationLabel: label.trim() || null })
    if (active()) reload()
    return '称谓已更新'
  })

  return (
    <Box className="bf-item">
      <Box className="bf-row">
        <Label className="bf-avatar">{Array.from(member.name)[0]}</Label>
        <Box className="bf-grow">
          <Label className="bf-strong">{member.name}{member.isMe ? '（我）' : ''}</Label>
          <Label className="bf-muted">{member.relationLabel ? `${member.relationLabel} · ` : ''}{roleLabels[member.role]}</Label>
        </Box>
        {canManage && <Choice label={`修改${member.name}的权限`} options={roles.map(role => roleLabels[role])}
          index={roles.indexOf(member.role)} onChange={changeRole} disabled={busy} />}
      </Box>
      {editing && canManage ? (
        <Box>
          <Field label="家庭称谓" value={label} onChange={setLabel} maxLength={20} disabled={busy}
            placeholder="如爸爸、外婆，留空清除" onSubmit={save} />
          <Box className="bf-row bf-actions">
            <Action disabled={busy} onClick={() => setEditing(false)}>取消</Action>
            <Action disabled={busy} onClick={save}>保存称谓</Action>
          </Box>
        </Box>
      ) : (canManage || member.isMe) && (
        <Box className="bf-row bf-end">
          {canManage && <Action className="bf-link" disabled={busy} onClick={() => {
            setLabel(member.relationLabel ?? '')
            setEditing(true)
          }}>修改称谓</Action>}
          <Action className="bf-link bf-danger" disabled={busy} onClick={remove}>{removeLabel}</Action>
        </Box>
      )}
    </Box>
  )
}

export function InvitationList({ invites, actions }: { invites: Invite[]; actions: Actions }) {
  const { client, baby, run, busy, reload, copy, share } = actions
  const [role, setRole] = useState<InviteRole>('VIEWER')
  const [days, setDays] = useState(7)
  const now = Date.now()
  return (
    <Box className="bf-card">
      <Label className="bf-heading">邀请家人</Label>
      <Box className="bf-row bf-actions">
        {inviteRoles.map(value => (
          <Action key={value} className={role === value ? 'bf-chosen' : ''} selected={role === value}
            disabled={busy} onClick={() => setRole(value)}>{roleLabels[value]}</Action>
        ))}
      </Box>
      <Label className="bf-muted">{role === 'VIEWER' ? '能查看宝宝的记录，不能修改。' : '能查看、新增、修改和删除宝宝的记录。'}</Label>
      <Box className="bf-row bf-item">
        <Label className="bf-grow">有效期</Label>
        <Choice label="邀请码有效期" disabled={busy} options={periods.map(period => `${period} 天`)}
          index={periods.indexOf(days)} onChange={index => setDays(periods[index])} />
      </Box>
      <Action className="bf-primary" disabled={busy} onClick={() => run(async active => {
        await client.createInvite(baby.id, role, days)
        if (active()) reload()
        return '已生成邀请码'
      })}>生成邀请码</Action>
      <Label className="bf-muted">有效期内可多人使用，请只发给信任的家人。</Label>
      {invites.filter(invite => inviteAvailable(invite, now)).map(invite => (
        <Box key={invite.id} className="bf-item">
          <Box className="bf-row">
            <Label className="bf-strong bf-grow">{invite.code}</Label>
            <Label className="bf-muted">{roleLabels[invite.role]} · 已用 {invite.usedCount} 次</Label>
          </Box>
          {invite.expiresAt && <Label className="bf-muted">北京时间 {getBeijingDateStr(invite.expiresAt)} {getBeijingTimeStr(invite.expiresAt)} 到期</Label>}
          <Box className="bf-row bf-actions">
            {share?.(invite, busy)}
            <Action disabled={busy} onClick={() => run(async () => {
              if (!inviteAvailable(invite)) throw new Error('邀请码已过期')
              await copy(invite.code)
            })}>复制</Action>
            <Action className="bf-danger" disabled={busy} onClick={() => run(async active => {
              if (!await confirmAction('撤销邀请码', '撤销后此码立即失效，已加入的成员不受影响。') || !active()) return
              await client.revokeInvite(baby.id, invite.id)
              if (active()) reload()
              return '已撤销邀请码'
            })}>撤销</Action>
          </Box>
        </Box>
      ))}
    </Box>
  )
}

function FamilyDetails(props: PanelProps) {
  const { baby, client } = props
  const [family, setFamily] = useState<Family>()
  const [failure, setFailure] = useState('')
  const [revision, setRevision] = useState(0)
  const action = useAction()
  const reload = () => setRevision(value => value + 1)
  const actions = { ...props, busy: action.busy, run: action.run, reload }

  useEffect(() => {
    let active = true
    setFamily(undefined)
    setFailure('')
    client.loadFamily(baby.id).then(data => {
      if (active) setFamily(data)
    }).catch(error => {
      if (active) setFailure(error instanceof Error ? error.message : '加载成员失败')
    })
    return () => { active = false }
  }, [client, baby.id, revision])

  return (
    <Box className="bf-stack">
      {action.error && <Feedback error>{action.error}</Feedback>}
      {action.message && <Feedback>{action.message}</Feedback>}
      {failure ? (
        <Box className="bf-card">
          <Feedback error>{failure}</Feedback>
          <Action onClick={reload}>重新加载</Action>
        </Box>
      ) : !family ? <Label className="bf-muted">正在读取家庭成员…</Label> : (
        <>
          <Box className="bf-card">
            <Label className="bf-heading">家庭成员 · {family.members.length}</Label>
            {family.members.map(member => <MemberRow key={member.userId} member={member} canManage={family.canManage} actions={actions} />)}
          </Box>
          {family.canManage && <InvitationList invites={family.invites} actions={actions} />}
        </>
      )}
    </Box>
  )
}

export function FamilyPanel(props: PanelProps) {
  return <FamilyDetails key={props.baby.id} {...props} />
}
