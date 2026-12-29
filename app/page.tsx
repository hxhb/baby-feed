import Dashboard from '@/components/Dashboard'
import { getPreloadedDashboardData } from '@/lib/server-dashboard'
import StatsBabyUnavailable from '@/components/StatsBabyUnavailable'

export default async function Home({ searchParams }: { searchParams: Promise<{ babyId?: string | string[] }> }) {
  const {
    initialBabies,
    initialSelectedBabyId,
    initialTodayRecords,
    initialTodayHealthRecords,
    initialSleepSourceRecords,
    initialRecentMemos,
    initialQuickRecordKeys,
    invalidBabySelection,
  } = await getPreloadedDashboardData((await searchParams).babyId)

  if (invalidBabySelection) return <div className="mx-auto max-w-4xl px-3 py-4 sm:px-4">
    <StatsBabyUnavailable tab="home" babies={initialBabies} />
  </div>

  return (
    <Dashboard
      key={initialSelectedBabyId}
      selectedBabyId={initialSelectedBabyId}
      initialBabies={initialBabies}
      initialTodayRecords={initialTodayRecords}
      initialTodayHealthRecords={initialTodayHealthRecords}
      initialSleepSourceRecords={initialSleepSourceRecords}
      initialRecentMemos={initialRecentMemos}
      initialQuickRecordKeys={initialQuickRecordKeys}
    />
  )
}
