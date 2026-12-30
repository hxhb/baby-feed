import { buildFeedingRecordPayload, getFeedingValidationMessage, type FeedingType } from './feeding-records.ts'
import { buildHealthRecordPayload, getHealthFieldValidationMessage, type HealthType } from './health-records.ts'
import { getRecordKind, type ComposerRecordType, type ComposerDraft, type SavedRecord } from './record-types.ts'
import { getBeijingNow, toBeijingDatetimeLocal, toBeijingISO } from './time.ts'
import type { RequestJson } from './family-client.ts'
import { cancelSleep, currentSleepWrite, requireNoOngoingSleep } from './record-timer.ts'
import { abilities } from './milestones.ts'

export function canUndoCreation(kind: string, status?: number, id?: string) {
  return Boolean(id) && (kind === 'milestones' ? status === 200 : status === 201)
}

function buildSummary(type: ComposerRecordType, draft: ComposerDraft) {
  switch (type) {
    case 'BREAST_MILK': {
      const parts = []
      if (draft.leftBreastDuration) parts.push(`左${draft.leftBreastDuration}分钟`)
      if (draft.rightBreastDuration) parts.push(`右${draft.rightBreastDuration}分钟`)
      return `亲喂 · ${parts.join(' / ')}`
    }
    case 'BREAST_MILK_BOTTLE': return `瓶喂母乳 · ${draft.breastMilkAmount}ml`
    case 'FORMULA': return `奶粉 · ${draft.formulaAmount}ml`
    case 'SOLID_FOOD': return `辅食 · ${draft.solidFoodName}`
    case 'DIAPER': return `尿布 · ${draft.diaperType === 'PEE' ? '小便' : draft.diaperType === 'POOP' ? '大便' : '都有'}`
    case 'SLEEP': return '睡眠记录'
    case 'AD_VITAMIN': {
      const supplements = [draft.adGiven ? 'AD' : null, draft.vitaminDGiven ? '维生素D' : null].filter(Boolean)
      return `营养补充 · ${supplements.join(' + ')}`
    }
    case 'WEIGHT': return `体重 · ${draft.weight}kg`
    case 'HEIGHT': return `身高 · ${draft.height}cm`
    case 'TEMPERATURE': return `体温 · ${draft.temperature}°C`
    case 'MEDICATION': return `服药 · ${draft.medicationName}`
    case 'VACCINE': return `疫苗 · ${draft.vaccineName}`
    case 'TOOTH_ERUPTION': return `长牙 · ${draft.toothCodes.length}颗`
    case 'CUSTOM': return `自定义 · ${draft.customName}`
    case 'MEMO': return `备忘 · ${draft.memoTitle}`
    case 'MILESTONE': return `发育观察 · ${abilities.find(entry => entry[0] === draft.skill)?.[2]}`
  }
}

export function validateDraft(type: ComposerRecordType, draft: ComposerDraft) {
  const kind = getRecordKind(type)
  if (!draft.babyId) return '请先选择宝宝'
  if (type === 'SLEEP' && draft.editingRecordId && !draft.sleepEndTime) return '请填写醒来时间'
  if (kind === 'feeding') return getFeedingValidationMessage(type as FeedingType, draft)
  if (kind === 'health') return getHealthFieldValidationMessage(type as HealthType, draft)
  if (kind === 'milestones') return abilities.some(entry => entry[0] === draft.skill) && draft.eventTime ? '' : '请选择观察项目和日期'
  return draft.memoTitle.trim() ? '' : '请输入备忘标题'
}

