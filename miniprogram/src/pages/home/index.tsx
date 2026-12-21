import { Button, Text, View } from '@tarojs/components'
import Taro from '@tarojs/taro'
import { DayPanel } from '@shared/ui/DashboardDay'
import { BabyHeader as Profile } from '@shared/ui/BabyHeader'
import { BabyActions, BabyHeader, Brand } from '@/components/Household'
import { useHousehold } from '@/hooks/useHousehold'
import { apiRequest } from '@/services/api'

export default function HomePage() {
  const state = useHousehold()
  const current = state.household?.current
  return (
    <View className='page'>
      <Brand />
      {!state.loading && current && state.household
        ? <DayPanel key={current.id} babyId={current.id} request={apiRequest}
            header={<Profile babies={state.household.babies} current={current} choose={state.choose} />} />
        : <BabyHeader state={state} />}
      {Boolean(state.household?.babies.length) && (
        <View className='card'>
          <Button className='row between plain' onClick={() => Taro.switchTab({ url: '/pages/family/index' })}>
            <Text>家庭共享</Text><Text className='muted'>查看成员与邀请 ›</Text>
          </Button>
          <BabyActions />
        </View>
      )}
    </View>
  )
}
