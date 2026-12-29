'use client'

import { useState } from 'react'
import { abilities, type ObservationReport } from '@/lib/milestones'
import { getBeijingDateStr, getBeijingTimeStr, monthAnchor, shiftBeijingDate } from '@/lib/beijing-date'
import { button, card, dangerButton, field, primaryButton, type Compose, type Save } from './growth-ui'

export function Development({ data, babyId, today, birth, month, initialSkill, edit, save, compose }: {
  data: ObservationReport; babyId: string; today: string; birth: string; month: number; initialSkill?: string; edit: boolean; save: Save; compose: Compose
}) {
  const [selected, select] = useState<string>(() => (
    initialSkill && abilities.some(entry => entry[0] === initialSkill) ? initialSkill : 'roll'
  ))
  const [record, setEditing] = useState<ObservationReport['records'][number]>()
  const [confirm, setConfirm] = useState<ObservationReport['records'][number]>()
  const editing = record?.id
  const refresh = () => window.dispatchEvent(new CustomEvent('baby-feed:records-updated'))
  const [, , label, play, safety] = abilities.find(entry => entry[0] === selected) ?? abilities[0]
  const first = data.records.find(entry => entry.first && entry.skill === selected)
  const defaultDate = [today, shiftBeijingDate(monthAnchor(birth, month + 1), -1)].sort()[0]
  return <>
    <section className={`${card} space-y-3`}>
      <p>每个宝宝的节奏不同。选择一项本领，记录实际观察。</p>
      <select className={`${field} w-full`} aria-label="观察项目" value={selected} onChange={event => select(event.target.value)}>
        {abilities.map(([code, area, title]) => <option key={code} value={code}>{area} · {title}</option>)}
      </select>
      {first && <p>第一次观察到 · {first.date}（{first.age?.months} 个月 {first.age?.days} 天）</p>}
      <p>一起玩　{play} 根据兴趣和能力选择，疲倦时停止。</p>
      <p>安全提醒　{safety}</p>
      {edit && <form key={editing ?? 'new'} id="milestone-editor" className="space-y-2" onSubmit={async event => {
        event.preventDefault()
        const form = event.currentTarget
        if (await save({ action: 'save', skill: selected, ...(record ? { id: record.id, expectedUpdatedAt: record.updatedAt } : {}), ...Object.fromEntries(new FormData(form)) }, '/api/milestones', refresh)) {
          form.reset()
          setEditing(undefined)
        }
      }}>
        <input aria-label="观察日期" type="date" name="date" className={`${field} w-full`} min={birth} max={today} required defaultValue={record?.date ?? defaultDate} />
        <textarea className={`${field} w-full`} name="description" aria-label="观察描述" maxLength={500} placeholder="当时发生了什么？" defaultValue={record?.description} />
        <div className="flex flex-wrap gap-2">
          <button className={primaryButton}>{editing ? '保存修改' : '添加观察'}</button>
          {editing && <button type="button" className={button} onClick={() => setEditing(undefined)}>取消编辑</button>}
          <button type="button" className={button} onClick={() => compose('MEMO', { babyId, memoTitle: `${label} · 家庭防护`, memoContent: safety, editingRecordId: null })}>防护加入待办</button>
        </div>
      </form>}
    </section>
    <h3 className="font-semibold">全部发育瞬间 · {data.records.length}</h3>
    {data.records.map(entry => <article className={`${card} space-y-2`} key={entry.id}>
      <strong>{entry.title} {entry.first && '· 首次观察'}</strong>
      <p className="text-xs text-foreground-muted">{entry.date} · {entry.age ? `${entry.age.months} 个月 ${entry.age.days} 天` : '请核实日期'}</p>
      <p className="break-words">{entry.description}</p>
      {entry.updatedAt && <p className="text-xs text-foreground-muted">最后修改：{entry.updatedByLabel} · {getBeijingDateStr(entry.updatedAt)} {getBeijingTimeStr(entry.updatedAt)}</p>}
      {edit && <div className="flex flex-wrap gap-2">
        <button className={button} onClick={() => { select(entry.skill); setEditing(entry); document.getElementById('milestone-editor')?.scrollIntoView({ block: 'center' }) }}>编辑</button>
        {confirm?.id === entry.id ? <>
          <span className="self-center text-xs font-medium text-red-700">删除这次观察？</span>
          <button className={dangerButton} onClick={async () => {
            if (await save({ action: 'remove', id: entry.id, expectedUpdatedAt: confirm.updatedAt }, '/api/milestones', refresh)) setEditing(undefined)
            setConfirm(undefined)
          }}>确认删除</button>
          <button className={button} onClick={() => setConfirm(undefined)}>取消</button>
        </> : <button className={dangerButton} onClick={() => setConfirm(entry)}>删除</button>}
      </div>}
    </article>)}
  </>
}
