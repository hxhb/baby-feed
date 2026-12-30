import { NextRequest, NextResponse } from 'next/server'
import { revalidatePath } from 'next/cache'
import { authorizeGrowth as authorize, growthError as error } from '@/lib/growth-api'
import { noStoreHeaders } from '@/lib/api-helpers'
import { requireBabyAccess, withBabyWrite } from '@/lib/baby-access'
import { calendarAge } from '@/lib/beijing-date'
import { growthReport, loadPlan } from '@/lib/growth-service'
import { logError } from '@/lib/logger'
import { prisma } from '@/lib/prisma'
import { safeParseBody, validateId, validateMemoInput } from '@/lib/validation'
import { emitMemoCreated } from '@/lib/webhook-service'
import { checkUserTextContent } from '@/lib/wechat-security'
import { optionalCodes, preferences } from '@/lib/optional-vaccines'

export async function GET(request: NextRequest) {
  try {
    const caller = await authorize(request, false)
    if (caller instanceof NextResponse) return caller
    const { userId, babyId } = caller
    const params = request.nextUrl.searchParams
    const from = params.get('fromMonth')
    const months = params.get('months') ?? '12'
    if ((from !== null && !/^(?:[0-9]|[1-7]\d|8[0-3])$/.test(from)) || !/^(?:[1-9]|1[0-2])$/.test(months)) return error('起始月龄为 0～83，月份数为 1～12')
    const access = await requireBabyAccess(userId, babyId, 'VIEWER')
    if (!access.ok) return error(access.error, access.status)
    const result = await growthReport(prisma, babyId, userId, from === null ? undefined : Number(from), Number(months))
    return NextResponse.json(result, { headers: noStoreHeaders })
  } catch (exception) {
    logError('成长日历读取失败', exception)
    return error('成长日历读取失败', 500)
  }
}

class Conflict extends Error {}
class InvalidInput extends Error {}

