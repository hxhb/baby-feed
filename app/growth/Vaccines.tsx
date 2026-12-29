'use client'

import { useState } from 'react'
import Link from 'next/link'
import VaccineExplainer from '@/components/VaccineExplainer'
import { shiftBeijingDate } from '@/lib/beijing-date'
import { guideCode, vaccineGuide, type VaccineTopic } from '@/lib/vaccine-guide'
import { products, productCodes, isProduct } from '@/lib/vaccine-rules'
import { preferences } from '@/lib/optional-vaccines'
import type { GrowthReport } from '@/lib/growth-service'
import type { OptionalItem, VaccineItem, VaccineMemo, VaccineRecord } from '@/lib/growth-timeline'
import { formatBeijingDateTimeLabel, toBeijingDatetimeLocal, toBeijingISO } from '@/lib/time'
import { button, card, dangerButton, field, fieldLabel, primaryButton, type Compose, type Save } from './growth-ui'

type Props = { plan: GrowthReport; edit: boolean; save: Save; compose: Compose }
type Target = VaccineItem | OptionalItem

function targetTopic(entry: Target) {
  const [family, code] = entry.itemKey.split(':')
  return (family === 'optional' ? code : family) as VaccineTopic
}

function recordPatch(plan: GrowthReport, target?: Target) {
  const topic = target ? targetTopic(target) : undefined
  const product = isProduct(topic) && topic !== 'DTaP' ? topic : ''
  return { babyId: plan.babyId, vaccineName: topic ? vaccineGuide[topic].name : '', vaccineProduct: product,
    vaccineKind: 'routine', vaccineManufacturer: '', vaccineDoseNumber: target?.itemKey.split(':').at(-1) ?? '', vaccineTotalDoses: '', editingRecordId: null }
}

function TargetPicker({ plan, save, memo, preferred, close }: Pick<Props, 'plan' | 'save'> & {
  memo?: VaccineMemo; preferred?: string; close: () => void
}) {
  const [problem, setProblem] = useState('')
  const targets = [...plan.items, ...plan.optionalTargets].filter(entry =>
    memo ? !entry.memo : (!entry.memo || entry.memo.completed) && !entry.fact)
  const defaultScheduledTime = `${shiftBeijingDate(plan.today, 1)}T09:00`
  return <form className="space-y-3 rounded-xl bg-surface-muted p-3" onSubmit={async event => {
    event.preventDefault()
    const form = new FormData(event.currentTarget)
    const itemKeys = form.getAll('target')
    if (!itemKeys.length) { setProblem('请勾选要安排的项目'); return }
    const timeValue = String(form.get('time') ?? '').trim()
    if (!memo && !timeValue) { setProblem('请选择计划时间'); return }
    const success = await save(memo ? { action: 'link', memoId: memo.id, itemKeys } :
      { action: 'book', scheduledAt: toBeijingISO(timeValue), itemKeys })
    if (success) close()
  }}>
    {!memo && <label className="block">计划时间（北京时间）<input required type="datetime-local" name="time" min={`${plan.birth}T00:00`} defaultValue={defaultScheduledTime} onChange={() => setProblem('')} className={`${field} mt-1 block w-full`} /></label>}
    <p className="text-xs text-foreground-muted">可选多个项目。五联可同时对应百白破和脊灰，请按接种证核实。保存后仅加入家庭待办，不会向医院挂号。</p>
    {targets.length === 0 ? (
      <p className="rounded-xl border border-border-soft bg-surface px-3 py-2.5 text-xs text-foreground-muted">当前没有可安排的待接种项目。</p>
    ) : (
      <div className="max-h-64 overflow-y-auto">
        {targets.sort((left, right) => Number(right.itemKey === preferred) - Number(left.itemKey === preferred)).map(entry =>
          <label key={entry.itemKey} className="flex min-h-11 items-center gap-2 border-b border-border-soft">
            <input type="checkbox" name="target" value={entry.itemKey} defaultChecked={preferred === entry.itemKey} onChange={() => setProblem('')} />
            <span className="min-w-0">{entry.title}{'month' in entry && ` · ${entry.month} 月龄`}</span>
          </label>)}
      </div>
    )}
    {problem && <p role="alert" className="text-xs font-medium text-red-600">{problem}</p>}
    <div className="flex flex-wrap gap-2"><button disabled={targets.length === 0} className={primaryButton}>{memo ? '确认关联' : '保存到待办'}</button>
      <button type="button" className={button} onClick={close}>取消</button></div>
  </form>
}

