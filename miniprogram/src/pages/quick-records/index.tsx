import { useState } from 'react'
import { View } from '@tarojs/components'
import Taro, { useDidShow } from '@tarojs/taro'
import { ShortcutPreferences } from '@shared/ui/QuickRecords'
import { apiRequest } from '@/services/api'
import { getSession } from '@/services/storage'

export default function QuickRecordsPage() {
  const [owner, setOwner] = useState(getSession()?.user.id)
  useDidShow(() => {
    const session = getSession()
    setOwner(session?.user.id)
    if (!session) void Taro.redirectTo({ url: '/pages/login/index' })
  })
  return <View className='page'>
    {owner && <ShortcutPreferences key={owner} request={apiRequest} onSaved={() => {
      void Taro.navigateBack().catch(() => Taro.switchTab({ url: '/pages/home/index' }))
      void Taro.showToast({ title: '快捷记录已保存', icon: 'none' })
    }} />}
  </View>
}
