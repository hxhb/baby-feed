import { notFound } from 'next/navigation'
import GrowthPageContent from './GrowthPageContent'
import type { GrowthQuery } from '@/lib/growth-timeline'

export default async function LegacyGrowthPage({ searchParams }: { searchParams: Promise<GrowthQuery & { babyId?: string | string[] }> }) {
  if (process.env.GROWTH_ENTRY_ENABLED === 'false') notFound()
  return <GrowthPageContent query={await searchParams} />
}
