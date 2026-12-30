import { Text, View } from '@tarojs/components'
import Taro from '@tarojs/taro'
import { useState } from 'react'
import { BabyForm } from '@shared/ui/ProfileForms'
import { client, selectBaby } from '@/services/family'
import { getSessionVersion } from '@/services/storage'

export default function BabyPage() {
  const [version] = useState(getSessionVersion)
  return (
    <View className='page'>
      <View className='bf-card'>
        <Text className='bf-heading'>宝宝档案</Text>
        <Text className='bf-muted'>用小名就好。生日用于显示月龄和出生天数。</Text>
        <BabyForm client={client} canSave={() => version === getSessionVersion()} onSaved={async id => {
          await selectBaby(id)
          await Taro.switchTab({ url: '/pages/home/index' })
        }} />
      </View>
    </View>
  )
}
