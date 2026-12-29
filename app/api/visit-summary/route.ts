import { careEndpoint } from '@/lib/growth-api'
import { visitSummary } from '@/lib/visit-summary'

export const GET = careEndpoint('VIEWER', () => true, babyId => visitSummary(babyId))
