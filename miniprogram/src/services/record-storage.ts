import Taro from '@tarojs/taro'
import { parseStoredActiveTimer, type BreastTimer } from '@shared/record-timer'
import { getSession } from './storage'

export function breastStorage(userId: string, babyId: string) {
  const key = `baby-feed.breast:${__API_BASE_URL__}:${userId}:${babyId}`
  return {
    read() {
      if (getSession()?.user.id !== userId) return null
      const raw = Taro.getStorageSync<string>(key)
      const timer = raw && parseStoredActiveTimer(raw)
      return timer && timer.kind === 'breast' && timer.babyId === babyId ? timer : null
    },
    write(timer: BreastTimer | null) {
      if (getSession()?.user.id !== userId || (timer && timer.babyId !== babyId)) throw new Error('账号或宝宝已变更')
      if (timer) Taro.setStorageSync(key, JSON.stringify(timer))
      else Taro.removeStorageSync(key)
    },
  }
}
