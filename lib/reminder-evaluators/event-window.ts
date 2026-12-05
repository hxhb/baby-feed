import { buildEventWindowFireKey } from '../reminder-core.ts'
import type { RuleEvaluator, ReminderRuleForEval, EvaluateResult } from './index.ts'

interface EventWindowTriggerConfig {
  anchorTime: string
  windowHours: number
  repeatIntervalMinutes: number
}

export const eventWindowEvaluator: RuleEvaluator = {
  async evaluate(rule: ReminderRuleForEval, now: Date): Promise<EvaluateResult> {
    const config: EventWindowTriggerConfig = JSON.parse(rule.triggerConfig)
    const anchor = new Date(config.anchorTime)
    const windowEndMs = anchor.getTime() + config.windowHours * 60 * 60 * 1000

    // Window expired — auto-disable rule
    if (now.getTime() > windowEndMs) {
      return { shouldFire: false, disableRule: true }
    }

    const advanceMs = rule.advanceMinutes * 60 * 1000
    const advancedNow = new Date(now.getTime() + advanceMs)
    const elapsedSinceAnchor = advancedNow.getTime() - anchor.getTime()
    const intervalMs = Math.max(config.repeatIntervalMinutes, 1) * 60 * 1000
    const currentSlot = Math.floor(elapsedSinceAnchor / intervalMs)
    const nextSlotNumber = Math.max(1, currentSlot + 1)
    const nextCheckAt = new Date(
      Math.min(anchor.getTime() + nextSlotNumber * intervalMs - advanceMs, windowEndMs + 1000),
    )

    if (rule.lastFiredAt) {
      const lastElapsed = rule.lastFiredAt.getTime() + advanceMs - anchor.getTime()
      const lastSlot = Math.floor(lastElapsed / intervalMs)
      if (currentSlot >= 1 && currentSlot > lastSlot) {
        return {
          shouldFire: true,
          fireKey: buildEventWindowFireKey(currentSlot),
          nextCheckAt,
          context: { slot: currentSlot, windowEnd: new Date(windowEndMs).toISOString() },
        }
      }
      return { shouldFire: false, nextCheckAt }
    } else {
      // First fire — only after first full interval
      if (currentSlot >= 1) {
        return {
          shouldFire: true,
          fireKey: buildEventWindowFireKey(currentSlot),
          nextCheckAt,
          context: { slot: currentSlot, windowEnd: new Date(windowEndMs).toISOString() },
        }
      }
      return { shouldFire: false, nextCheckAt }
    }
  },
}
