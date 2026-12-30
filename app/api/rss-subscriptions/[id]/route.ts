import { NextRequest } from 'next/server'
import { prisma } from '@/lib/prisma'
import { pickRssConfig, validateRssConfig } from '@/lib/rss-config'
import { generateRssToken } from '@/lib/rss-token'
import { authorizeRssManagement, rssJson, rssMetadataSelect } from '@/lib/rss-management'
import { safeParseBody, validateId } from '@/lib/validation'
import { logError } from '@/lib/logger'
import { requireBabyAccess, withBabyWrite } from '@/lib/baby-access'

type Context = { params: Promise<{ id: string }> }

async function mutate(request: NextRequest, context: Context, action: 'update' | 'rotate' | 'delete') {
  try {
    const access = await authorizeRssManagement(request)
    if (access.response) return access.response
    const { id } = await context.params
    if (!validateId(id).valid) return rssJson({ error: '订阅 ID 无效' }, 400)
    const where = { id, userId: access.userId }
    if (action === 'delete') {
      const result = await prisma.rssSubscription.deleteMany({ where })
      return result.count ? rssJson({ success: true }) : rssJson({ error: '订阅不存在' }, 404)
    }
    const existing = await prisma.rssSubscription.findFirst({ where, select: { babyId: true } })
    if (!existing) return rssJson({ error: '订阅不存在' }, 404)
    const babyAccess = await requireBabyAccess(access.userId!, existing.babyId)
    if (!babyAccess.ok) return rssJson({ error: babyAccess.error }, babyAccess.status)
    let config
    const secret = action === 'rotate' ? generateRssToken() : undefined
    if (action === 'update') {
      const { data, error } = await safeParseBody(request)
      if (!data) return rssJson({ error }, 400)
      const validation = validateRssConfig(data)
      if (validation) return rssJson({ error: validation }, 400)
      config = pickRssConfig(data)
    }
    // Keep the update and returned metadata in one transaction. Ownership is checked on every write.
    const subscription = await withBabyWrite(babyAccess.access, 'VIEWER', async tx => {
      const result = await tx.rssSubscription.updateMany({
        where, data: secret ? { tokenHash: secret.tokenHash } : config!,
      })
      if (!result.count) return null
      return tx.rssSubscription.findFirst({ where, select: rssMetadataSelect })
    })
    if (!subscription) return rssJson({ error: '订阅不存在' }, 404)
    return rssJson({ ...subscription, ...(secret ? { token: secret.token } : {}) })
  } catch (error) {
    logError('修改 RSS 订阅失败', error instanceof Error ? error.name : 'UnknownError')
    return rssJson({ error: '修改订阅失败' }, 500)
  }
}

export const PUT = (request: NextRequest, context: Context) => mutate(request, context, 'update')
export const POST = (request: NextRequest, context: Context) => mutate(request, context, 'rotate')
export const DELETE = (request: NextRequest, context: Context) => mutate(request, context, 'delete')
