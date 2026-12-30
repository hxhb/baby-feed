'use client'

import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { canWrite, notifyAccessFailure, recordRequest } from './composer-context'
import {
  AlertCircle,
  Check,
  ChevronDown,
  Clock3,
  Loader2,
  MessageSquarePlus,
} from 'lucide-react'
import { RecordFields } from '@/lib/ui/RecordFields'
import { TimerChoice, TimerControls } from '@/lib/ui/TimerControls'
import HealthRecordFields from '@/components/HealthRecordFields'
import { saveRecord, validateDraft } from '@/lib/record-client'
import { currentSleepWrite, SleepChangedError } from '@/lib/record-timer'
import { invalidateRecordRelatedCaches, recordWriteSucceeded } from '@/lib/cache-helpers'
import { storeMemoDraft } from '@/components/MemoDraft'
import type { HealthType } from '@/lib/health-records'
import { plannedSuggestions, findSelectedVaccineSuggestion, type VaccineSuggestion } from '@/lib/vaccine-suggestions'
import { extractDateStr, formatBeijingTime, getBeijingToday, toBeijingISO } from '@/lib/time'
import {
  getRecordKind,
  getRecordTypeMeta,
  type ActiveRecordTimer,
  type BabyOption,
  type ComposerDraft,
  type ComposerRecordType,
  type DraftPatch,
  type SavedRecord,
} from './record-types'

interface Props {
  type: ComposerRecordType
  babies: BabyOption[]
  draft: ComposerDraft
  timer: ActiveRecordTimer | null
  reviewingTimer: boolean
  timerNow: number
  onChange: (patch: DraftPatch, markDirty?: boolean) => void
  onSelectBaby: (babyId: string) => void
  onWriteDenied: (babyId: string) => void
  onSaved: (record: SavedRecord) => void
  onStartBreastTimer: (side: 'left' | 'right', babyId: string) => void
  onSwitchBreastSide: () => void
  onStartSleepTimer: (babyId: string) => void | Promise<void>
  onCancelSleepTimer: () => void | Promise<void>
  onFinishTimer: () => void
  sleepTimerBusy?: boolean
  sleepTimerError?: string
}

function getRelativeTimeLabel(value: string) {
  if (!value) return '选择时间'
  const iso = toBeijingISO(value)
  const parsed = new Date(iso)
  const time = parsed.getTime()
  if (!Number.isFinite(time)) return '选择时间'
  const diff = Math.abs(Date.now() - time)
  if (diff < 5 * 60 * 1000) return '刚刚'
  const dateStr = extractDateStr(iso)
  const todayStr = getBeijingToday()
  const timeLabel = formatBeijingTime(iso)
  if (dateStr === todayStr) return `今天 ${timeLabel}`
  const parts = dateStr.split('-')
  if (parts.length === 3) {
    return `${Number(parts[1])}月${Number(parts[2])}日 ${timeLabel}`
  }
  return timeLabel
}

