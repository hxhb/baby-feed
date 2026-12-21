import { useState } from 'react'
import { Button, Input, Text, View } from '@tarojs/components'
import Taro from '@tarojs/taro'
import { errorMessage } from '@/services/api'
import { wechatBindExisting, wechatLogin, wechatRegister } from '@/services/auth'
import './index.scss'

export default function LoginPage() {
  const [bindTicket, setBindTicket] = useState('')
  const [mode, setMode] = useState<'register' | 'bind'>('register')
  const [name, setName] = useState('')
  const [inviteCode, setInviteCode] = useState('')
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')

  async function login() {
    setBusy(true)
    setError('')
    try {
      const result = await wechatLogin()
      if (result.status === 'bind-required') {
        setBindTicket(result.bindTicket)
      } else {
        await Taro.switchTab({ url: '/pages/home/index' })
      }
    } catch (loginError) {
      setError(errorMessage(loginError))
    } finally {
      setBusy(false)
    }
  }

  async function submit() {
    if (mode === 'bind' && (!email.trim() || !password)) {
      setError('请输入账号邮箱和密码')
      return
    }
    setBusy(true)
    setError('')
    try {
      if (mode === 'register') {
        await wechatRegister({ bindTicket, name: name.trim(), inviteCode: inviteCode.trim() || undefined })
      } else {
        await wechatBindExisting({ bindTicket, email: email.trim(), password })
      }
      setPassword('')
      await Taro.switchTab({ url: '/pages/home/index' })
    } catch (submitError) {
      setError(errorMessage(submitError))
    } finally {
      setBusy(false)
    }
  }

  return (
    <View className='page login-page'>
      <View className='card'>
        <Text className='heading'>欢迎来到 Baby Feed</Text>
        {!bindTicket ? (
          <>
            <Text className='muted'>使用微信登录，开始记录宝宝的成长。</Text>
            <Button className='action' disabled={busy} loading={busy} onClick={login}>微信一键登录</Button>
          </>
        ) : (
          <>
            <Text className='muted'>请创建新账号或绑定你的 Baby Feed 邮箱账号。</Text>
            <View className='login-tabs'>
              <Button
                className={`login-tab ${mode === 'register' ? 'selected' : ''}`}
                disabled={busy}
                onClick={() => {
                  setMode('register')
                  setError('')
                  setPassword('')
                }}
              >
                创建新账号
              </Button>
              <Button
                className={`login-tab ${mode === 'bind' ? 'selected' : ''}`}
                disabled={busy}
                onClick={() => {
                  setMode('bind')
                  setError('')
                }}
              >
                绑定已有邮箱账号
              </Button>
            </View>
            {mode === 'register' ? (
              <>
                <Text className='field-label'>昵称</Text>
                <Input className='field' value={name} disabled={busy} maxlength={50} placeholder='微信用户' onInput={event => setName(event.detail.value)} />
                <Text className='field-label'>家庭邀请码（选填）</Text>
                <Input className='field' value={inviteCode} disabled={busy} placeholder='输入家庭邀请码' onInput={event => setInviteCode(event.detail.value)} />
              </>
            ) : (
              <>
                <Text className='field-label'>邮箱</Text>
                <Input className='field' type='text' value={email} disabled={busy} placeholder='输入邮箱' onInput={event => setEmail(event.detail.value)} />
                <Text className='field-label'>密码</Text>
                <Input className='field' password value={password} disabled={busy} placeholder='输入密码' onInput={event => setPassword(event.detail.value)} />
              </>
            )}
            <Button className='action' disabled={busy} loading={busy} onClick={submit}>
              {mode === 'register' ? '创建账号' : '确认绑定'}
            </Button>
            <Button
              className='action action-secondary'
              disabled={busy}
              onClick={() => {
                setBindTicket('')
                setError('')
                setPassword('')
              }}
            >
              重新微信登录
            </Button>
          </>
        )}
        {error && <Text className='error'>{error}</Text>}
      </View>
    </View>
  )
}
