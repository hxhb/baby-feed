import { useRef, useState } from 'react'
import { Button, Text, View } from '@tarojs/components'
import Taro, { useDidShow } from '@tarojs/taro'
import { getBeijingTodayStr } from '@shared/beijing-date'
import { API_BASE_URL, apiRequest, errorMessage } from '@/services/api'
import { getSession, getSessionVersion, updateUser } from '@/services/storage'
import type { User } from '@/services/storage'
import './index.scss'

interface Baby {
  id: string
  name: string
  role: 'OWNER' | 'EDITOR' | 'VIEWER'
}

export default function HomePage() {
  const [today, setToday] = useState(getBeijingTodayStr)
  const [user, setUser] = useState<User | null>(() => getSession()?.user ?? null)
  const [babies, setBabies] = useState<Baby[]>([])
  const [loadingProfile, setLoadingProfile] = useState(false)
  const [profileError, setProfileError] = useState('')
  const [checking, setChecking] = useState(false)
  const [connection, setConnection] = useState('尚未检测')
  const latestLoad = useRef(0)

  async function loadProfile() {
    const loadId = ++latestLoad.current
    const session = getSession()
    const version = getSessionVersion()
    setUser(session?.user ?? null)
    setBabies([])
    setProfileError('')
    setLoadingProfile(false)
    if (!session) return

    setLoadingProfile(true)
    try {
      const [profile, babyList] = await Promise.all([
        apiRequest<User>('/api/user/profile'),
        apiRequest<Baby[]>('/api/babies'),
      ])
      if (loadId !== latestLoad.current || version !== getSessionVersion()) return
      if (profile?.id !== session.user.id || !Array.isArray(babyList)) throw new Error('家庭资料响应格式不正确')
      updateUser(profile, version)
      setUser(profile)
      setBabies(babyList)
    } catch (error) {
      if (loadId !== latestLoad.current) return
      if (version === getSessionVersion()) {
        setProfileError(errorMessage(error))
      } else {
        setUser(getSession()?.user ?? null)
      }
    } finally {
      if (loadId === latestLoad.current) setLoadingProfile(false)
    }
  }

  useDidShow(() => {
    setToday(getBeijingTodayStr())
    void loadProfile()
  })

  async function checkConnection() {
    setChecking(true)
    setConnection('正在检测…')
    try {
      const result = await apiRequest<{ allowRegistration: boolean }>('/api/site/registration-status', {
        skipAuth: true,
      })
      if (typeof result?.allowRegistration !== 'boolean') {
        throw new Error('后端响应格式不正确')
      }
      setConnection(`连接成功 · ${result.allowRegistration ? '开放注册' : '注册需邀请码'}`)
    } catch (error) {
      setConnection(errorMessage(error))
    } finally {
      setChecking(false)
    }
  }

  return (
    <View className='page'>
      <View className='card welcome-card'>
        <Text className='welcome-title'>Baby Feed</Text>
        <Text className='muted'>北京时间 · {today}</Text>
        <Text className='welcome-copy'>记录宝宝成长的每一天</Text>
      </View>

      <View className='card'>
        <Text className='heading'>后端联调</Text>
        <Text className='muted'>API 地址</Text>
        <Text className='detail'>{API_BASE_URL}</Text>
        <Text className='connection-status'>{connection}</Text>
        <Button className='action' disabled={checking} loading={checking} onClick={checkConnection}>
          后端连通性检测
        </Button>
      </View>

      <View className='card'>
        <Text className='heading'>家庭与宝宝</Text>
        {user ? (
          <>
            <Text className='detail'>{user.name || '微信用户'}</Text>
            {user.email && <Text className='muted'>{user.email}</Text>}
            {loadingProfile ? (
              <Text className='muted'>正在加载宝宝列表…</Text>
            ) : profileError ? (
              <Text className='error'>{profileError}</Text>
            ) : (
              <>
                <Text className='detail'>共 {babies.length} 位宝宝</Text>
                {babies.map(baby => (
                  <View className='baby-row' key={baby.id}>
                    <Text>{baby.name}</Text>
                    {baby.id === user.activeBabyId && <Text className='muted'>当前宝宝</Text>}
                  </View>
                ))}
              </>
            )}
            <Button className='action action-secondary' disabled={loadingProfile} onClick={loadProfile}>刷新资料</Button>
          </>
        ) : (
          <>
            <Text className='muted'>登录后查看你的家庭和宝宝资料</Text>
            <Button className='action' onClick={() => Taro.navigateTo({ url: '/pages/login/index' })}>微信登录</Button>
          </>
        )}
      </View>
    </View>
  )
}