export function RecordDetail({ plan, entry, edit, save }: Props & { entry: VaccineRecord }) {
  const [nameError, setNameError] = useState('')
  const timelineDateHref = `/timeline?babyId=${encodeURIComponent(plan.babyId)}&date=${encodeURIComponent(entry.date)}`
  return <section className={`${card} space-y-3`}>
    <div>
      <h3 className="font-semibold">{entry.vaccineName || '未填写疫苗名称'} · 第 {entry.vaccineDoseNumber ?? '?'} 剂</h3>
      <p className="text-xs text-foreground-muted">{entry.date}　{entry.vaccineManufacturer}</p>
      {entry.productConflict && <p>原产品码：{entry.vaccineProduct} · 原名称：{entry.vaccineName}</p>}
    </div>
    {entry.issue ? <p className="text-amber-700">{entry.issue}</p> : <p className="text-sage-700">已核实接种记录</p>}
    {(entry.invalidDate || entry.issue?.includes('日期')) && (
      <div className="rounded-xl bg-amber-50 px-3 py-2 text-xs text-amber-800">
        接种日期需在时间轴修改。
        <Link href={timelineDateHref} className="ml-1.5 font-semibold underline">前往时间轴修改日期</Link>
      </div>
    )}
    {entry.counted.length > 0 && <p>已计入 {entry.counted.join('、')}</p>}
    <VaccineExplainer topic={entry.product ?? guideCode(entry.vaccineName ?? '')} />
    {edit && <form className="grid gap-2" key={JSON.stringify([entry.id, entry.vaccineName, entry.vaccineProduct, entry.vaccineKind, entry.vaccineDoseNumber, entry.vaccineTotalDoses])} onSubmit={event => {
      event.preventDefault()
      const form = new FormData(event.currentTarget)
      const name = String(form.get('name') ?? '').trim()
      if (!name) {
        setNameError('请填写接种证上的疫苗名称')
        return
      }
      setNameError('')
      void save({
        expectedUpdatedAt: entry.updatedAt,
        ...(name !== (entry.vaccineName ?? '') && { vaccineName: name }),
        vaccineProduct: form.get('product') || null, vaccineKind: form.get('kind'),
        vaccineDoseNumber: Number(form.get('dose')), vaccineTotalDoses: Number(form.get('total')),
      }, `/api/health/${entry.id}`)
    }}>
      <label className={fieldLabel}>接种证上的名称<input className={`${field} block w-full`} name="name" required maxLength={200} defaultValue={entry.vaccineName ?? ''} onChange={() => setNameError('')} /></label>
      {nameError && <p role="alert" className="text-xs font-medium text-red-600">{nameError}</p>}
      <label className={fieldLabel}>核实产品<select className={`${field} block w-full`} name="product" required={entry.productConflict} defaultValue={entry.productConflict ? '' : entry.product ?? ''}>
        <option value="">产品待核实</option>
        {productCodes.map(code => <option key={code} value={code}>{products[code][0]}</option>)}
      </select></label>
      {!entry.product && !entry.productConflict && entry.candidate && (
        <p className="text-xs text-amber-700">参考推测：{products[entry.candidate][0]}（请按接种证核实后再手动选择）</p>
      )}
      <div className="grid grid-cols-2 gap-2">
        <label className={fieldLabel}>当前针次<input className={`${field} block w-full`} name="dose" type="number" required min={1} max={20} defaultValue={entry.vaccineDoseNumber ?? ''} /></label>
        <label className={fieldLabel}>总针数<input className={`${field} block w-full`} name="total" type="number" required min={1} max={20} defaultValue={entry.vaccineTotalDoses ?? ''} /></label>
      </div>
      <p className="text-xs text-foreground-muted">请按接种证核对名称、产品和针次，无法确认时先保留原记录。</p>
      <label className={fieldLabel}>接种性质<select className={`${field} block w-full`} name="kind" defaultValue={entry.vaccineKind ?? 'routine'}>
        <option value="routine">常规接种</option><option value="emergency">应急接种</option>
      </select></label>
      <div className="flex flex-wrap items-center gap-2">
        <button className={primaryButton}>确认记录</button>
        <Link href={timelineDateHref} className={button}>去时间轴改日期</Link>
      </div>
    </form>}
  </section>
}

