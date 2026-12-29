'use client'

import { useCallback, useState } from 'react'
import { invalidateRequestCache } from '@/lib/client-request-cache'
import Timeline from '@/components/Timeline'
import BabyAccessBoundary from '@/components/BabyAccessBoundary'
import { useGrowthVisibility } from '@/components/GrowthVisibility'
import { babyNavigationHref } from '@/lib/stats-navigation'
import type { PreloadedBaby } from '@/lib/server-babies'
import type { PreloadedTimelineRecord, PreloadedTimelineSleepSource } from '@/lib/server-timeline'

interface Props {
  initialBabies: PreloadedBaby[]
  initialSelectedBabyId: string | null
  initialDate: string
  preserveInitialDate?: boolean
  initialRecords: PreloadedTimelineRecord[]
  initialSleepSourceRecords?: PreloadedTimelineSleepSource[]
  initialValidDates: string[]
}

export default function TimelinePageClient({
  initialBabies,
  initialSelectedBabyId,
  initialDate,
  preserveInitialDate,
  initialRecords,
  initialSleepSourceRecords,
  initialValidDates,
}: Props) {
  const [selectedBabyId, setSelectedBabyId] = useState<string | null>(initialSelectedBabyId)
  const [switched, setSwitched] = useState(false)
  const growthEnabled = useGrowthVisibility() && initialBabies.some(baby => baby.id === selectedBabyId && baby.growthEnabled !== false)
  const selectBaby = useCallback((babyId: string | null) => {
    if (babyId) {
      window.history.replaceState(null, '', babyNavigationHref('/timeline', babyId))
      invalidateRequestCache(`timeline:${babyId}:`)
      invalidateRequestCache(`timeline-dates:${babyId}`)
    }
    setSwitched(true)
    setSelectedBabyId(babyId)
  }, [])

  return (
    <BabyAccessBoundary key={selectedBabyId} babyId={selectedBabyId}>
      <Timeline
        growthEnabled={growthEnabled}
        selectedBabyId={selectedBabyId}
        onSelectBaby={selectBaby}
        initialBabies={initialBabies}
        initialSelectedBabyId={switched ? null : initialSelectedBabyId}
        initialDate={switched ? undefined : initialDate}
        preserveInitialDate={!switched && preserveInitialDate}
        initialRecords={switched ? [] : initialRecords}
        initialSleepSourceRecords={switched ? undefined : initialSleepSourceRecords}
        initialValidDates={switched ? [] : initialValidDates}
      />
    </BabyAccessBoundary>
  )
}
