import { useEffect, useState } from 'react'
import { Button, Input, Text, View } from '@tarojs/components'
import Taro, { useRouter } from '@tarojs/taro'
import { apiRequest, errorMessage } from '@/services/api'
import { familyCode, invitationPath } from '@/services/family'
import { Brand } from '@/components/Household'
import { wechatBindExisting, wechatLogin, wechatRegister } from '@/services/auth'
import './index.scss'

export default function LoginPage() {
  const { params } = useRouter()
  const [bindTicket, setBindTicket] = useState('')
  const [mode, setMode] = useState<'register' | 'bind'>('register')
  const [name, setName] = useState('')
  const [inviteCode, setInviteCode] = useState(() => familyCode(params.code))
  const [closed, setClosed] = useState(false)
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  useEffect(() => {
    apiRequest<{ allowRegistration: boolean }>('/api/site/registration-status', { skipAuth: true })
      .then(status => setClosed(status.allowRegistration === false))
      .catch(() => undefined)
  }, [])

  async function finish(existing: boolean) {
    if (existing && familyCode(inviteCode)) {
      await Taro.redirectTo({ url: invitationPath(inviteCode) })
    } else {
      await Taro.switchTab({ url: '/pages/home/index' })
    }
  }

  async function login() {
    setBusy(true)
    setError('')
    try {
      const result = await wechatLogin()
      if (result.status === 'bind-required') {
        setBindTicket(result.bindTicket)
      } else {
        await finish(true)
      }
    } catch (loginError) {
      setError(errorMessage(loginError))
    } finally {
      setBusy(false)
    }
  }

  async function submit() {
    if (mode === 'register' && closed && !inviteCode.trim()) {
      setError('当前注册需要家庭或管理员邀请码')
      return
    }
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
      await finish(mode === 'bind')
    } catch (submitError) {
      setError(errorMessage(submitError))
    } finally {
      setBusy(false)
    }
  }

  return (
    <View className='page login-page'>
      <Brand />
      <View className='card'>
        <Text className='heading'>欢迎来到 Baby Feed</Text>
        {!bindTicket ? (
          <>
            <Text className='muted'>{inviteCode ? '已收到家庭邀请，登录后即可继续。' : '已有网页版账号？首次微信登录后选择绑定，即可继续使用原来的档案。'}</Text>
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
                <Text className='field-label'>邀请码（{closed ? '必填' : '选填'}）</Text>
                <Input className='field' value={inviteCode} maxlength={32} disabled={busy} placeholder='家庭或管理员邀请码' onInput={event => setInviteCode(event.detail.value)} />
                {familyCode(inviteCode) && <Text className='caption'>注册后直接加入该家庭，家人可以看到你的昵称。</Text>}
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
              {mode === 'register' ? (familyCode(inviteCode) ? '创建账号并加入家庭' : '创建账号') : '确认绑定'}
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
