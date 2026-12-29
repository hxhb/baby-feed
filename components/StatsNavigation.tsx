'use client'

import { ClipboardList, Lightbulb, Sprout, TrendingUp } from 'lucide-react'
import type { ReactNode } from 'react'
import { StatsPanel, StatsSegmentedTabs } from '@/components/StatsUi'
import { useGrowthVisibility } from './GrowthVisibility'
import type { StatsTab } from '@/lib/stats-navigation'

export default function StatsNavigation({ value, onChange, className }: {
  value: StatsTab; onChange: (tab: StatsTab) => void; className?: string
}) {
  const growthVisible = useGrowthVisibility()
  const items = [
    { key: 'dashboard', label: growthVisible ? '趋势' : '趋势与疫苗', description: '查看趋势工作台与疫苗记录', icon: TrendingUp },
    ...(growthVisible ? [{ key: 'growth', label: '成长', description: '查看月龄指南、疫苗与儿保', icon: Sprout }] : []),
    { key: 'insights', label: growthVisible ? '洞察' : '数据洞察', description: '查看喂养、成长与健康洞察', icon: Lightbulb },
    { key: 'memos', label: growthVisible ? '备忘' : '备忘列表', description: '查看备忘录与待办事项', icon: ClipboardList },
  ]
  return <StatsSegmentedTabs items={items} value={value} onChange={key => onChange(key as StatsTab)} className={className} />
}

export function StatsToolbar({ value, onChange, rangePicker, children }: {
  value: StatsTab; onChange: (tab: StatsTab) => void; rangePicker?: ReactNode; children?: ReactNode
}) {
  return <StatsPanel padding="toolbar">
    <div className="flex flex-col gap-2 lg:flex-row lg:items-center lg:gap-3">
      <StatsNavigation value={value} onChange={onChange} className="w-full lg:flex-1" />
      {rangePicker && <div className="border-t border-border-soft px-1 pt-2 lg:ml-auto lg:w-auto lg:shrink-0 lg:border-l lg:border-t-0 lg:pl-3 lg:pt-0">{rangePicker}</div>}
    </div>
    {children && <div className="mt-2 border-t border-border-soft px-1 pt-2">{children}</div>}
  </StatsPanel>
}