export async function PUT(request: NextRequest) {
  try {
    const caller = await authorize(request, true)
    if (caller instanceof NextResponse) return caller
    const { userId, babyId } = caller
    const { data } = await safeParseBody(request)
    if (!data) return error('请求格式无效')
    const { action, date, reason, region, due, booking, scheduledAt, memoId } = data
    const keys = data.itemKeys
    if (typeof action !== 'string' || !['link', 'unlink', 'book', 'region', 'override', 'alerts', 'choice'].includes(action)) return error('不支持的操作')
    if (action === 'choice' && (!optionalCodes.some(code => code === data.product) || !preferences.some(value => value === data.preference))) return error('产品或偏好无效')
    if (action === 'alerts' && (typeof due !== 'boolean' || typeof booking !== 'boolean' ||
      [data.checkupAlert, data.monthAlert, data.followupAlert].some(value => value !== undefined && typeof value !== 'boolean'))) return error('提醒开关无效')
    if (action === 'region' && (typeof region !== 'string' || region.length > 40)) return error('地区无效')
    if (action === 'override' && date !== null && (typeof date !== 'string' || !calendarAge(date, date) || date > '2100-12-31' ||
      typeof reason !== 'string' || !reason.trim() || reason.length > 200)) return error('请填写有效日期和安排原因')
    if (action === 'book' && (!validateMemoInput({ title: '疫苗预约', scheduledAt }).valid ||
      typeof scheduledAt !== 'string' || Date.parse(scheduledAt) <= Date.now())) return error('请选择未来五年内的预约时间')
    if (['link', 'unlink'].includes(action) && !validateId(memoId).valid) return error('待办 ID 无效')
    if (!['alerts', 'region', 'choice'].includes(action) && (!Array.isArray(keys) || !keys.length ||
      keys.length > (action === 'override' ? 1 : 20) || keys.some(key => typeof key !== 'string') ||
      new Set(keys).size !== keys.length)) return error('请选择计划事项')
    const minimum = action === 'alerts' ? 'VIEWER' : 'EDITOR'
    const access = await requireBabyAccess(userId, babyId, minimum)
    if (!access.ok) return error(access.error, access.status)
    const text = action === 'region' ? region : action === 'override' && date ? reason : null
    if (typeof text === 'string' && text && !(await checkUserTextContent(userId, [text], 2)).ok) return error('请检查输入内容')

    const createdMemo = await withBabyWrite(access.access, minimum, async db => {
      if (action === 'choice') {
        const identity = { babyId, product: data.product as string }
        const preference = data.preference as string
        await db.vaccineChoice.upsert({ where: { babyId_product: identity }, create: { ...identity, preference }, update: { preference } })
        return
      }
      if (action === 'alerts') {
        await db.babyMember.update({ where: { babyId_userId: { babyId, userId } },
          data: { growthDue: due as boolean, growthBooking: booking as boolean,
            followupAlert: data.followupAlert as boolean | undefined,
            checkupAlert: data.checkupAlert as boolean | undefined, monthAlert: data.monthAlert as boolean | undefined } })
        return
      }
      if (action === 'region') {
        await db.baby.update({ where: { id: babyId }, data: { vaccineRegion: (region as string).trim() || null } })
        return
      }
      const itemKeys = keys as string[]
      if (action === 'unlink') {
        await db.growthMemoLink.deleteMany({ where: { babyId, memoId: memoId as string, itemKey: { in: itemKeys } } })
        return
      }
      const plan = await loadPlan(db, babyId)
      const pool = action === 'override' ? plan.items : [...plan.items, ...plan.optionalTargets]
      const targets = pool.filter(item => itemKeys.includes(item.itemKey))
      if (targets.length !== itemKeys.length) throw new Conflict('计划已变化，请刷新')
      if (action === 'override') {
        const identity = { babyId, itemKey: itemKeys[0] }
        if (date === null) await db.vaccineOverride.deleteMany({ where: identity })
        else {
          if ((date as string) < plan.birth) throw new InvalidInput('安排日期不能早于出生日期')
          const fields = { date: date as string, reason: (reason as string).trim(), updatedBy: userId }
          await db.vaccineOverride.upsert({ where: { babyId_itemKey: identity }, create: { ...identity, ...fields }, update: fields })
        }
        return
      }
      if (action === 'link' && !await db.memo.findFirst({ where: { id: memoId as string, babyId } })) throw new Conflict('待办不可用')
      if (action === 'book' && targets.some(item => item.fact)) throw new Conflict('已有接种记录，请刷新核对')
      if (action === 'book') {
        const reusable = targets.filter(item => item.memo?.completed).map(item => item.itemKey)
        if (reusable.length) await db.growthMemoLink.deleteMany({ where: { babyId, itemKey: { in: reusable }, memo: { completed: true } } })
      }
      if (targets.some(item => item.memo && (action !== 'book' || !item.memo.completed))) {
        if (targets.every(item => item.memo && (action === 'link' ? item.memo.id === memoId :
          !item.memo.completed && item.memo.id === targets[0].memo?.id &&
          item.memo.scheduledAt === new Date(scheduledAt as string).toISOString()))) return
        throw new Conflict('已有关联，请先解除原关联')
      }
      const memo = action === 'link' ? null : await db.memo.create({
        data: { babyId, title: `接种预约 · ${targets.map(item => item.title).join('、')}`.slice(0, 100), scheduledAt: new Date(scheduledAt as string), createdBy: userId },
        include: { baby: true },
      })
      const targetId = action === 'link' ? memoId as string : memo!.id
      await db.growthMemoLink.createMany({ data: itemKeys.map(itemKey => ({ babyId, itemKey, memoId: targetId })) })
      return memo ?? undefined
    })
    if (createdMemo === null) return error('成员权限已变更', 403)
    if (createdMemo) {
      await emitMemoCreated(userId, createdMemo, createdMemo.baby).catch(err => {
        logError('Failed to emit memo created webhook', err)
      })
      revalidatePath('/')
      revalidatePath('/stats')
    }
    revalidatePath('/growth')
    return NextResponse.json({ ok: true }, { headers: noStoreHeaders })
  } catch (exception) {
    if (exception instanceof InvalidInput) return error(exception.message, 400)
    if (exception instanceof Conflict) return error(exception.message, 409)
    if (exception && typeof exception === 'object' && 'code' in exception && exception.code === 'P2002') return error('预约已被其他成员更新，请刷新', 409)
    logError('成长日历保存失败', exception)
    return error('保存失败，请刷新后重试', 500)
  }
}
