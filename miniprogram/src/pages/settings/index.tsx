import { useRef, useState } from 'react'
import { Button, Text, View } from '@tarojs/components'
import { NicknameForm } from '@shared/ui/ProfileForms'
import Taro, { useDidHide, useDidShow } from '@tarojs/taro'
import { API_BASE_URL, apiRequest, errorMessage } from '@/services/api'
import { wechatLogout } from '@/services/auth'
import { getSession, getSessionVersion, updateUser } from '@/services/storage'
import { getProfile, updateProfile } from '@/services/family'
import { Brand } from '@/components/Household'

export default function SettingsPage() {
  const [session, setSession] = useState(getSession)
  const [loggingOut, setLoggingOut] = useState(false)
  const [error, setError] = useState('')
  const [saving, setSaving] = useState(false)
  const [connection, setConnection] = useState('')
  const [showTools, setShowTools] = useState(false)
  const sequence = useRef(0)

  useDidHide(() => { sequence.current++ })
  useDidShow(() => {
    const request = ++sequence.current
    const saved = getSession()
    setSession(saved)
    setError('')
    if (!saved) return
    const version = getSessionVersion()
    void getProfile().then(user => {
      if (request !== sequence.current || getSessionVersion() !== version || user?.id !== saved.user.id) return
      updateUser(user, version)
      setSession(getSession())
    }).catch(failure => {
      if (request === sequence.current) setError(errorMessage(failure))
    })
  })

  async function saveName(name: string) {
    if (!session || getSession()?.user.id !== session.user.id) throw new Error('登录状态已变更')
    sequence.current++
    const version = getSessionVersion()
    setSaving(true)
    setError('')
    try {
      const changed = await updateProfile({ name })
      if (changed?.id !== session.user.id) throw new Error('资料保存失败，请重新加载')
      updateUser({ ...session.user, ...changed }, version)
      setSession(getSession())
    } finally {
      setSaving(false)
    }
  }

  async function checkConnection() {
    setConnection('正在检测…')
    try {
      const result = await apiRequest<{ allowRegistration: boolean }>('/api/site/registration-status', { skipAuth: true })
      if (typeof result?.allowRegistration !== 'boolean') throw new Error('后端响应格式不正确')
      setConnection(`连接成功 · ${result.allowRegistration ? '开放注册' : '注册需邀请码'}`)
    } catch (failure) {
      setConnection(errorMessage(failure))
    }
  }

  async function logout() {
    const result = await Taro.showModal({ title: '退出登录', content: '再次使用时需要重新微信登录。家庭档案和记录会保留。' })
    if (!result.confirm) return
    setLoggingOut(true)
    setError('')
    try {
      await wechatLogout()
    } catch (logoutError) {
      setError(`已退出本机，服务端注销未确认。${errorMessage(logoutError)}`)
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
      <Brand />
      <View className='card'>
        <Text className='heading'>我的账号</Text>
        {session ? (
          <>
            <Text className='muted'>{session.user.email || '微信账号 · 尚未绑定邮箱'}</Text>
            {typeof session.user.wechatBound === 'boolean' && <Text className='caption'>
              {session.user.wechatBound ? '已绑定微信' : '未绑定当前小程序'} · {session.user.hasPassword ? '已设置密码' : '未设置密码'}
            </Text>}
            <NicknameForm key={session.user.id} name={session.user.name} disabled={loggingOut} save={saveName} />
            <Button className='action action-secondary' onClick={() => Taro.navigateTo({ url: '/pages/quick-records/index' })}>快捷记录管理</Button>
            <Button className='action action-secondary' onClick={() => Taro.switchTab({ url: '/pages/family/index' })}>管理家庭与宝宝</Button>
            <Button className='action action-secondary danger' disabled={loggingOut || saving} loading={loggingOut} onClick={logout}>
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
        <Button className='row between plain' onClick={() => setShowTools(!showTools)}>
          <Text>服务连接</Text><Text className='muted'>{showTools ? '收起' : '查看与检测 ›'}</Text>
        </Button>
        {showTools && <>
          <Text className='detail'>{API_BASE_URL}</Text>
          {connection && <Text className='caption'>{connection}</Text>}
          <View className='row actions'>
            <Button className='chip' onClick={checkConnection}>检测连接</Button>
            <Button className='chip' onClick={copyAddress}>复制地址</Button>
          </View>
        </>}
      </View>
    </View>
  )
}
