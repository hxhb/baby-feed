import { useRef, useState } from 'react'
import Taro, { useDidHide, useDidShow, usePullDownRefresh } from '@tarojs/taro'
import { errorMessage } from '../services/api'
import { getSession, getSessionVersion, updateUser } from '../services/storage'
import { loadHousehold, selectBaby, type Household } from '../services/family'

export function useHousehold() {
  const sequence = useRef(0)
  const [household, setHousehold] = useState<Household>()
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [loggedIn, setLoggedIn] = useState(() => Boolean(getSession()))

  async function refresh() {
    const request = ++sequence.current
    const version = getSessionVersion()
    setLoggedIn(Boolean(getSession()))
    setError('')
    setLoading(true)
    setHousehold(undefined)
    try {
      if (!getSession()) return
      const data = await loadHousehold()
      if (sequence.current === request && version === getSessionVersion()) {
        updateUser(data.user, version)
        setHousehold(data)
      }
    } catch (failure) {
      if (sequence.current === request) setError(errorMessage(failure))
    } finally {
      if (sequence.current === request) {
        setLoggedIn(Boolean(getSession()))
        setLoading(false)
      }
    }
  }

  async function choose(id: string) {
    if (loading || !household || household.current?.id === id) return
    const request = ++sequence.current
    setLoading(true)
    setError('')
    try {
      await selectBaby(id)
      if (sequence.current === request) await refresh()
    } catch (failure) {
      if (sequence.current !== request) return
      setHousehold(undefined)
      setError(errorMessage(failure))
      setLoading(false)
    }
  }

  useDidShow(() => { void refresh() })
  usePullDownRefresh(async () => {
    try {
      await refresh()
    } finally {
      await Taro.stopPullDownRefresh()
    }
  })
  useDidHide(() => {
    sequence.current++
    setHousehold(undefined)
    setLoading(true)
  })
  return { household, loggedIn, error, loading, refresh, choose }
}
