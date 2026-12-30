'use client'

import { useEffect, useState } from 'react'
import { signIn } from 'next-auth/react'
import { useRouter } from 'next/navigation'
import Link from 'next/link'
import Image from 'next/image'
import { safeLoginReturnPath } from '@/lib/timeline-location'

type LoginClientProps = {
  allowRegistration: boolean
  callbackUrl?: string
}

export default function LoginClient({ allowRegistration, callbackUrl }: LoginClientProps) {
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [error, setError] = useState('')
  const [loading, setLoading] = useState(false)
  const [isRegistrationAllowed, setIsRegistrationAllowed] = useState(allowRegistration)
  const router = useRouter()

  useEffect(() => {
    let isMounted = true

    const syncRegistrationStatus = async () => {
      try {
        const response = await fetch('/api/site/registration-status', {
          cache: 'no-store',
        })

        if (!response.ok) {
          return
        }

        const data = await response.json()
        if (isMounted && typeof data.allowRegistration === 'boolean') {
          setIsRegistrationAllowed(data.allowRegistration)
        }
      } catch (err) {
        console.error('sync registration status error:', err)
      }
    }

    syncRegistrationStatus()

    return () => {
      isMounted = false
    }
  }, [])

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault()
    setError('')
    setLoading(true)

    try {
      const returnPath = safeLoginReturnPath(callbackUrl, window.location.origin)
      const result = await signIn('credentials', {
        email,
        password,
        redirect: false,
        callbackUrl: returnPath,
      })

      if (result?.error) {
        if (result.error === 'CredentialsSignin') {
          setError('邮箱或密码错误')
        } else {
          setError(`登录失败: ${result.error}`)
        }
      } else if (result?.ok) {
        router.replace(returnPath)
        router.refresh()
      } else {
        setError('登录异常，请重试')
      }
    } catch (err) {
      console.error('login error:', err)
      setError(`登录失败: ${err instanceof Error ? err.message : '请重试'}`)
    } finally {
      setLoading(false)
    }
  }

  return (
    <div className="flex items-center justify-center auth-bg px-6 py-10">
      <div className="w-full max-w-sm space-y-10">
        {/* Logo */}
        <div className="text-center">
          <Image className="mx-auto mb-3 h-16 w-16" src="/icon.svg" alt="" width={64} height={64} priority />
          <h1 className="text-2xl font-extrabold text-stone-800 tracking-tight">Baby Feed</h1>
          <p className="text-stone-500 mt-1 text-sm mb-4">宝宝喂养与成长日记</p>
        </div>

        {/* 表单卡片 */}
        <form
          onSubmit={handleSubmit}
          className="bg-white/95 p-6 sm:p-8 rounded-card shadow-card border border-orange-100 auth-card-animate"
        >
          <div className="space-y-5">
            <div>
              <label htmlFor="email" className="block text-sm font-medium text-stone-700 mb-1.5">
                邮箱
              </label>
              <input
                id="email"
                type="email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                required
                className="w-full px-4 py-3 border border-orange-100 rounded-element bg-orange-50/30 text-stone-900 placeholder:text-stone-400 focus:ring-2 focus:ring-brand-500/25 focus:border-brand-500 focus:bg-white outline-none transition-all duration-200"
                placeholder="请输入邮箱"
                autoComplete="email"
              />
            </div>

            <div>
              <label htmlFor="password" className="block text-sm font-medium text-stone-700 mb-1.5">
                密码
              </label>
              <input
                id="password"
                type="password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                required
                className="w-full px-4 py-3 border border-orange-100 rounded-element bg-orange-50/30 text-stone-900 placeholder:text-stone-400 focus:ring-2 focus:ring-brand-500/25 focus:border-brand-500 focus:bg-white outline-none transition-all duration-200"
                placeholder="请输入密码"
                autoComplete="current-password"
              />
            </div>
          </div>

          {error && (
            <div className="mt-4 text-red-500 text-sm text-center bg-red-50 border border-red-100 p-3 rounded-element">
              {error}
            </div>
          )}

          {/* 操作区 */}
          <div className="mt-7">
            <button
              type="submit"
              disabled={loading}
              className="w-full py-3 px-4 gradient-primary text-white font-semibold rounded-button shadow-elevated transition-all duration-200 hover:opacity-90 active:scale-[0.98] disabled:opacity-50 disabled:cursor-not-allowed disabled:active:scale-100"
            >
              {loading ? '登录中...' : '登录'}
            </button>

            {isRegistrationAllowed && (
              <p className="mt-4 text-center text-sm text-stone-500">
                还没有账号？
                <Link href="/register" className="text-brand-600 hover:text-brand-500 font-medium ml-1">
                  立即注册
                </Link>
              </p>
            )}
          </div>
        </form>
      </div>
    </div>
  )
}
