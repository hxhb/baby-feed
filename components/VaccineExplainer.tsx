'use client'

import { vaccineGuide, type VaccineTopic } from '@/lib/vaccine-guide'

export function AfterCare() {
  return <div className="space-y-2 text-sm leading-6">
    <p>接种后在现场观察 30 分钟。回家后留意精神、吃奶、呼吸和体温。轻微红肿或低热通常会自行缓解。</p>
    <p>症状持续、加重或宝宝明显不舒服，请联系接种门诊或儿科。未满 3 个月的宝宝体温达到 38°C，请立即就医。</p>
    <p className="font-semibold text-red-700">如果呼吸困难、脸或喉咙突然肿胀、抽搐或叫不醒，立即拨打 120。</p>
    <p className="text-xs text-stone-500">接种后出现的不适也可能有其他原因。不同产品反应有差异，请以实际说明书和医生评估为准。</p>
  </div>
}

export default function VaccineExplainer({ topic, expanded = false }: { topic?: VaccineTopic | null; expanded?: boolean }) {
  if (!topic) return <p className="text-sm text-stone-600">请先核实接种证上的疫苗全名，再查看对应说明。</p>
  const entry = vaccineGuide[topic]
  return <details open={expanded} className="rounded-xl bg-sage-50 px-3.5 py-3 text-sm leading-6 text-sage-900">
    <summary className="cursor-pointer font-semibold">{entry.name} · 防什么？接种后要留意什么？</summary>
    <div className="mt-2 space-y-2">
      <p><strong>预防什么　</strong>{entry.benefit}</p>
      <p><strong>可能的反应　</strong>{entry.reaction}</p>
      <details><summary className="cursor-pointer font-semibold">回家怎么观察，什么时候就医？</summary><AfterCare /></details>
      <a className="text-xs underline" href={entry.source} target="_blank" rel="noreferrer">查看资料来源</a>
    </div>
  </details>
}
