import { Text, View } from '@tarojs/components'

export default function TimelinePage() {
  return (
    <View className='page'>
      <View className='card'>
        <Text className='heading'>宝宝时间轴</Text>
        <Text className='muted'>喂养、睡眠与健康记录将在这里按时间展示。</Text>
      </View>
    </View>
  )
}
