'use client'

import { useState } from 'react'
import { changedVisitReadings, measurements, type Checkup, type MeasurementField } from '@/lib/checkups'
import type { VisitSummary } from '@/lib/visit-summary'
import { getBeijingDateStr, getBeijingTimeStr, monthAnchor, shiftBeijingDate } from '@/lib/beijing-date'
import type { CheckupReport } from '@/lib/growth-service'
import { useCareResource } from '@/lib/growth-client'
import { button, card, dangerButton, field, fieldLabel, primaryButton, type Compose, type Save } from './growth-ui'
import { CheckupPreparation } from './CheckupPreparation'

export function VisitOverview({ babyId }: { babyId: string }) {
  const { data, retry, error } = useCareResource<VisitSummary>(babyId, '/api/visit-summary')
  if (!data) return data === null ? <button className={button} onClick={retry}>就诊摘要读取失败 · 重试</button> : <p>正在整理就诊摘要…</p>
  const { metrics } = data
  const number = (value: number | null, unit: string) => value == null ? '暂无记录' : `${value} ${unit}`
  return <section className={`${card} space-y-3`}>
    <h3 className="font-bold">就诊摘要 · {data.start} 至 {data.today}</h3>
    {error && <button type="button" className={button} onClick={retry}>当前为上次读取的就诊资料 · 重试</button>}
    <div className="grid gap-2 sm:grid-cols-2">
      <p>喂养有记录 {metrics.feedingDays}/7 天 · 夜奶 {number(metrics.milkDays ? metrics.nightCount : null, '次')}</p>
      <p>亲喂 {number(metrics.nursingCount, '次')} · 辅食 {number(metrics.solidMeals || null, '次')}</p>
      <p>{metrics.milkMl == null ? '未记录瓶喂量' : `瓶喂记录共 ${metrics.milkMl} ml（${metrics.bottleDays} 天有量）`}</p>
      <p>睡眠 · {metrics.sleepText || '请查看各日睡眠记录'}</p>
      <p>补剂记录 · 维生素 AD {metrics.adDays} 天，维生素 D {metrics.vitaminDDays} 天</p>
    </div>
    <h3 className="font-semibold">最近三次测量 · 新到旧</h3>
    {data.trends.map(trend => <p key={trend.field}>{trend.label}　{trend.values.map(entry => `${entry.date} ${entry.value} ${trend.unit}`).join('　/　') || '暂无记录'}</p>)}
    <details><summary className="cursor-pointer font-semibold">实际接种史 · {data.vaccines.length} 条</summary>
      {data.vaccines.map(entry => <p key={entry.id}>{getBeijingDateStr(entry.recordedAt)}　{entry.vaccineName} · 第 {entry.vaccineDoseNumber ?? '?'} 剂</p>)}
    </details>
    <p className="text-xs text-foreground-muted">仅汇总已录入的数据。亲喂不折算奶量，未记录不代表未发生。</p>
  </section>
}

function LastEdit({ entry }: { entry?: { updatedAt?: string; updatedByLabel?: string } | null }) {
  if (!entry?.updatedAt) return null
  return <p className="text-xs text-foreground-muted">最后修改：{entry.updatedByLabel} · {getBeijingDateStr(entry.updatedAt)} {getBeijingTimeStr(entry.updatedAt)}</p>
}

const noteFields = {
  questions: '家长想问的问题', facility: '体检机构', advice: '医生建议', followup: '计划复查日', reviewedOn: '实际复查日',
} as const
type NoteField = keyof typeof noteFields
type Note = CheckupReport['notes'][number]
type Draft = { base?: Note; changes: Partial<Record<NoteField, string>> }