export async function saveRecord(request: RequestJson, type: ComposerRecordType, draft: ComposerDraft, expectedUpdatedAt?: string): Promise<SavedRecord> {
  const error = validateDraft(type, draft)
  if (error) throw new Error(error)
  const kind = getRecordKind(type)
  let endpoint = '/api/feeding'
  let method: 'POST' | 'PUT' = 'POST'
  let body: Record<string, unknown>
  const isClosingOngoingSleep = type === 'SLEEP' && Boolean(draft.editingRecordId)

  if (kind === 'feeding') {
    body = {
      babyId: draft.babyId,
      type,
      startTime: toBeijingISO(draft.eventTime || getBeijingNow()),
      notes: draft.notes.trim() || null,
      ...buildFeedingRecordPayload(type as FeedingType, draft),
    }
  } else if (kind === 'health') {
    const current = isClosingOngoingSleep && draft.editingRecordId
      ? await currentSleepWrite(request, draft.babyId, draft.editingRecordId, draft.originalSleepStart)
      : null
    endpoint = current?.url ?? '/api/health'
    method = isClosingOngoingSleep ? 'PUT' : 'POST'
    const recordTime = type === 'SLEEP'
      ? draft.sleepEndTime || draft.sleepStartTime || draft.eventTime || getBeijingNow()
      : draft.eventTime || getBeijingNow()
    body = current ? {
      expectedUpdatedAt: expectedUpdatedAt ?? current.updatedAt,
      sleepStartTime: toBeijingDatetimeLocal(current.startTime) === draft.sleepStartTime
        ? current.startTime : toBeijingISO(draft.sleepStartTime),
      sleepEndTime: toBeijingISO(draft.sleepEndTime),
      recordedAt: toBeijingISO(recordTime),
      ...(draft.notes.trim() && { notes: draft.notes.trim() }),
      ...(draft.sleepQuality.trim() && { sleepQuality: draft.sleepQuality.trim() }),
    } : {
      babyId: draft.babyId,
      type,
      recordedAt: toBeijingISO(recordTime),
      notes: draft.notes.trim() || null,
      ...buildHealthRecordPayload(type as HealthType, draft),
    }
  } else if (kind === 'milestones') {
    endpoint = `/api/milestones?babyId=${encodeURIComponent(draft.babyId)}`
    method = 'PUT'
    body = { action: 'save', skill: draft.skill, date: draft.eventTime.slice(0, 10), description: draft.notes.trim() }
  } else {
    endpoint = '/api/memo'
    body = {
      babyId: draft.babyId,
      title: draft.memoTitle.trim(),
      content: draft.memoContent.trim() || null,
      scheduledAt: toBeijingISO(draft.eventTime || getBeijingNow()),
    }
  }
  if (type === 'SLEEP' && !draft.sleepEndTime) {
    await requireNoOngoingSleep(request, draft.babyId)
  }
  let statusCode: number | undefined
  const result = await request<{ id: string }>(endpoint, {
    method, data: body, onSuccessStatus: status => { statusCode = status },
  })
  if (!result?.id) throw new Error('保存结果未知，请先刷新核对记录')
  let undo: SavedRecord['undo'] = canUndoCreation(kind, statusCode, result.id) ? 'delete' : null
  if (type === 'SLEEP') {
    if (isClosingOngoingSleep || statusCode !== 201) undo = null
    else if (!draft.sleepEndTime) undo = 'cancelSleep'
  }
  return {
    id: result.id,
    kind,
    babyId: draft.babyId,
    summary: isClosingOngoingSleep ? '已结束睡眠' : buildSummary(type, draft),
    isUpdate: isClosingOngoingSleep || (type === 'SLEEP' && statusCode === 200 && Boolean(draft.sleepEndTime)),
    undo,
  }
}

export async function undoRecord(request: RequestJson, record: SavedRecord) {
  if (!record.undo) throw new Error('这条记录并非新建，无法撤销')
  if (record.kind === 'milestones') {
    await request(`/api/milestones?babyId=${encodeURIComponent(record.babyId)}`, {
      method: 'PUT', data: { action: 'remove', id: record.id },
    })
    return
  }
  if (record.undo === 'cancelSleep') return cancelSleep(request, record.babyId, record.id)
  await request(`/api/${record.kind}/${encodeURIComponent(record.id)}?babyId=${encodeURIComponent(record.babyId)}`, { method: 'DELETE' })
}
