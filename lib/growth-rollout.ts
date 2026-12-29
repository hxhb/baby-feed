export function inGrowthPilot(babyId: string, configured = process.env.GROWTH_PILOT_BABY_IDS) {
  if (!configured?.trim()) return true
  return configured.split(',').some(entry => entry.trim() === babyId && babyId.length > 0)
}