function VisitNotes({ node, report, edit, save }: { node: Checkup; report: CheckupReport; edit: boolean; save: Save }) {
  const note = report.notes.find(entry => entry.visitKey === node.visitKey)
  const [draft, setDraft] = useState<Draft>()
  const [conflict, setConflict] = useState(false)
  const [saving, setSaving] = useState(false)
  const stale = !!draft && draft.base?.updatedAt !== note?.updatedAt
  const changed = Object.keys(draft?.changes ?? {}) as NoteField[]
  function value(key: NoteField) {
    return draft?.changes[key] ?? (draft ? draft.base : note)?.[key] ?? ''
  }
  function update(key: NoteField, text: string) {
    const base = draft ? draft.base : note
    const changes = { ...draft?.changes, [key]: text }
    if (text === (base?.[key] ?? '')) delete changes[key]
    setDraft(Object.keys(changes).length ? { base, changes } : undefined)
    if (!Object.keys(changes).length) setConflict(false)
  }
  function discard() {
    setDraft(undefined)
    setConflict(false)
  }
  async function submit() {
    if (!draft || stale || conflict || saving) return
    setSaving(true)
    try {
      const saved = await save({
        action: 'note', key: node.visitKey, expectedUpdatedAt: draft.base?.updatedAt ?? null,
        ...Object.fromEntries(changed.map(key => [key, draft.changes[key]?.trim() || null])),
      }, '/api/checkups', () => {
        setConflict(true)
        window.dispatchEvent(new CustomEvent('baby-feed:records-updated'))
      })
      if (saved) discard()
    } finally { setSaving(false) }
  }
  return <section className={`${card} space-y-3`}>
    <h3 className="font-semibold">就诊问题与医嘱 {note?.followup && `· ${note.reviewedOn ? '已复查' : '复查'} ${note.reviewedOn || note.followup}`}</h3>
    <LastEdit entry={note} />
    <form className="grid gap-3" onSubmit={event => { event.preventDefault(); void submit() }}>
      {(Object.keys(noteFields) as NoteField[]).map(key => {
        const isDate = key !== 'questions' && key !== 'advice' && key !== 'facility'
        const props = { name: key, value: value(key), ...(isDate ? { disabled: !edit || saving } : { readOnly: !edit || saving }),
          onChange: (event: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => update(key, event.target.value) }
        return <label key={key} className={fieldLabel}>{noteFields[key]}{key === 'questions' || key === 'advice'
          ? <textarea className={`${field} block w-full`} maxLength={1000} rows={3} {...props} />
          : key === 'facility' ? <input className={`${field} block w-full`} maxLength={100} {...props} />
            : <input type="date" className={`${field} block w-full`} min={report.birth} max={key === 'reviewedOn' ? report.today : undefined} {...props} />}
        </label>
      })}
      {edit && draft && (stale || conflict) && <div role="alert" className="space-y-2 rounded-xl bg-surface-muted p-3">
        <p>其他成员已更新资料，已保留你的输入。</p>
        {stale ? <>
          <p>最新资料中，你正在编辑的字段：</p>
          {changed.map(key => <p className="whitespace-pre-wrap break-words" key={key}>{noteFields[key]}：{note?.[key] || '未填写'}</p>)}
          <button type="button" className={button} disabled={saving} onClick={() => {
            setDraft({ base: note, changes: draft.changes })
            setConflict(false)
          }}>保留我的改动，合并最新资料</button>
          <button type="button" className={button} disabled={saving} onClick={discard}>放弃我的改动，重载最新资料</button>
        </> : <button type="button" className={button} onClick={() => window.dispatchEvent(new CustomEvent('baby-feed:records-updated'))}>重新读取最新资料</button>}
      </div>}
      {edit && <button className={primaryButton} disabled={!draft || stale || conflict || saving}>保存就诊资料</button>}
    </form>
  </section>
}

type FactValues = Partial<Record<MeasurementField, string>> & {
  date: string; pending: boolean; resultValue: string; unit: string
}
type FactDraft = {
  base: FactValues; version: string | null; changes: Partial<FactValues>
  readingVersions: Record<MeasurementField, string | null>
}

function Fact({ title, identity, date, pending, save, edit, report, visit = false }: {
  title: string; identity: string; date?: string; pending?: boolean; save: Save; edit: boolean; report: CheckupReport; visit?: boolean
}) {
  const [draft, setDraft] = useState<FactDraft>()
  const [confirm, setConfirm] = useState(false)
  const [conflict, setConflict] = useState(false)
  const [saving, setSaving] = useState(false)
  const action = visit ? 'visit' : 'result'
  const result = report.nodes.flatMap(node => node.items).find(entry => entry.itemKey === identity)?.result
  const entry = visit ? report.nodes.find(node => node.visitKey === identity)?.visit : result
  const readings = measurements.map(entry => {
    const row = report.readings.find(row => row.visitKey === identity && row.type === entry.type)
    return { ...entry, value: row?.[entry.field], date: row ? getBeijingDateStr(row.recordedAt) : null, updatedAt: row?.updatedAt ?? null }
  })
  const readingVersions = Object.fromEntries(readings.map(row => [row.field, row.updatedAt])) as FactDraft['readingVersions']
  const latest: FactValues = {
    date: date ?? (visit && readings.find(row => row.date)?.date || report.today), pending: !!pending, resultValue: result?.resultValue ?? '', unit: result?.unit ?? '',
    ...Object.fromEntries(readings.map(({ field, value }) => [field, String(value ?? '')])),
  }
  const version = entry?.updatedAt ?? null
  const stale = !!draft && (draft.version !== version ||
    (visit && readings.some(row => draft.readingVersions[row.field] !== row.updatedAt)))
  const values = draft ? { ...draft.base, ...draft.changes } : latest
  const movedReadings = visit ? readings.filter(row => row.date && row.date !== values.date) : []
  const clearedSavedMeasurements = Boolean(
    visit && draft && measurements.some(m => draft.base[m.field] && !(values[m.field] ?? '').trim())
  )
  function reset(changes: Partial<FactValues> = {}) {
    setDraft({ base: latest, version, readingVersions, changes })
    setConflict(false)
    setConfirm(false)
  }
  function update(key: keyof FactValues, value: string | boolean) {
    if (!draft) return
    const changes = { ...draft.changes, [key]: value }
    if (value === draft.base[key]) delete changes[key]
    setDraft({ ...draft, changes })
  }
  function merge() {
    if (!draft) return
    const changes = { ...draft.changes }
    if (visit) {
      const changed = changedVisitReadings(draft.base, values)
      for (const { field } of measurements) {
        if (changed[field] === undefined) delete changes[field]
      }
    } else if (!values.pending && (changes.resultValue !== undefined || changes.unit !== undefined)) {
      changes.pending = false
    }
    reset(changes)
  }
  async function record(remove = false) {
    if (!draft || stale || conflict || saving || (!remove && clearedSavedMeasurements)) return
    const extra = visit ? {
      ...changedVisitReadings(draft.base, values),
      expectedReadingUpdatedAt: draft.readingVersions,
    } : {
      pending: values.pending,
      ...(draft.changes.resultValue !== undefined && !values.pending && { resultValue: values.resultValue || null }),
      ...(draft.changes.unit !== undefined && !values.pending && { unit: values.unit || null }),
    }
    setSaving(true)
    try {
      const saved = await save({
        action, key: identity, expectedUpdatedAt: draft.version, date: remove ? null : values.date,
        ...(!remove && extra),
      }, '/api/checkups', () => {
        setConflict(true)
        window.dispatchEvent(new CustomEvent('baby-feed:records-updated'))
      })
      if (saved) { setDraft(undefined); setConfirm(false) }
    } finally { setSaving(false) }
  }
  return <div className="border-t border-border-soft py-3">
    <div className="flex flex-wrap items-center justify-between gap-2">
      <div>{title}<p className="text-xs text-foreground-muted">{date ? `${date} · ${visit ? '已到访' : pending ? '结果待出' : '已检查'}` : '暂无记录'}</p></div>
      {edit && <button className={button} disabled={saving} aria-expanded={!!draft} onClick={() => draft ? setDraft(undefined) : reset()}>{draft ? '收起' : date ? '编辑' : visit ? '登记到访' : '登记检查'}</button>}
    </div>
    {visit && <p>{readings.filter(entry => entry.value).map(entry => `${entry.date !== date ? `${entry.date} ` : ''}${entry.label} ${entry.value} ${entry.unit}`).join('　')}</p>}
    {result?.resultValue && <p>结果 {result.resultValue} {result.unit}</p>}
    <LastEdit entry={entry} />
    {draft && edit && <form className="mt-2 flex flex-wrap items-center gap-2" onSubmit={event => { event.preventDefault(); void record() }}>
      <input aria-label={`${title}日期`} name="date" className={field} type="date" required min={report.birth} max={report.today}
        disabled={saving} value={values.date} onChange={event => update('date', event.target.value)} />
      {visit && <p className="w-full text-xs text-foreground-muted">测量按到访日保存。需要删除时请从时间轴处理。</p>}
      {movedReadings.length > 0 && <label key={values.date} className="w-full text-xs text-amber-800">
        <input type="checkbox" required /> 确认将已有的{movedReadings.map(row => row.label).join('、')}移至 {values.date}
      </label>}
      {clearedSavedMeasurements && (
        <p role="status" className="w-full rounded-lg bg-amber-50 px-2.5 py-1.5 text-xs text-amber-800">
          请恢复已存测量或填写更正值；如需删除，请到时间轴操作。
        </p>
      )}
      {visit ? readings.map(entry => <label key={entry.field}>{entry.label}（{entry.unit}）
        <input name={entry.field} className={`${field} w-24`} type="number" step="any" min="0.01" max={entry.max}
          disabled={saving} value={values[entry.field] ?? ''} onChange={event => update(entry.field, event.target.value)} />
      </label>) : <>
        <label><input type="checkbox" name="pending" disabled={saving} checked={values.pending} onChange={event => update('pending', event.target.checked)} /> 结果待出</label>
        <input name="resultValue" className={field} aria-label="检查结果" placeholder="检查结果" maxLength={100}
          disabled={saving || values.pending} value={values.resultValue} onChange={event => update('resultValue', event.target.value)} />
        <input name="unit" className={`${field} w-24`} aria-label="单位" placeholder="单位" maxLength={30}
          disabled={saving || values.pending} value={values.unit} onChange={event => update('unit', event.target.value)} />
      </>}
      {(stale || conflict) && <div role="alert" className="w-full space-y-2 rounded-xl bg-surface-muted p-3">
        <p>其他成员已修改记录，已保留你的输入。请核对上方最新记录后再保存。</p>
        {stale ? <>
          <button type="button" className={button} disabled={saving} onClick={merge}>保留我的改动，合并最新资料</button>
          <button type="button" className={button} disabled={saving} onClick={() => reset()}>放弃我的改动，重载最新资料</button>
        </> : <button type="button" className={button} onClick={() => window.dispatchEvent(new CustomEvent('baby-feed:records-updated'))}>重新读取最新资料</button>}
      </div>}
      <div className="flex w-full flex-wrap gap-2 pt-1">
        <button className={primaryButton} disabled={saving || stale || conflict || clearedSavedMeasurements}>保存</button>
        {date && !confirm && <button type="button" className={dangerButton} disabled={saving || stale || conflict} onClick={() => setConfirm(true)}>撤销</button>}
      </div>
      {confirm && !stale && !conflict && <div className="w-full rounded-xl bg-surface-muted p-3 space-y-2">
        <p className="text-xs text-foreground-soft">撤销「{title}」记录？{visit ? '既有健康测量将保留。' : '共享窗口内的清单会同步更新。'}</p>
        <div className="flex flex-wrap gap-2">
          <button type="button" className={dangerButton} disabled={saving} onClick={() => void record(true)}>确认撤销</button>
          <button type="button" className={button} onClick={() => setConfirm(false)}>取消</button>
        </div>
      </div>}
    </form>}
  </div>
}

export function CareProfileEditor({ report, edit, save }: { report: CheckupReport; edit: boolean; save: Save }) {
  const profileKey = JSON.stringify([report.profileRecorded, report.profile.premature, report.profile.dischargeDate ?? null, report.profile.dueDate ?? null])
  return <CareProfileForm key={profileKey} report={report} edit={edit} save={save} />
}

function CareProfileForm({ report, edit, save }: { report: CheckupReport; edit: boolean; save: Save }) {
  const { profile, birth, today } = report
  const [premature, setPremature] = useState<boolean | undefined>(
    report.profileRecorded === false ? undefined : profile.premature
  )
  const [dueDateInput, setDueDateInput] = useState(profile.dueDate ?? '')
  const early = premature === true
  const willClearSavedDueDate = !early && Boolean(profile.dueDate)
  const minDueDate = shiftBeijingDate(birth, 1)
  return <section className={`${card} space-y-3`}>
    <h3 className="font-semibold">出院日与早产资料</h3>
    <form className="grid gap-3" onSubmit={event => {
      event.preventDefault()
      if (premature === undefined) return
      const values = new FormData(event.currentTarget)
      void save({ action: 'profile', dischargeDate: values.get('discharge') || null, premature: early,
        dueDate: early ? values.get('due') || null : null }, '/api/checkups')
    }}>
      <label className={fieldLabel}>出院日<input className={`${field} block w-full`} type="date" name="discharge" min={birth} max={today} disabled={!edit} defaultValue={profile.dischargeDate ?? ''} /></label>
      <label className={fieldLabel}>早产情况<select required disabled={!edit} className={`${field} block w-full`}
        value={premature === undefined ? '' : String(premature)}
        onChange={event => setPremature(event.target.value === 'true')}>
        <option value="" disabled>尚未确认</option>
        <option value="false">非早产</option>
        <option value="true">早产</option>
      </select></label>
      {premature === undefined && <p className="text-xs text-foreground-muted">不确定时可暂不保存，仍可查看通用参考。请按出生资料确认后再填写。</p>}
      {willClearSavedDueDate && <p role="status" className="rounded-lg bg-amber-50 px-2.5 py-1.5 text-xs text-amber-800">切换为非早产并保存后，将清除已记录的预产期（{profile.dueDate}）。</p>}
      {early && <>
        <label className={fieldLabel}>预产期<input className={`${field} block w-full`} type="date" name="due" min={minDueDate} max={monthAnchor(birth, 6)} disabled={!edit} value={dueDateInput} onChange={event => setDueDateInput(event.target.value)} /></label>
        {!dueDateInput && <p className="text-xs text-foreground-muted">未填写预产期时无法计算矫正月龄，可按出生资料补充。</p>}
      </>}
      {edit && <button className={primaryButton} disabled={premature === undefined}>保存资料</button>}
    </form>
  </section>
}

export function CheckupDetail({ node, report, edit, save, compose }: { node: Checkup; report: CheckupReport; edit: boolean; save: Save; compose: Compose }) {
  const [summary, showSummary] = useState(false)
  return <>
    <section className={`${card} space-y-3`}>
      <CheckupPreparation node={node} premature={report.profile.premature} />
      <p className="text-xs text-foreground-muted">{node.start ? `参考时段 ${node.start} 至 ${node.end}` : '请补充出院日'}</p>
      <p className="text-xs text-foreground-muted">到访和各项检查分别记录；实际随访以当地机构和医生安排为准。</p>
      <div className="flex flex-wrap gap-2">
        <button className={button} onClick={() => showSummary(!summary)} aria-expanded={summary}>{summary ? '收起就诊摘要' : '查看就诊摘要卡'}</button>
        {edit && <button className={button} onClick={() => compose('MEMO', {
          babyId: report.babyId, memoTitle: node.title, memoContent: node.focus,
          eventTime: `${node.start && node.start > report.today ? node.start : report.today}T09:00`,
        })}>+ 加入备忘</button>}
      </div>
    </section>
    {summary && <VisitOverview babyId={report.babyId} />}
    <section className={card}>
      <Fact title="本次到访" key={`${report.babyId}:${node.visitKey}`} identity={node.visitKey} date={node.visit?.date} visit edit={edit} save={save} report={report} />
      {node.items.map(item => <Fact key={`${report.babyId}:${item.itemKey}`} title={item.title + (item.outside ? ' · 请核实日期' : '')}
        identity={item.itemKey} date={item.result?.date} pending={item.result?.pending} save={save} edit={edit} report={report} />)}
    </section>
    <VisitNotes key={`${report.babyId}:${node.visitKey}`} node={node} report={report} edit={edit} save={save} />
  </>
}
