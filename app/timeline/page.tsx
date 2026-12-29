import TimelinePageClient from './TimelinePageClient'
import { getPreloadedTimelinePageData } from '@/lib/server-timeline'

export default async function TimelinePage({ searchParams }: { searchParams: Promise<{ date?: string | string[]; babyId?: string | string[] }> }) {
  const {
    initialBabies,
    initialSelectedBabyId,
    initialDate,
    initialDatePinned,
    initialRecords,
    initialSleepSourceRecords,
    initialValidDates,
  } = await getPreloadedTimelinePageData(await searchParams)

  return (
    <TimelinePageClient
      key={`${initialSelectedBabyId}:${initialDate}`}
      initialBabies={initialBabies}
      initialSelectedBabyId={initialSelectedBabyId}
      initialDate={initialDate}
      preserveInitialDate={initialDatePinned}
      initialRecords={initialRecords}
      initialSleepSourceRecords={initialSleepSourceRecords}
      initialValidDates={initialValidDates}
    />
  )
}