export default function RecordComposerEditor({
  type,
  babies,
  draft,
  timer,
  reviewingTimer,
  timerNow,
  onChange,
  onSelectBaby,
  onWriteDenied,
  onSaved,
  onStartBreastTimer,
  onSwitchBreastSide,
  onStartSleepTimer,
  onCancelSleepTimer,
  onFinishTimer,
  sleepTimerBusy = false,
  sleepTimerError = '',
}: Props) {
  const [loading, setLoading] = useState(false)
  const [submitAttempted, setSubmitAttempted] = useState(false)
  const [submitError, setSubmitError] = useState('')
  const [timeOpen, setTimeOpen] = useState(false)
  const [notesOpen, setNotesOpen] = useState(Boolean(draft.notes))
  const [timerMode, setTimerMode] = useState<'timer' | 'manual'>('manual')
  const [vaccineSuggestions, setVaccineSuggestions] = useState<VaccineSuggestion[]>([])
  const [vaccineSuggestionsLoading, setVaccineSuggestionsLoading] = useState(false)
  const [selectedVaccineSuggestionKey, setSelectedVaccineSuggestionKey] = useState('')
  const formRef = useRef<HTMLFormElement>(null)
  const mounted = useRef(false)
  useLayoutEffect(() => {
    mounted.current = true
    return () => { mounted.current = false }
  }, [])
  const submitting = useRef(false)
  const meta = getRecordTypeMeta(type)
  const kind = getRecordKind(type)
  const isClosingOngoingSleep = type === 'SLEEP' && Boolean(draft.editingRecordId)
  const confirmingTimer = reviewingTimer || isClosingOngoingSleep
  const [sleepSource, setSleepSource] = useState<{ id: string; updatedAt: string } | null>(null)
  const [sleepReadError, setSleepReadError] = useState('')

  useEffect(() => {
    const recordId = draft.editingRecordId
    setSleepSource(null)
    setSleepReadError('')
    if (!isClosingOngoingSleep || !recordId) return
    let active = true
    const request = recordRequest(draft.babyId, undefined, () => active)
    void currentSleepWrite(request, draft.babyId, recordId, draft.originalSleepStart)
      .then(source => {
        if (!active) return
        if (!source.updatedAt) throw new Error('缺少记录版本')
        setSleepSource({ id: recordId, updatedAt: source.updatedAt })
      }).catch(error => {
        if (!active) return
        if (error instanceof SleepChangedError) {
          setSleepReadError('睡眠已变更，请关闭并核对最新记录。')
          window.dispatchEvent(new CustomEvent('baby-feed:records-updated'))
        } else setSleepReadError('读取入睡记录失败，请关闭后重试。')
      })
    return () => { active = false }
  }, [draft.babyId, draft.editingRecordId, isClosingOngoingSleep, draft.originalSleepStart])

  useEffect(() => {
    setSubmitAttempted(false)
    setSubmitError('')
    setNotesOpen(type === 'CUSTOM' || Boolean(draft.notes))
    setTimeOpen(type === 'MEMO' || type === 'CUSTOM')
    setTimerMode('manual')
    // Draft values are intentionally sampled only when entering a record type.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [type])

  useEffect(() => {
    if (type !== 'VACCINE' || !draft.babyId) {
      setVaccineSuggestions([])
      setVaccineSuggestionsLoading(false)
      return
    }

    let cancelled = false
    setVaccineSuggestionsLoading(true)
    setVaccineSuggestions([])
    fetch(`/api/vaccine-plan?babyId=${encodeURIComponent(draft.babyId)}`)
      .then(async response => {
        if (cancelled || notifyAccessFailure(response, draft.babyId)) return null
        if (!response.ok) throw new Error('获取疫苗记录失败')
        return response.json()
      })
      .then(report => {
        if (!cancelled && report?.babyId === draft.babyId) setVaccineSuggestions(plannedSuggestions(report))
      })
      .catch(error => {
        console.error(error)
        if (!cancelled) setVaccineSuggestions([])
      })
      .finally(() => {
        if (!cancelled) setVaccineSuggestionsLoading(false)
      })

    return () => {
      cancelled = true
    }
  }, [draft.babyId, type])

  useEffect(() => {
    if (submitError) setSubmitError('')
    // Only clear server errors; inline validation should stay visible and update after submit.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [draft])

  const healthValues = draft
  const validationMessage = type === 'SLEEP' && confirmingTimer && !draft.sleepEndTime ? '请填写醒来时间' : validateDraft(type, draft)

  const update = (patch: DraftPatch) => onChange(patch)

  const applyVaccineSuggestion = (suggestion: VaccineSuggestion) => {
    setSelectedVaccineSuggestionKey(suggestion.key)
    update({
      vaccineName: suggestion.vaccineName,
      vaccineProduct: '',
      vaccineKind: 'routine',
      vaccineManufacturer: suggestion.vaccineManufacturer,
      vaccineDoseNumber: String(suggestion.nextDoseNumber),
      vaccineTotalDoses: String(suggestion.totalDoses),
    })
  }

  const handleSubmit = async (event: React.FormEvent) => {
    event.preventDefault()
    if (submitting.current || !showFormActions || !canWrite(babies.find(baby => baby.id === draft.babyId))) return
    if (isClosingOngoingSleep && sleepSource?.id !== draft.editingRecordId) return
    setSubmitAttempted(true)

    if (validationMessage) {
      window.requestAnimationFrame(() => {
        const firstInput = formRef.current?.querySelector<HTMLElement>('input:not([type="hidden"]), textarea, select')
        firstInput?.focus()
      })
      return
    }

    submitting.current = true
    setLoading(true)
    setSubmitError('')

    try {
      const request = recordRequest(draft.babyId, onWriteDenied, () => mounted.current)
      const saved = await saveRecord(request, type, draft, sleepSource?.updatedAt)
      if (!mounted.current) return
      const keys = ['baby-feed:add-record-shared-draft']
      if (kind === 'feeding' || kind === 'health') keys.push(`baby-feed:add-record-${kind}-draft`)
      recordWriteSucceeded(draft.babyId, keys)
      if (kind === 'memo') {
        try {
          storeMemoDraft(window.sessionStorage, draft.babyId)
        } catch {
          console.warn('记录已保存，浏览器无法清理本地草稿')
        }
      }

      onSaved(saved)
    } catch (error) {
      if (!mounted.current) return
      if (error instanceof SleepChangedError) {
        setSleepSource(null)
        invalidateRecordRelatedCaches(draft.babyId)
        window.dispatchEvent(new CustomEvent('baby-feed:records-updated'))
      }
      setSubmitError(error instanceof Error ? error.message : '保存失败，请重试')
    } finally {
      submitting.current = false
      setLoading(false)
    }
  }

  const activeBreastTimer = !confirmingTimer && timer?.kind === 'breast' && timer.babyId === draft.babyId ? timer : null
  const activeSleepTimer = !confirmingTimer && timer?.kind === 'sleep' && timer.babyId === draft.babyId ? timer : null
  const timerIsRunningForThisType = (type === 'BREAST_MILK' && Boolean(activeBreastTimer)) || (type === 'SLEEP' && Boolean(activeSleepTimer))
  const babyLocked = draft.dirty || confirmingTimer || timerIsRunningForThisType || loading || sleepTimerBusy
  const isLiveTimerMode = !confirmingTimer && (type === 'BREAST_MILK' || type === 'SLEEP') && timerMode === 'timer'
  const showFormActions = !timerIsRunningForThisType && !isLiveTimerMode

  const renderFields = () => {
    if (!showFormActions) {
      const breast = type === 'BREAST_MILK'
      return <TimerControls breast={breast} timer={breast ? activeBreastTimer : activeSleepTimer} now={timerNow}
        busy={sleepTimerBusy || !draft.babyId} error={breast ? undefined : sleepTimerError}
        startBreast={side => onStartBreastTimer(side, draft.babyId)} startSleep={() => onStartSleepTimer(draft.babyId)}
        switchSide={onSwitchBreastSide} finish={() => { onFinishTimer(); setTimerMode('manual') }}
        cancel={breast ? undefined : onCancelSleepTimer} />
    }
    if (kind === 'health' && type !== 'DIAPER' && type !== 'AD_VITAMIN' && type !== 'SLEEP') {
      return (
        <HealthRecordFields
          type={type as HealthType}
          mode="edit"
          babyId={draft.babyId}
          recordedAt={draft.eventTime}
          values={healthValues}
          validationMessage={submitAttempted ? validationMessage : ''}
          vaccineSuggestions={vaccineSuggestions}
          vaccineSuggestionsLoading={vaccineSuggestionsLoading}
          selectedVaccineSuggestionKey={selectedVaccineSuggestionKey || findSelectedVaccineSuggestion(vaccineSuggestions, healthValues)?.key || ''}
          onApplyVaccineSuggestion={applyVaccineSuggestion}
          setters={{
            setWeight: value => update({ weight: value }),
            setHeight: value => update({ height: value }),
            setTemperature: value => update({ temperature: value }),
            setMedicationName: value => update({ medicationName: value }),
            setMedicationDose: value => update({ medicationDose: value }),
            setVaccineName: value => { setSelectedVaccineSuggestionKey(''); update({ vaccineName: value, vaccineProduct: '' }) },
            setVaccineProduct: (code, name) => { setSelectedVaccineSuggestionKey(''); update({ vaccineProduct: code, vaccineName: name || draft.vaccineName }) },
            setVaccineKind: value => update({ vaccineKind: value }),
            setVaccineManufacturer: value => { setSelectedVaccineSuggestionKey(''); update({ vaccineManufacturer: value }) },
            setVaccineDoseNumber: value => { setSelectedVaccineSuggestionKey(''); update({ vaccineDoseNumber: value }) },
            setVaccineTotalDoses: value => { setSelectedVaccineSuggestionKey(''); update({ vaccineTotalDoses: value }) },
            setDiaperType: value => update({ diaperType: value }),
            setDiaperStatus: value => update({ diaperStatus: value }),
            setAdGiven: value => update({ adGiven: value }),
            setVitaminDGiven: value => update({ vitaminDGiven: value }),
            setCustomName: value => update({ customName: value }),
            setSleepStartTime: value => update({ sleepStartTime: value }),
            setSleepEndTime: value => update({ sleepEndTime: value }),
            setSleepQuality: value => update({ sleepQuality: value }),
            setToothCodes: value => update({ toothCodes: value }),
          }}
        />
      )
    }

    return <RecordFields type={type} draft={draft} update={update} disabled={loading} />
  }

  return (
    <form ref={formRef} onSubmit={handleSubmit} noValidate className="record-composer flex min-h-0 flex-1 flex-col">
      <div className="min-h-0 flex-1 overflow-y-auto px-4 pb-5 pt-5 sm:px-6">
        <div className="mx-auto max-w-xl">
          {babies.length > 1 && !isClosingOngoingSleep && !timerIsRunningForThisType ? (
            <div className="mb-5">
              <label htmlFor="composer-baby" className="mb-1.5 block text-sm font-medium text-foreground-soft">记录宝宝</label>
              <select id="composer-baby" value={draft.babyId} disabled={babyLocked} onChange={event => onSelectBaby(event.target.value)} className="min-h-12 w-full rounded-lg border border-border-strong bg-white py-2 pl-3.5 pr-10 text-base font-medium text-foreground focus:border-brand-500 focus:outline-none focus:ring-2 focus:ring-brand-100">
                {babies.map(baby => <option key={baby.id} value={baby.id} disabled={!canWrite(baby)}>{baby.name}{canWrite(baby) ? '' : '（只读）'}</option>)}
              </select>
              {babyLocked && <p className="mt-1 text-xs text-foreground-soft">当前记录已绑定此宝宝，请返回后另选记录对象。</p>}
            </div>
          ) : null}

          {(type === 'BREAST_MILK' || type === 'SLEEP') && !timerIsRunningForThisType && !confirmingTimer && (
            <TimerChoice breast={type === 'BREAST_MILK'} live={timerMode === 'timer'} disabled={sleepTimerBusy}
              change={live => setTimerMode(live ? 'timer' : 'manual')} />
          )}

          {isClosingOngoingSleep ? (
            <div className="mb-4 rounded-lg border border-plum-200 bg-plum-50/70 px-3 py-2 text-xs text-plum-800">
              正在结束本次入睡记录，确认起止时间后保存即可闭合计时。
            </div>
          ) : null}

          <div className="composer-fields">
            {renderFields()}
            {kind === 'milestones' && <p className="text-foreground-muted">保存后可以在时间轴和「成长 → 发育回顾」查看。</p>}
          </div>

          {showFormActions && kind !== 'milestones' ? (
            <div className="mt-5 border-t border-border-soft pt-4">
              {kind === 'memo' ? (
                <div>
                  <label htmlFor="composer-event-time" className="mb-1.5 flex items-center gap-2 text-sm font-medium text-foreground-soft">
                    <Clock3 size={17} aria-hidden="true" />备忘时间
                  </label>
                  <input id="composer-event-time" type="datetime-local" value={draft.eventTime} onChange={event => update({ eventTime: event.target.value })} className="min-h-12 w-full rounded-lg border border-border-strong bg-white px-3.5 text-base text-foreground outline-none focus:border-brand-500 focus:ring-2 focus:ring-brand-100" />
                </div>
              ) : (
                <>
                  {type !== 'CUSTOM' ? (
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <button type="button" onClick={() => setNotesOpen(current => !current)} aria-expanded={notesOpen} className="flex min-h-11 items-center gap-2 rounded-lg px-2 text-sm font-medium text-foreground-soft hover:bg-surface-muted hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500">
                        <MessageSquarePlus size={17} />{notesOpen ? '收起备注' : '添加备注'}
                      </button>
                      {type !== 'SLEEP' ? (
                        <button type="button" onClick={() => setTimeOpen(current => !current)} aria-expanded={timeOpen} className="flex min-h-11 items-center gap-2 rounded-lg px-2 text-sm font-medium text-foreground-soft hover:bg-surface-muted hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500">
                          <Clock3 size={17} />记录时间：{getRelativeTimeLabel(draft.eventTime)}<ChevronDown size={15} className={`transition-transform ${timeOpen ? 'rotate-180' : ''}`} />
                        </button>
                      ) : null}
                    </div>
                  ) : null}

                  {timeOpen && type !== 'SLEEP' ? (
                    <div className="mt-3">
                      <label htmlFor="composer-event-time" className="mb-1.5 block text-sm font-medium text-foreground-soft">记录时间</label>
                      <input id="composer-event-time" type="datetime-local" value={draft.eventTime} onChange={event => update({ eventTime: event.target.value })} className="min-h-12 w-full rounded-lg border border-border-strong bg-white px-3.5 text-base text-foreground outline-none focus:border-brand-500 focus:ring-2 focus:ring-brand-100" />
                    </div>
                  ) : null}

                  {notesOpen ? (
                    <div className="mt-3">
                      <label htmlFor="composer-notes" className="mb-1.5 block text-sm font-medium text-foreground-soft">备注 <span className="font-normal text-foreground-muted">（可选）</span></label>
                      <textarea id="composer-notes" value={draft.notes} onChange={event => update({ notes: event.target.value })} rows={2} placeholder="添加这次记录的补充信息" className="w-full resize-none rounded-lg border border-border-strong bg-white px-3.5 py-3 text-base text-foreground outline-none focus:border-brand-500 focus:ring-2 focus:ring-brand-100" />
                    </div>
                  ) : null}
                </>
              )}
            </div>
          ) : null}
        </div>
      </div>

      {showFormActions ? (
        <div className="border-t border-border-strong bg-white px-4 pb-[calc(1rem+env(safe-area-inset-bottom,0px))] pt-3 sm:px-6 sm:pb-4">
          <div className="mx-auto max-w-xl">
            {sleepReadError && <p role="alert" className="mb-2 text-sm text-red-700">{sleepReadError}</p>}
            {submitError ? (
              <div role="alert" className="mb-3 flex items-start gap-2 rounded-lg border border-red-200 bg-red-50 px-3 py-2.5 text-sm text-red-700">
                <AlertCircle size={17} className="mt-0.5 shrink-0" />{submitError}
              </div>
            ) : submitAttempted && validationMessage ? (
              <div role="alert" className="mb-3 flex items-start gap-2 rounded-lg border border-amber-200 bg-amber-50 px-3 py-2.5 text-sm text-amber-800">
                <AlertCircle size={17} className="mt-0.5 shrink-0" />{validationMessage}
              </div>
            ) : null}
            <button type="submit" disabled={loading || babies.length === 0 || (isClosingOngoingSleep && sleepSource?.id !== draft.editingRecordId)} className="flex min-h-12 w-full items-center justify-center gap-2 rounded-button gradient-primary px-4 text-base font-semibold text-white shadow-elevated transition hover:opacity-95 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500 focus-visible:ring-offset-2 disabled:cursor-not-allowed disabled:bg-stone-300 disabled:shadow-none">
              {loading ? <><Loader2 size={18} className="animate-spin" />保存中...</> : <><Check size={18} />{isClosingOngoingSleep ? '确认醒来并保存' : `保存${meta.label}记录`}</>}
            </button>
          </div>
        </div>
      ) : null}
    </form>
  )
}
