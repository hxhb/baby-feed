import { useState } from 'react'
import { Button, View } from '@tarojs/components'
import Taro, { useDidShow, useRouter } from '@tarojs/taro'
import { JoinFamily } from '@shared/ui/ProfileForms'
import { Brand } from '@/components/Household'
import { getSession } from '@/services/storage'
import { client, selectBaby } from '@/services/family'

export default function JoinPage() {
  const { params } = useRouter()
  const [user, setUser] = useState(getSession()?.user)
  useDidShow(() => { setUser(getSession()?.user) })
  return (
    <View className='page'>
      <Brand />
      <JoinFamily key={user?.id ?? 'guest'} client={client} user={user} initialCode={params.code}
        login={user ? undefined : async code => { await Taro.redirectTo({ url: `/pages/login/index?code=${code}` }) }}
        onJoined={async id => {
          await selectBaby(id)
          await Taro.switchTab({ url: '/pages/family/index' })
        }} />
      <Button className='action action-secondary' onClick={() => Taro.switchTab({ url: '/pages/home/index' })}>返回首页</Button>
    </View>
  )
}