export function MemoDetail({ plan, edit, save, memo, compose, excludeRecordId }: Props & { memo: VaccineMemo; excludeRecordId?: string }) {
  const [linking, setLinking] = useState(false)
  const [confirm, setConfirm] = useState(false)
  const targets: Target[] = [...plan.items, ...plan.optionalTargets].filter(entry => memo.keys.includes(entry.itemKey))
  const topics = [...new Set([...memo.topics, ...targets.map(targetTopic)])]
  const related = plan.history.filter(entry =>
    entry.id !== excludeRecordId && (
      targets.some(target => target.fact?.id === entry.id) ||
      topics.includes(entry.product ?? guideCode(entry.vaccineName ?? '') as VaccineTopic)
    )
  )
  return <section className={`${card} space-y-3`}>
    <h3 className="font-semibold">{memo.title}</h3>
    <p>{formatBeijingDateTimeLabel(memo.scheduledAt)} · {memo.completed ? '待办已处理' : memo.date < plan.today ? '日期已过，待核对' : '家庭安排'}</p>
    {memo.conflict && <p className="text-amber-700">近期还有同类安排，请核对日期和针次。</p>}
    {targets.map(entry => <p key={entry.itemKey}>{entry.title} · {entry.fact ? `已记录 ${entry.fact.date}` : '尚未核实'}
      {!entry.fact && 'override' in entry && entry.override && <span className="block text-xs text-foreground-soft">
        医生安排 {entry.override.date}{entry.override.date !== memo.date ? '，与家庭安排不同，请核对' : ''}
      </span>}
    </p>)}
    {edit && !memo.completed && <>
      {!memo.consultation && <button className={primaryButton} onClick={() => compose('VACCINE', recordPatch(plan, targets[0]))}>去记录接种</button>}
      <form key={memo.scheduledAt} className="flex flex-wrap gap-2" onSubmit={event => {
        event.preventDefault()
        void save({ scheduledAt: toBeijingISO(String(new FormData(event.currentTarget).get('time'))), expectedUpdatedAt: memo.updatedAt }, `/api/memo/${memo.id}`)
      }}>
        <input className={`${field} w-full`} name="time" aria-label="修改待办时间" required type="datetime-local" defaultValue={toBeijingDatetimeLocal(memo.scheduledAt)} />
        <button className={button}>改期</button>
        {!confirm && <button className={dangerButton} type="button" onClick={() => setConfirm(true)}>结束待办</button>}
      </form>
      {confirm && <div className="space-y-2 rounded-xl bg-surface-muted p-3">
        <p className="text-xs text-foreground-soft">只结束这条待办，不会新增接种记录。</p>
        <div className="flex flex-wrap gap-2">
          <button className={dangerButton} onClick={async () => { if (await save({ completed: true, expectedUpdatedAt: memo.updatedAt }, `/api/memo/${memo.id}`)) setConfirm(false) }}>确认结束</button>
          <button className={button} onClick={() => setConfirm(false)}>取消</button>
        </div>
      </div>}
    </>}
    {edit && !memo.consultation && !memo.keys.length && !linking && <button className={button} onClick={() => setLinking(true)}>关联接种项目</button>}
    {edit && !!memo.keys.length && <button className={button} onClick={() => save({ action: 'unlink', memoId: memo.id, itemKeys: memo.keys })}>解除关联，保留待办</button>}
    {linking && <TargetPicker plan={plan} save={save} memo={memo} close={() => setLinking(false)} />}
    {topics.map(topic => <VaccineExplainer key={topic} topic={topic} />)}
    {!!related.length && <div className="space-y-2">
      <h3 className="font-semibold">相关接种记录</h3>
      <p className="text-xs text-foreground-muted">按名称或产品归类，剂次以接种证为准。</p>
      {related.map(entry => <RecordDetail key={entry.id} {...{ plan, edit, save, compose, entry }} />)}
    </div>}
  </section>
}

