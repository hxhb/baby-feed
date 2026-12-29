import Link from 'next/link'
import { StatsPanel } from '@/components/StatsUi'
import { statsHref, type StatsTab } from '@/lib/stats-navigation'

export default function StatsBabyUnavailable({ tab, babies = [] }: { tab: StatsTab | 'home'; babies?: { id: string; name: string }[] }) {
  const href = (babyId?: string) => tab === 'home' ? (babyId ? `/?babyId=${encodeURIComponent(babyId)}` : '/') : statsHref(tab, babyId)
  return <StatsPanel className="space-y-3 text-center">
    <h2 className="text-lg font-bold text-foreground">无法访问该宝宝</h2>
    <p className="text-sm text-foreground-muted">宝宝不存在、标识无效或当前账号没有权限。未加载其他宝宝的资料。</p>
    {babies.length > 0 && <div className="flex flex-wrap justify-center gap-2">
      {babies.map(baby => <Link key={baby.id} href={href(baby.id)} className="inline-flex min-h-11 max-w-full items-center rounded-xl bg-brand-50 px-4 text-sm font-semibold text-brand-700">
        <span className="truncate">选择 {baby.name}</span>
      </Link>)}
    </div>}
    <div className="flex flex-wrap justify-center gap-3">
      <Link href={href()} className="inline-flex min-h-11 items-center px-3 text-sm font-semibold text-foreground-soft">返回默认视图</Link>
      <Link href="/settings" className="inline-flex min-h-11 items-center px-3 text-sm font-semibold text-foreground-soft">返回设置</Link>
    </div>
  </StatsPanel>
}
