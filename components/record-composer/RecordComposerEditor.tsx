'use client'

import { useEffect, useRef, useState } from 'react'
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
import { requestJson } from '@/lib/web-family-client'
import { recordWriteSucceeded } from '@/lib/cache-helpers'
import { RECORD_DRAFT_KEYS } from '@/lib/client-cache'
import {
  buildVaccineSuggestions,
  findSelectedVaccineSuggestion,
  type HealthType,
  type VaccineSuggestion,
} from '@/lib/health-records'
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
  timerNow: number
  onChange: (patch: DraftPatch, markDirty?: boolean) => void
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
  timerNow,
  onChange,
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
  const submitting = useRef(false)
  const meta = getRecordTypeMeta(type)
  const kind = getRecordKind(type)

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
    fetch(`/api/health?babyId=${draft.babyId}&type=VACCINE`)
      .then(async response => {
        if (!response.ok) throw new Error('获取疫苗记录失败')
        return response.json()
      })
      .then(records => {
        if (!cancelled) setVaccineSuggestions(buildVaccineSuggestions(Array.isArray(records) ? records : []))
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
  const validationMessage = validateDraft(type, draft)

  const update = (patch: DraftPatch) => onChange(patch)

  const applyVaccineSuggestion = (suggestion: VaccineSuggestion) => {
    setSelectedVaccineSuggestionKey(suggestion.key)
    update({
      vaccineName: suggestion.vaccineName,
      vaccineManufacturer: suggestion.vaccineManufacturer,
      vaccineDoseNumber: String(suggestion.nextDoseNumber),
      vaccineTotalDoses: String(suggestion.totalDoses),
    })
  }

  const handleSubmit = async (event: React.FormEvent) => {
    event.preventDefault()
    if (submitting.current || !showFormActions) return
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
      const saved = await saveRecord(requestJson, type, draft)
      recordWriteSucceeded(draft.babyId, RECORD_DRAFT_KEYS)

      onSaved(saved)
    } catch (error) {
      setSubmitError(error instanceof Error ? error.message : '保存失败，请重试')
    } finally {
      submitting.current = false
      setLoading(false)
    }
  }

  const isClosingOngoingSleep = type === 'SLEEP' && Boolean(draft.editingRecordId)
  const activeBreastTimer = timer?.kind === 'breast' && timer.babyId === draft.babyId ? timer : null
  const activeSleepTimer = !isClosingOngoingSleep && timer?.kind === 'sleep' && timer.babyId === draft.babyId ? timer : null
  const timerIsRunningForThisType = (type === 'BREAST_MILK' && Boolean(activeBreastTimer)) || (type === 'SLEEP' && Boolean(activeSleepTimer))
  const isLiveTimerMode = (type === 'BREAST_MILK' || (type === 'SLEEP' && !isClosingOngoingSleep)) && timerMode === 'timer'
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
            setVaccineName: value => update({ vaccineName: value }),
            setVaccineManufacturer: value => update({ vaccineManufacturer: value }),
            setVaccineDoseNumber: value => update({ vaccineDoseNumber: value }),
            setVaccineTotalDoses: value => update({ vaccineTotalDoses: value }),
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
    <form ref={formRef} onSubmit={handleSubmit} className="record-composer flex min-h-0 flex-1 flex-col">
      <div className="min-h-0 flex-1 overflow-y-auto px-4 pb-5 pt-5 sm:px-6">
        <div className="mx-auto max-w-xl">
          {babies.length > 1 && !isClosingOngoingSleep && !timerIsRunningForThisType ? (
            <div className="mb-5">
              <label htmlFor="composer-baby" className="mb-1.5 block text-sm font-medium text-foreground-soft">记录宝宝</label>
              <select id="composer-baby" value={draft.babyId} onChange={event => update({ babyId: event.target.value })} className="min-h-12 w-full rounded-lg border border-border-strong bg-white py-2 pl-3.5 pr-10 text-base font-medium text-foreground focus:border-brand-500 focus:outline-none focus:ring-2 focus:ring-brand-100">
                {babies.map(baby => <option key={baby.id} value={baby.id}>{baby.name}</option>)}
              </select>
            </div>
          ) : null}

          {(type === 'BREAST_MILK' || type === 'SLEEP') && !timerIsRunningForThisType && !isClosingOngoingSleep && (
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
          </div>

          {showFormActions ? (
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
                      <button type="button" onClick={() => setTimeOpen(current => !current)} aria-expanded={timeOpen} className="flex min-h-11 items-center gap-2 rounded-lg px-2 text-sm font-medium text-foreground-soft hover:bg-surface-muted hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500">
                        <Clock3 size={17} />记录时间：{getRelativeTimeLabel(draft.eventTime)}<ChevronDown size={15} className={`transition-transform ${timeOpen ? 'rotate-180' : ''}`} />
                      </button>
                    </div>
                  ) : null}

                  {timeOpen ? (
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
            {submitError ? (
              <div role="alert" className="mb-3 flex items-start gap-2 rounded-lg border border-red-200 bg-red-50 px-3 py-2.5 text-sm text-red-700">
                <AlertCircle size={17} className="mt-0.5 shrink-0" />{submitError}
              </div>
            ) : submitAttempted && validationMessage ? (
              <div role="alert" className="mb-3 flex items-start gap-2 rounded-lg border border-amber-200 bg-amber-50 px-3 py-2.5 text-sm text-amber-800">
                <AlertCircle size={17} className="mt-0.5 shrink-0" />{validationMessage}
              </div>
            ) : null}
            <button type="submit" disabled={loading || babies.length === 0} className="flex min-h-12 w-full items-center justify-center gap-2 rounded-button gradient-primary px-4 text-base font-semibold text-white shadow-elevated transition hover:opacity-95 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500 focus-visible:ring-offset-2 disabled:cursor-not-allowed disabled:bg-stone-300 disabled:shadow-none">
              {loading ? <><Loader2 size={18} className="animate-spin" />保存中...</> : <><Check size={18} />{isClosingOngoingSleep ? '确认醒来并保存' : `保存${meta.label}记录`}</>}
            </button>
          </div>
        </div>
      ) : null}
    </form>
  )
}