export function VaccineDetail({ plan, target, edit, save, compose }: Props & { target: Target }) {
  const [booking, book] = useState(false)
  const [confirmRemoveOverride, setConfirmRemoveOverride] = useState(false)
  const optional = plan.optional.find(entry => target.itemKey.startsWith(`optional:${entry.code}:`))
  const memo = plan.agenda.find(entry => entry.id === target.memo?.id)
  const fact = plan.history.find(entry => entry.id === target.fact?.id)
  return <>
    <section className={`${card} space-y-3`}>
      <h3 className="font-semibold">{target.title}</h3>
      {'month' in target && <>
        <p>参考 {target.month} 月龄 · {target.reason}</p>
        <p className="text-xs text-foreground-muted">参考时段 {target.earliest ?? '待核实'}{target.end && ` 至 ${target.end}`}</p>
        <a href={plan.source} target="_blank" rel="noreferrer" className="text-xs underline">{plan.version}</a>
      </>}
      {optional && <><p>{optional.preference} · {optional.status}</p><p>{optional.note}</p>
        <p className="text-xs text-foreground-muted">参考时段 {optional.start ?? '待核实'}{optional.end && ` 至 ${optional.end}`}</p>
        <a href={optional.source} target="_blank" rel="noreferrer" className="text-xs underline">查看依据</a></>}
      <p className="text-xs text-foreground-muted">参考时间不是实际接种日期；未记录不代表漏种。</p>
      {'override' in target && target.override && <p>
        医生安排：{target.override.date} · {target.override.reason}
        <span className="block text-xs text-foreground-muted">
          {target.fact ? '已有接种记录，不再提醒' : memo && !memo.completed ? '已关联家庭待办，不重复提醒' :
            target.override.date < plan.today ? '医生安排日期早于今天，不会再推送到龄提醒' :
              plan.membership?.growthDue ? '按医生安排日北京时间 9 时核对，不按程序参考日提醒' : '开启疫苗到龄核对后，按医生安排日提醒'}
        </span>
      </p>}
      {edit && !target.fact && <div className="flex flex-wrap gap-2">
        <button className={primaryButton} onClick={() => compose('VACCINE', recordPatch(plan, target))}>去记录接种</button>
        {(!memo || memo.completed) && !booking && <button className={button} onClick={() => book(true)}>加入接种待办</button>}
      </div>}
      {booking && <TargetPicker plan={plan} save={save} preferred={target.itemKey} close={() => book(false)} />}
      {'override' in target && edit && !target.fact && <details className="rounded-xl border border-border-soft bg-surface-muted p-3">
        <summary className="cursor-pointer font-semibold text-foreground-soft">{target.override ? '修改医生安排' : '记录医生安排'}</summary>
        <form key={JSON.stringify([target.itemKey, target.override?.date ?? null, target.override?.reason ?? null])} className="mt-3 space-y-2.5" onSubmit={event => {
          event.preventDefault()
          const values = new FormData(event.currentTarget)
          const reason = String(values.get('reason') ?? '').trim()
          if (!reason) return
          void save({ action: 'override', itemKeys: [target.itemKey], date: values.get('date'), reason })
        }}>
          <input required type="date" min={plan.birth} max="2100-12-31" className={`${field} w-full`} name="date" aria-label="医生建议日期" defaultValue={target.override?.date} />
          <input required name="reason" maxLength={200} className={`${field} w-full`} placeholder="安排原因" defaultValue={target.override?.reason} />
          <p className="text-xs text-foreground-muted">若医生安排日期早于今天，保存后仅作记录，不再推送到龄提醒。</p>
          <div className="flex flex-wrap gap-2">
            <button className={primaryButton}>保存安排</button>
            {target.override && !confirmRemoveOverride && <button type="button" className={dangerButton} onClick={() => setConfirmRemoveOverride(true)}>移除安排</button>}
          </div>
          {target.override && confirmRemoveOverride && (
            <div className="space-y-2 rounded-xl border border-border-soft bg-surface p-2.5">
              <p className="text-xs text-foreground-soft">确定要移除该医生安排吗？</p>
              <div className="flex flex-wrap gap-2">
                <button type="button" className={dangerButton} onClick={async () => {
                  if (await save({ action: 'override', itemKeys: [target.itemKey], date: null })) {
                    setConfirmRemoveOverride(false)
                  }
                }}>确认移除</button>
                <button type="button" className={button} onClick={() => setConfirmRemoveOverride(false)}>取消</button>
              </div>
            </div>
          )}
        </form>
      </details>}
      <VaccineExplainer topic={target.fact?.product ?? targetTopic(target)} expanded />
    </section>
    {memo && <MemoDetail {...{ plan, edit, save, compose, memo, excludeRecordId: fact?.id }} />}
    {fact && <RecordDetail {...{ plan, edit, save, compose, entry: fact }} />}
  </>
}

