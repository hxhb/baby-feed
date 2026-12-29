'use client'

import { useEffect, useCallback, useState } from 'react'
import { useSession, signOut } from 'next-auth/react'
import Link from 'next/link'
import Image from 'next/image'
import { usePathname, useRouter } from 'next/navigation'
import {
  Home,
  Calendar,
  PlusCircle,
  BarChart2,
  Settings,
  LogOut
} from 'lucide-react'
import { useRecordComposer } from '@/components/RecordComposerProvider'
import { useCurrentPageBaby } from '@/components/PageBabyContext'
import { babyNavigationHref } from '@/lib/stats-navigation'
import { clearPrivateClientState } from '@/lib/client-cache'

const navItems = [
  { href: '/', label: '首页', icon: Home },
  { href: '/timeline', label: '时间轴', icon: Calendar },
  { href: '/add', label: '记录', icon: PlusCircle },
  { href: '/stats', label: '统计', icon: BarChart2 },
  { href: '/settings', label: '设置', icon: Settings },
]

const authRoutes = new Set(['/login', '/register'])

export default function Navbar() {
  const { data: session, status } = useSession()
  const [isSigningOut, setIsSigningOut] = useState(false)
  const pathname = usePathname()
  const router = useRouter()
  const { isOpen: isRecordComposerOpen, openComposer } = useRecordComposer()
  const babyId = useCurrentPageBaby()
  const isAuthPage = authRoutes.has(pathname)
  const shouldShowNavbar = status === 'authenticated' && !!session && !isAuthPage && !isSigningOut

  const prefetchRoute = useCallback((href: string) => {
    if (href === pathname || href === '/add') {
      return
    }

    router.prefetch(babyNavigationHref(href, babyId))
  }, [babyId, pathname, router])

  useEffect(() => {
    if (status !== 'authenticated') {
      setIsSigningOut(false)
    }
  }, [status])

  useEffect(() => {
    if (!shouldShowNavbar) {
      return
    }

    const warmRoutes = () => {
      navItems.forEach((item) => {
        prefetchRoute(item.href)
      })
    }

    const timeoutId = window.setTimeout(warmRoutes, 150)

    return () => {
      window.clearTimeout(timeoutId)
    }
  }, [prefetchRoute, shouldShowNavbar])

  const handleSignOut = async () => {
    try {
      setIsSigningOut(true)
      await clearPrivateClientState()
      await signOut({ callbackUrl: '/login' })
    } catch (error) {
      console.error('Sign out failed:', error)
      setIsSigningOut(false)
    }
  }

  if (!shouldShowNavbar) return null

  return (
    <>
      <nav className="hidden md:block sticky top-0 z-50 border-b border-orange-100/90 bg-[color:var(--surface-glass)] backdrop-blur-md shadow-card">
        <div className="max-w-7xl mx-auto px-4">
          <div className="flex justify-between h-14">
            <div className="flex items-center">
              <Link href={babyNavigationHref('/', babyId)} className="flex items-center space-x-2">
                <Image src="/icon.svg" alt="" width={28} height={28} priority />
                <span className="font-bold text-xl tracking-tight text-stone-800">Baby Feed</span>
              </Link>
            </div>

            <div className="flex items-center space-x-1">
              {navItems.map((item) => {
                const Icon = item.icon
                const isAdd = item.href === '/add'
                const isActive = pathname === item.href || (item.href === '/stats' && (pathname === '/growth' || pathname.startsWith('/stats/'))) || (item.href === '/settings' && pathname.startsWith('/settings/')) || (isAdd && isRecordComposerOpen)
                if (isAdd) {
                  return (
                    <button
                      key={item.href}
                      type="button"
                      onClick={() => openComposer()}
                      aria-haspopup="dialog"
                      aria-expanded={isRecordComposerOpen}
                      className={`flex min-h-10 items-center space-x-1.5 rounded-full px-4 py-1.5 transition-all focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500 ${
                        isActive
                          ? 'gradient-primary text-white shadow-elevated'
                          : 'bg-brand-50 text-brand-600 hover:bg-brand-100/80'
                      }`}
                    >
                      <Icon size={18} />
                      <span className="text-sm font-semibold">{item.label}</span>
                    </button>
                  )
                }
                return (
                  <Link
                    key={item.href}
                    href={babyNavigationHref(item.href, babyId)}
                    onMouseEnter={() => prefetchRoute(item.href)}
                    onFocus={() => prefetchRoute(item.href)}
                    onTouchStart={() => prefetchRoute(item.href)}
                    className={`flex items-center space-x-1.5 px-3.5 py-2 rounded-xl transition ${
                      isActive
                        ? 'bg-brand-50 text-brand-600 font-semibold shadow-pressed'
                        : 'text-stone-600 hover:bg-orange-50/70 hover:text-stone-900'
                    }`}
                  >
                    <Icon size={18} />
                    <span className="text-sm font-medium">{item.label}</span>
                  </Link>
                )
              })}
              <button
                type="button"
                onClick={handleSignOut}
                className="flex items-center space-x-1 px-3.5 py-2 rounded-xl text-stone-500 hover:bg-orange-50/70 hover:text-stone-800 transition"
              >
                <LogOut size={18} />
                <span className="text-sm font-medium">退出</span>
              </button>
            </div>
          </div>
        </div>
      </nav>

      <nav data-mobile-bottom-navigation className="md:hidden fixed inset-x-0 bottom-0 z-50 rounded-t-[28px] border-t border-orange-100/90 bg-[color:var(--surface-glass)] backdrop-blur-xl shadow-nav">
        <div className="mx-auto flex max-w-md items-end justify-between gap-1 px-2 pt-2 pb-[calc(0.75rem+env(safe-area-inset-bottom,0px))]">
          {navItems.map((item) => {
            const Icon = item.icon
            const isActive = pathname === item.href || (item.href === '/stats' && (pathname === '/growth' || pathname.startsWith('/stats/'))) || (item.href === '/settings' && pathname.startsWith('/settings/')) || (item.href === '/add' && isRecordComposerOpen)
            const isAdd = item.href === '/add'

            if (isAdd) {
              return (
                <button
                  key={item.href}
                  type="button"
                  aria-label={item.label}
                  aria-haspopup="dialog"
                  aria-expanded={isRecordComposerOpen}
                  onClick={() => openComposer()}
                  className="flex min-w-[5rem] flex-col items-center justify-end self-start border-0 !bg-transparent p-0 pt-0.5 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500"
                >
                  <div className="mobile-touch-target -mt-5 flex h-[52px] w-[52px] items-center justify-center rounded-full gradient-primary shadow-elevated ring-4 ring-surface transition-transform active:scale-95">
                    <Icon size={24} className="text-white" />
                  </div>
                  <span className={`mt-1 text-[11px] font-semibold ${isActive ? 'text-brand-600' : 'text-stone-400'}`}>
                    {item.label}
                  </span>
                </button>
              )
            }

            return (
              <Link
                key={item.href}
                href={babyNavigationHref(item.href, babyId)}
                aria-label={item.label}
                aria-current={isActive ? 'page' : undefined}
                onMouseEnter={() => prefetchRoute(item.href)}
                onFocus={() => prefetchRoute(item.href)}
                onTouchStart={() => prefetchRoute(item.href)}
                className={`mobile-touch-target flex min-h-[4.25rem] min-w-0 flex-1 flex-col items-center justify-center rounded-2xl px-1 py-2 transition active:scale-95 ${
                  isActive
                    ? 'text-brand-600'
                    : 'text-stone-400'
                }`}
              >
                <div className={`flex h-[30px] w-[44px] items-center justify-center rounded-[15px] ${
                  isActive ? 'bg-brand-50' : ''
                }`}>
                  <Icon size={20} className={isActive ? 'fill-brand-500/20 text-brand-600' : ''} />
                </div>
                <span className={`mt-1 text-[11px] ${isActive ? 'font-semibold' : 'font-medium'}`}>{item.label}</span>
              </Link>
            )
          })}
        </div>
      </nav>
    </>
  )
}
