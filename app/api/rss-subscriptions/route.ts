import { NextRequest } from 'next/server'
import { prisma } from '@/lib/prisma'
import { RSS_DEFAULTS, pickRssConfig, validateRssConfig } from '@/lib/rss-config'
import { generateRssToken } from '@/lib/rss-token'
import { authorizeRssManagement, rssJson, rssMetadataSelect } from '@/lib/rss-management'
import { safeParseBody, validateId } from '@/lib/validation'
import { logError } from '@/lib/logger'
import { getAccessibleBabyIds, requireBabyAccess, withBabyWrite } from '@/lib/baby-access'

export async function GET(request: NextRequest) {
  try {
    const access = await authorizeRssManagement(request)
    if (access.response) return access.response
    const subscriptions = await prisma.rssSubscription.findMany({
      where: { userId: access.userId, babyId: { in: await getAccessibleBabyIds(access.userId!) } },
      select: rssMetadataSelect, orderBy: { createdAt: 'desc' },
    })
    return rssJson(subscriptions)
  } catch (error) {
    logError('获取 RSS 订阅失败', error)
    return rssJson({ error: '获取订阅失败' }, 500)
  }
}

export async function POST(request: NextRequest) {
  try {
    const access = await authorizeRssManagement(request)
    if (access.response) return access.response
    const { data, error } = await safeParseBody(request)
    if (!data) return rssJson({ error }, 400)
    const body = { ...RSS_DEFAULTS, ...data }
    const validation = validateRssConfig(body)
    if (validation) return rssJson({ error: validation }, 400)
    const babyIdCheck = validateId(data.babyId, '宝宝 ID')
    if (!babyIdCheck.valid) return rssJson({ error: babyIdCheck.error }, 400)
    const babyId = data.babyId as string
    const { token, tokenHash } = generateRssToken()
    const babyAccess = await requireBabyAccess(access.userId!, babyId)
    if (!babyAccess.ok) {
      return rssJson({ error: babyAccess.error }, babyAccess.status)
    }

    const subscription = await withBabyWrite(babyAccess.access, 'VIEWER', async tx => {
      const count = await tx.rssSubscription.count({ where: { userId: access.userId } })
      if (count >= 20) throw new Error('RSS_LIMIT')
      return tx.rssSubscription.create({
        data: { ...pickRssConfig(body), userId: access.userId!, babyId, tokenHash },
        select: rssMetadataSelect,
      })
    })
    if (!subscription) return rssJson({ error: '宝宝不存在' }, 404)
    return rssJson({ ...subscription, token }, 201)
  } catch (error) {
    if (error instanceof Error && error.message === 'BABY_NOT_FOUND') return rssJson({ error: '宝宝不存在' }, 404)
    if (error instanceof Error && error.message === 'RSS_LIMIT') return rssJson({ error: '最多可创建 20 条订阅' }, 400)
    // Avoid logging Prisma create errors: their argument dump may include the token hash.
    logError('创建 RSS 订阅失败', error instanceof Error ? error.name : 'UnknownError')
    return rssJson({ error: '创建订阅失败' }, 500)
  }
}