export function VaccineHistory(props: Props) {
  const [pendingOnly, filter] = useState(false)
  const pending = props.plan.history.filter(entry => entry.issue)
  const entries = pendingOnly ? pending : [...props.plan.history].reverse()
  return <>
    <div className="flex flex-wrap items-center justify-between gap-2">
      <strong>实际接种 · {props.plan.history.length} 条</strong>
      <button className={button} aria-pressed={pendingOnly} onClick={() => filter(!pendingOnly)}>{pendingOnly ? '查看全部' : `只看需核实的 ${pending.length} 条`}</button>
      {props.edit && <button className={primaryButton} onClick={() => props.compose('VACCINE', recordPatch(props.plan))}>+ 记录接种</button>}
    </div>
    {entries.map(entry => <details key={entry.id} className={card}>
      <summary className="cursor-pointer font-semibold">{entry.vaccineName || '接种记录'} · 第 {entry.vaccineDoseNumber ?? '?'} 剂
        <span className="ml-2 text-xs font-normal text-foreground-muted">{entry.date} · {entry.issue ? '待核实' : '已核实'}</span>
      </summary>
      <div className="mt-3"><RecordDetail {...props} entry={entry} /></div>
    </details>)}
    {!entries.length && <p>暂无匹配记录</p>}
  </>
}

export function OptionalVaccines({ plan, edit, save, compose }: Props) {
  const [booking, book] = useState<string>()
  return <>
    <p className="text-xs text-foreground-muted">选择意向只影响家庭计划，不能代替接种记录。不同产品的适用年龄可能不同。</p>
    {plan.optional.map(entry => {
      const bookingDisabled = entry.status === '超出参考窗口，请咨询门诊' || ['暂不考虑', '已完成'].includes(entry.preference)
      return <section key={entry.code} className={`${card} space-y-2`}>
      <h3 className="font-semibold">{vaccineGuide[entry.code].name}</h3>
      <p>{entry.preference} · {entry.status}{entry.start && ` · ${entry.start}`}{entry.end && ` 至 ${entry.end}`}</p>
      <p className="text-xs">{entry.note} <a href={entry.source} className="underline" target="_blank" rel="noreferrer">依据</a></p>
      {edit && <div className="flex flex-wrap gap-2">
        <select aria-label={`${entry.title}意向`} className={field} value={entry.preference} onChange={event => save({ action: 'choice', product: entry.code, preference: event.target.value })}>
          {preferences.map(value => <option key={value}>{value}</option>)}
        </select>
        <button className={button} disabled={bookingDisabled} title={bookingDisabled ? '当前状态暂不支持预约，请先核对意向或咨询门诊' : undefined} onClick={() => book(entry.bookingKey)}>添加预约</button>
        <button className={button} onClick={() => compose('VACCINE', recordPatch(plan, plan.optionalTargets.find(target => target.itemKey === entry.bookingKey)))}>记录接种</button>
      </div>}
      {booking === entry.bookingKey && !bookingDisabled && <TargetPicker plan={plan} save={save} preferred={booking} close={() => book(undefined)} />}
      <VaccineExplainer topic={entry.code} />
    </section>})}
  </>
}
