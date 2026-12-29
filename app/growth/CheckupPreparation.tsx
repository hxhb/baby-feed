'use client'

import { checkupPreparation, checkupPreparationSources, sharedBloodPreparation } from '@/lib/checkup-preparation'
import type { Checkup } from '@/lib/checkups'

export function CheckupPreparation({ node, premature, showTitle = false }: {
  node: Checkup; premature?: boolean; showTitle?: boolean
}) {
  const content = checkupPreparation(node)
  if (!content) return null
  return <section className="min-w-0 space-y-3 rounded-xl bg-surface-muted p-3 text-sm leading-relaxed">
    {showTitle && <div className="flex flex-wrap items-center gap-2">
      <h4 className="font-semibold">{node.title}</h4>
      {content.completed && <span className="text-xs font-medium text-sage-700">已到访</span>}
    </div>}
    {content.completed && <p className="text-xs text-foreground-muted">以下供回顾或后续沟通，不需要因此再次到访。</p>}
    <div className="space-y-1.5">
      <h4 className="text-sm font-bold text-sage-700">这次关注什么</h4>
      <ul className="list-disc space-y-1 pl-4 text-foreground-soft">
        {content.attention.map(text => <li key={text}>{text}</li>)}
      </ul>
    </div>
    <div className="space-y-1.5">
      <h4 className="text-sm font-bold text-sage-700">可以问医生</h4>
      <ul className="space-y-1.5">
        {content.questions.map((question, index) => <li key={question} className="flex gap-2">
          <span aria-hidden className="shrink-0 text-xs font-semibold leading-6 text-foreground-muted">{index + 1}.</span>
          <span className="min-w-0 flex-1">{question}</span>
        </li>)}
      </ul>
    </div>
    {premature && <p className="text-xs leading-5 text-amber-700">早产宝宝按随访团队的个体化安排，请向医生核对矫正年龄下的发育观察、喂养与额外随访需要。</p>}
    <div className="space-y-1 border-t border-border-soft pt-2 text-xs leading-5 text-foreground-muted">
      <p>供家长沟通参考，不替代医生评估；实际安排以随访机构为准。</p>
      <div className="flex flex-wrap gap-x-2 gap-y-1">
        {content.sources.map(source => <a key={source.url} href={source.url} target="_blank" rel="noreferrer" className="break-words underline">{source.title}</a>)}
      </div>
    </div>
  </section>
}

export function SharedBloodPreparation({ node, premature }: { node: Checkup; premature?: boolean }) {
  const content = sharedBloodPreparation(node)
  if (!content || content.status === 'recorded') return null
  return <section className="space-y-2 rounded-xl bg-surface-muted p-3 text-xs leading-5 text-foreground-soft">
    <h4 className="text-sm font-semibold">阶段血检 · 不是新增儿保到访</h4>
    <p>{content.attention}</p>
    <p><strong>可以问医生：</strong>{content.question}</p>
    {premature && <p className="text-amber-700">早产宝宝的检查时间和随访计划以随访团队安排为准。</p>}
    <a href={checkupPreparationSources.care.url} target="_blank" rel="noreferrer" className="text-foreground-muted underline">{checkupPreparationSources.care.title}</a>
  </section>
}
