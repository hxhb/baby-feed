import { Button, View } from '@tarojs/components'
import { useEffect, useRef } from 'react'
import Taro, { useShareAppMessage } from '@tarojs/taro'
import { FamilyPanel } from '@shared/ui/FamilyPanel'
import { BabyActions, BabyHeader } from '@/components/Household'
import { useHousehold } from '@/hooks/useHousehold'
import { client, invitationPath, inviteAvailable, roleLabels, type Invite } from '@/services/family'

function ShareInvite({ invite, disabled, registry }: { invite: Invite; disabled: boolean; registry: Map<string, Invite> }) {
  useEffect(() => {
    if (disabled) return
    registry.set(invite.id, invite)
    return () => { registry.delete(invite.id) }
  }, [disabled, invite, registry])
  return <Button className='bf-button' openType='share' data-invite-id={invite.id} disabled={disabled}>发给家人</Button>
}

export default function FamilyPage() {
  const state = useHousehold()
  const current = state.household?.current
  const invites = useRef(new Map<string, Invite>())
  useShareAppMessage(({ from, target }) => {
    const id = (target as { dataset?: { inviteId?: string } })?.dataset?.inviteId
    const invite = id && invites.current.get(id)
    const valid = from === 'button' && current?.role === 'OWNER' && invite && inviteAvailable(invite)
    return {
      title: valid ? `邀请你加入 Baby Feed 家庭 · ${roleLabels[invite.role]}` : 'Baby Feed · 和家人一起照顾宝宝',
      path: valid ? invitationPath(invite.code) : '/pages/home/index',
      imageUrl: '/assets/brand.png',
    }
  })
  return (
    <View className='page'>
      <BabyHeader state={state} />
      {current && !state.loading && <FamilyPanel baby={current} client={client} onChanged={state.refresh}
        copy={async code => { await Taro.setClipboardData({ data: code }) }}
        share={(invite, disabled) => (
          <ShareInvite invite={invite} disabled={disabled} registry={invites.current} />
        )} />}
      {Boolean(state.household?.babies.length) && <BabyActions />}
    </View>
  )
}
