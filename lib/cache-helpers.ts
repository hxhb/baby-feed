import { invalidateRequestCache } from '@/lib/client-request-cache'

export function recordWriteSucceeded(babyId: string, draftKeys: readonly string[] = []) {
  invalidateRecordRelatedCaches(babyId)
  try {
    for (const key of draftKeys) window.sessionStorage.removeItem(key)
    window.sessionStorage.setItem('record_saved_ts', String(Date.now()))
  } catch {
    console.warn('记录已保存，浏览器未能更新本地缓存')
  }
}

/**
 * 清除与指定宝宝相关的所有客户端请求缓存
 * 在创建/更新/删除喂养或健康记录后调用
 */
export function invalidateRecordRelatedCaches(babyId: string) {
  invalidateRequestCache(`/api/babies`)
  invalidateRequestCache(`/api/feeding?babyId=${babyId}`)
  invalidateRequestCache(`/api/health?babyId=${babyId}`)
  invalidateRequestCache(`/api/sleep-summary?babyId=${babyId}`)
  invalidateRequestCache(`/api/memo?babyId=${babyId}`)
  invalidateRequestCache(`stats:${babyId}:`)
  invalidateRequestCache(`timeline:${babyId}:`)
  invalidateRequestCache(`timeline-dates:${babyId}`)
}
