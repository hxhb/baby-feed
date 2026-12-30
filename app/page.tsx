import Dashboard from '@/components/Dashboard'
import StatsBabyUnavailable from '@/components/StatsBabyUnavailable'
import { getPreloadedDashboardData } from '@/lib/server-dashboard'

export default async function Home({ searchParams }: { searchParams: Promise<{ babyId?: string | string[] }> }) {
  const { invalidBabySelection, ...dashboard } = await getPreloadedDashboardData((await searchParams).babyId)
  if (invalidBabySelection) return <div className="mx-auto max-w-4xl px-3 py-4 sm:px-4">
    <StatsBabyUnavailable tab="home" babies={dashboard.initialBabies} />
  </div>
  return <Dashboard key={dashboard.initialDay?.babyId} {...dashboard} />
}
