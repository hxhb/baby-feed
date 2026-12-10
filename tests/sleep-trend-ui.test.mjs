import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'

const statsSource = readFileSync(new URL('../components/Stats.tsx', import.meta.url), 'utf8')
const cardSource = readFileSync(new URL('../components/NightSleepTrendCard.tsx', import.meta.url), 'utf8')

test('daily sleep chart stacks night sleep over daytime naps and keeps the total label', () => {
  assert.match(statsSource, /<Bar dataKey="夜间睡眠" stackId="sleep"[^>]*name="夜间睡眠\(小时\)"/)
  assert.match(statsSource, /<Bar dataKey="白天小睡" stackId="sleep"[^>]*name="白天小睡\(小时\)"/)
  assert.match(statsSource, /<LabelList dataKey="sleepLabel" position="top"/)
  assert.match(statsSource, /夜间睡眠: Math\.round\(nightMinutes \/ 60 \* 10\) \/ 10/)
  assert.match(statsSource, /白天小睡: Math\.round\(daytimeMinutes \/ 60 \* 10\) \/ 10/)
})

test('daily sleep tooltip explains the cross-day split', () => {
  assert.match(statsSource, /总时长：\{durationStr\}/)
  assert.match(statsSource, /夜间睡眠：\{formatSleepDuration\(d\.nightMinutes\)\}/)
  assert.match(
    statsSource,
    /24:00 前 \{formatSleepDuration\(d\.beforeMidnightMinutes\)\} · 次日 00:00 后 \{formatSleepDuration\(d\.afterMidnightMinutes\)\}/,
  )
  assert.match(statsSource, /白天小睡：\{formatSleepDuration\(d\.daytimeMinutes\)\}/)
})

test('clicking a day column highlights the matching night rows', () => {
  assert.match(statsSource, /const handleSleepBarClick = \(entry: unknown\) => \{/)
  assert.match(statsSource, /setHighlightedSleepDate\(previous => \(previous === date \? null : date\)\)/)
  assert.match(statsSource, /onClick=\{handleSleepBarClick\}/)
  assert.match(
    statsSource,
    /<NightSleepTrendCard[\s\S]*?entries=\{nightSleepTrend\}[\s\S]*?selectedDate=\{highlightedSleepDate\}[\s\S]*?onSelectDate=\{setHighlightedSleepDate\}/,
  )
})

test('night sleep card renders KPI summary and a midnight-split timeline', () => {
  assert.match(cardSource, /computeNightSleepWindow\(entries\)/)
  assert.match(cardSource, /buildNightSleepBars\(entry\)/)
  assert.match(cardSource, /MIDNIGHT_OFFSET_MINUTES/)
  assert.match(cardSource, /var\(--night-sleep-before\)/)
  assert.match(cardSource, /var\(--night-sleep-after\)/)
  assert.match(cardSource, /var\(--night-sleep-midnight\)/)
  assert.match(cardSource, /label="平均\/晚"/)
  assert.match(cardSource, /label="夜醒"/)
  assert.match(cardSource, /label="最长连续"/)
  assert.match(cardSource, /作息/)
  assert.match(cardSource, /formatNightSplitText\(entry\)/)
})

test('the KPI strip shows per-night quality metrics instead of week totals', () => {
  assert.doesNotMatch(cardSource, /label="总计"/)
  assert.doesNotMatch(cardSource, /totalNightMinutes/)
  assert.doesNotMatch(cardSource, /totalBeforeMinutes/)
  assert.doesNotMatch(cardSource, /totalAfterMinutes/)
  assert.match(cardSource, /summary\.averageWakeCount/)
  assert.match(cardSource, /summary\.totalWakeCount/)
  assert.match(cardSource, /summary\.longestStretchMinutes/)
  assert.match(cardSource, /summary\.bedtimeSpreadMinutes/)
  assert.match(cardSource, /±\{summary\.bedtimeSpreadMinutes\}分/)
})

test('night sleep card exposes per-segment details accessibly', () => {
  assert.match(cardSource, /aria-expanded=\{isExpanded\}/)
  assert.match(cardSource, /role=\{sortedEntries\.length > NIGHT_VISIBLE_ROWS \? 'region' : undefined\}/)
  assert.match(cardSource, /点击查看分段明细/)
  assert.match(cardSource, /仅有白天小睡/)
})

test('night rows stay compact: one header line plus a thin split track', () => {
  assert.match(cardSource, /px-1\.5 py-1 text-left/)
  assert.match(cardSource, /max-h-\[248px\] space-y-0\.5 overflow-y-auto/)
  assert.match(cardSource, /h-2\.5 overflow-hidden rounded-full sm:h-3/)
  assert.doesNotMatch(cardSource, /sm:grid-cols-/)
  assert.doesNotMatch(cardSource, /NightSplitCaption/)
  assert.doesNotMatch(cardSource, /TRACK_LABEL_MIN_PERCENT/)
})

test('every night row shows its own duration and the 0 点前 / 0 点后 split', () => {
  assert.match(cardSource, /function NightSplitInline/)
  assert.match(cardSource, />前</)
  assert.match(cardSource, />后</)
  assert.match(cardSource, /entry\.beforeMidnightMinutes/)
  assert.match(cardSource, /entry\.afterMidnightMinutes/)
  assert.match(cardSource, /formatSleepDuration\(entry\.totalMinutes\)/)
  assert.match(cardSource, /formatSleepDuration\(before\)/)
  assert.match(cardSource, /formatSleepDuration\(after\)/)
  assert.match(cardSource, /0 点前 /)
  assert.match(cardSource, /0 点后 /)
})
