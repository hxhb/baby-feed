import { Button, Image, Text, View } from '@tarojs/components'
import Taro from '@tarojs/taro'
import { BabyHeader as SharedBabyHeader } from '@shared/ui/BabyHeader'
import type { useHousehold } from '../hooks/useHousehold'
import { roleLabels } from '../services/family'

type State = ReturnType<typeof useHousehold>

export function Brand() {
  return (
    <View className='row brand'>
      <Image className='brand-icon' src='/assets/brand.png' />
      <Text>Baby Feed</Text>
    </View>
  )
}

export function BabyActions() {
  return (
    <View className='row actions'>
      <Button className='action' onClick={() => Taro.navigateTo({ url: '/pages/baby/index' })}>添加宝宝</Button>
      <Button className='action action-secondary' onClick={() => Taro.navigateTo({ url: '/pages/join/index' })}>加入家庭</Button>
    </View>
  )
}

export function BabyHeader({ state }: { state: State }) {
  const { household, loggedIn, error, loading, refresh, choose } = state
  if (loading) return <View className='card muted'>正在读取家庭资料…</View>
  if (!loggedIn) return (
    <View className='card hero'>
      <Text className='title'>和家人一起照顾宝宝</Text>
      <Text className='muted'>登录后添加宝宝，或用家人发来的邀请码加入已有家庭。</Text>
      <Button className='action' onClick={() => Taro.navigateTo({ url: '/pages/login/index' })}>微信登录</Button>
      <Button className='action action-secondary' onClick={() => Taro.navigateTo({ url: '/pages/join/index' })}>我有家庭邀请码</Button>
    </View>
  )
  if (error || !household) return (
    <View className='card'>
      <Text className='error'>{error || '暂时无法读取家庭资料'}</Text>
      <Button className='action action-secondary' onClick={() => refresh()}>重新加载</Button>
    </View>
  )
  const { babies, current } = household
  if (!babies.length) return (
    <View className='card hero'>
      <Text className='title'>欢迎，{household.user.name || '微信用户'}</Text>
      <Text className='muted'>为宝宝创建第一份档案。家人已建档的话，直接加入就好。</Text>
      <BabyActions />
    </View>
  )
  return (
    <View className='card hero'>
      <SharedBabyHeader babies={babies} current={current} choose={choose} />
      {current && <Text className='caption'>{roleLabels[current.role]}　·　{current.memberCount} 位家庭成员</Text>}
    </View>
  )
}
