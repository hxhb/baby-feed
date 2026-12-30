import { createFamilyClient, type RequestOptions } from './family-client.ts'

export async function requestJson<T>(path: string, options: RequestOptions = {}): Promise<T> {
  const response = await fetch(path, {
    method: options.method ?? 'GET',
    ...(options.data && {
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(options.data),
    }),
  })
  const data = await response.json().catch(() => null)
  if (!response.ok) throw Object.assign(new Error(data?.error || `请求失败（HTTP ${response.status}）`), { status: response.status })
  if (!data) throw new Error('服务端响应格式不正确')
  options.onSuccessStatus?.(response.status)
  return data
}

export const webFamily = createFamilyClient(requestJson)
