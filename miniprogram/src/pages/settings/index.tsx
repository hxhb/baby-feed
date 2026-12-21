import { useState } from 'react'
import { Button, Text, View } from '@tarojs/components'
import Taro, { useDidShow } from '@tarojs/taro'
import { API_BASE_URL, errorMessage } from '@/services/api'
import { wechatLogout } from '@/services/auth'
import { getSession } from '@/services/storage'

export default function SettingsPage() {
  const [session, setSession] = useState(getSession)
  const [loggingOut, setLoggingOut] = useState(false)
  const [error, setError] = useState('')

  useDidShow(() => {
    setSession(getSession())
    setError('')
  })

  async function logout() {
    setLoggingOut(true)
    setError('')
    try {
      await wechatLogout()
    } catch (logoutError) {
      setError(errorMessage(logoutError))
    } finally {
      setSession(getSession())
      setLoggingOut(false)
    }
  }

  async function copyAddress() {
    try {
      await Taro.setClipboardData({ data: API_BASE_URL })
    } catch (copyError) {
      setError(errorMessage(copyError))
    }
  }

  return (
    <View className='page'>
      <View className='card'>
        <Text className='heading'>当前登录信息</Text>
        {session ? (
          <>
            <Text className='detail'>{session.user.name || '微信用户'}</Text>
            <Text className='muted'>{session.user.email || '尚未绑定邮箱'}</Text>
            <Text className='detail'>当前宝宝 ID：{session.activeBabyId || '未选择'}</Text>
            <Button className='action action-secondary' disabled={loggingOut} loading={loggingOut} onClick={logout}>
              退出登录
            </Button>
          </>
        ) : (
          <>
            <Text className='muted'>未登录</Text>
            <Button className='action' onClick={() => Taro.navigateTo({ url: '/pages/login/index' })}>微信登录</Button>
          </>
        )}
        {error && <Text className='error'>{error}</Text>}
      </View>
      <View className='card'>
        <Text className='heading'>联调地址</Text>
        <Text className='detail'>{API_BASE_URL}</Text>
        <Button className='action action-secondary' onClick={copyAddress}>复制联调地址</Button>
      </View>
    </View>
  )
}
