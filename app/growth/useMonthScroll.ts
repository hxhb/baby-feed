'use client'

import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react'
import { growthMonthInView, visibleGrowthMonth } from '@/lib/growth-scroll'
import type { DrawerTarget } from '@/lib/growth-timeline'

export type MonthScrollRequest = { month: number; serial: number; instant?: boolean; drawer?: DrawerTarget }

export function scrollBehavior(): ScrollBehavior {
  return window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'instant' : 'smooth'
}

function railBoundary() {
  const rail = document.getElementById('growth-month-rail')
  if (!rail) return { anchor: 60, visibleTop: 60, stickyTop: 0 }
  const stickyTop = Number.parseFloat(getComputedStyle(rail).top) || 0
  const anchor = stickyTop + rail.getBoundingClientRect().height + 4
  return { anchor, visibleTop: Math.max(anchor, rail.getBoundingClientRect().bottom + 4), stickyTop }
}

export function useMonthScroll({ request, current, enabled, paused, onApplied }: {
  request?: MonthScrollRequest; current: number; enabled: boolean; paused: boolean;
  onApplied: (request: MonthScrollRequest) => void
}) {
  const [active, setActive] = useState<number>()
  const [away, setAway] = useState(false)
  const [toolbarAway, setToolbarAway] = useState(false)
  const motion = useRef<number>()
  const applied = useRef<number>()
  const appliedCallback = useRef(onApplied)
  appliedCallback.current = onApplied
  const quiet = useRef<number>()
  const observationFrame = useRef<number>()

  const stopMotion = useCallback(() => {
    motion.current = undefined
    window.clearTimeout(quiet.current)
  }, [])

  const measure = useCallback(() => {
    const { anchor, visibleTop, stickyTop } = railBoundary()
    const bottom = window.innerHeight - (window.innerWidth < 768 ? 76 : 0)
    const bounds = Array.from(document.querySelectorAll<HTMLElement>('[data-growth-month]')).map(card => {
      const rect = card.getBoundingClientRect()
      return { month: Number(card.dataset.growthMonth), top: rect.top, bottom: rect.bottom }
    })
    const toolbar = document.getElementById('growth-statistics-toolbar')
    setToolbarAway(!!toolbar && toolbar.getBoundingClientRect().bottom <= stickyTop + 8)
    if (motion.current !== undefined) {
      const target = bounds.find(card => card.month === motion.current)
      if (target && Math.abs(target.top - anchor) <= 6) stopMotion()
      else return
    }
    const month = visibleGrowthMonth(bounds, visibleTop, bottom)
    if (month !== undefined) setActive(month)
    setAway(!growthMonthInView(bounds, current, visibleTop, bottom))
  }, [current, stopMotion])

  useLayoutEffect(() => {
    if (!enabled || !request || applied.current === request.serial) return
    const frame = window.requestAnimationFrame(() => {
      const target = document.getElementById(`growth-month-${request.month}`)
      if (!target) return
      applied.current = request.serial
      stopMotion()
      motion.current = request.month
      setActive(request.month)
      setAway(request.month !== current)
      const timeline = document.getElementById('growth-month-timeline')
      if (timeline) timeline.style.paddingBottom = ''
      const top = Math.max(0, window.scrollY + target.getBoundingClientRect().top - railBoundary().anchor)
      const remaining = (document.scrollingElement?.scrollHeight ?? document.documentElement.scrollHeight) - window.innerHeight
      if (timeline && top > remaining) timeline.style.paddingBottom = `${Math.ceil(top - remaining) + 2}px`
      window.scrollTo({
        top,
        behavior: request.instant ? 'instant' : scrollBehavior(),
      })
      quiet.current = window.setTimeout(() => { stopMotion(); measure() }, 160)
      appliedCallback.current(request)
    })
    return () => window.cancelAnimationFrame(frame)
  }, [request, enabled, current, measure, stopMotion])

  useEffect(() => {
    if (!enabled || paused) return
    const frame = () => {
      if (observationFrame.current !== undefined) return
      observationFrame.current = window.requestAnimationFrame(() => { observationFrame.current = undefined; measure() })
    }
    const onScroll = () => {
      frame()
      if (motion.current !== undefined) {
        window.clearTimeout(quiet.current)
        quiet.current = window.setTimeout(() => { stopMotion(); frame() }, 160)
      }
    }
    const interrupt = () => { stopMotion(); frame() }
    const onKey = (event: KeyboardEvent) => {
      if (['ArrowUp', 'ArrowDown', 'PageUp', 'PageDown', 'Home', 'End', ' '].includes(event.key)) interrupt()
    }
    const resize = new ResizeObserver(frame)
    const timeline = document.getElementById('growth-month-timeline')
    if (timeline) resize.observe(timeline)
    window.addEventListener('scroll', onScroll, { passive: true })
    window.addEventListener('resize', frame)
    window.addEventListener('wheel', interrupt, { passive: true })
    window.addEventListener('touchstart', interrupt, { passive: true })
    window.addEventListener('keydown', onKey)
    frame()
    return () => {
      resize.disconnect()
      window.removeEventListener('scroll', onScroll)
      window.removeEventListener('resize', frame)
      window.removeEventListener('wheel', interrupt)
      window.removeEventListener('touchstart', interrupt)
      window.removeEventListener('keydown', onKey)
      if (observationFrame.current !== undefined) window.cancelAnimationFrame(observationFrame.current)
      observationFrame.current = undefined
    }
  }, [enabled, paused, measure, stopMotion])

  useEffect(() => () => window.clearTimeout(quiet.current), [])

  const goToolbar = useCallback(() => {
    stopMotion()
    document.getElementById('growth-statistics-toolbar')?.scrollIntoView({ block: 'start', behavior: scrollBehavior() })
  }, [stopMotion])

  return { active, away, toolbarAway, goToolbar }
}
