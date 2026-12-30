import { Text, View } from '@tarojs/components'

export default function StatsPage() {
  return (
    <View className='page'>
      <View className='card'>
        <Text className='heading'>成长统计</Text>
        <Text className='muted'>宝宝的喂养趋势、睡眠和成长曲线将在这里展示。</Text>
      </View>
    </View>
  )
}
