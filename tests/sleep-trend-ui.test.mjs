import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'

const statsSource = readFileSync(new URL('../components/Stats.tsx', import.meta.url), 'utf8')
const cardSource = readFileSync(new URL('../components/NightSleepTrendCard.tsx', import.meta.url), 'utf8')
const dashboardSource = readFileSync(new URL('../components/Dashboard.tsx', import.meta.url), 'utf8')
const timelineSource = readFileSync(new URL('../components/Timeline.tsx', import.meta.url), 'utf8')
const dailyMetricsSource = readFileSync(new URL('../lib/daily-metrics.ts', import.meta.url), 'utf8')
const composerProviderSource = readFileSync(new URL('../components/RecordComposerProvider.tsx', import.meta.url), 'utf8')
const composerEditorSource = readFileSync(new URL('../components/record-composer/RecordComposerEditor.tsx', import.meta.url), 'utf8')

test('daily sleep chart uses sleep-cycle days, stacks night sleep with daytime naps, and dims incomplete days', () => {
  assert.match(statsSource, /stats\?\.sleepCycleTrend/)
  assert.match(statsSource, /summarizeSleepCycleDays\(sleepCycleDays\)/)
  assert.match(statsSource, /按醒来日统计（昨夜整觉 \+ 当日小睡）/)
  assert.match(statsSource, /<Bar dataKey="夜间睡眠" stackId="sleep"[^>]*name="昨夜睡眠\(小时\)"/)
  assert.match(statsSource, /<Bar dataKey="白天小睡" stackId="sleep"[^>]*name="当日小睡\(小时\)"/)
  assert.match(statsSource, /<LabelList dataKey="labelTop" content=\{renderSleepValueLabel\(sleepLabelFontSizeValue\)\} \/>/)
  assert.match(statsSource, /const nightHours = Math\.round\(nightMinutes \/ 60 \* 10\) \/ 10/)
  assert.match(statsSource, /const daytimeHours = Math\.round\(daytimeMinutes \/ 60 \* 10\) \/ 10/)
  assert.match(statsSource, /趋势总时长: day\.isIncomplete \|\| totalMinutes === 0 \? null : totalHours/)
  assert.match(statsSource, /fillOpacity=\{entry\.isIncomplete \? 0\.5 : 1\}/)
})

test('daily sleep tooltip explains the whole-night cycle and incomplete status', () => {
  assert.match(statsSource, /合计：\{durationStr\}/)
  assert.match(statsSource, /昨夜睡眠：\{formatSleepDuration\(d\.nightMinutes\)\}/)
  assert.match(statsSource, /当日小睡：\{formatSleepDuration\(d\.daytimeMinutes\)\}/)
  assert.match(statsSource, /今天还在累计小睡，暂不计入日均/)
  assert.match(statsSource, /formatNightDateLabel\(d\.nightDate\)/)

  assert.match(statsSource, /夜睡尚未结束，暂不计入日均/)
  assert.doesNotMatch(statsSource, /24:00 前.*次日 00:00 后/)
})

test('clicking a day column highlights the matching night row 1-to-1', () => {
  assert.match(statsSource, /const handleSleepBarClick = \(entry: unknown\) => \{/)
  assert.match(statsSource, /setHighlightedSleepDate\(previous => \(previous === date \? null : date\)\)/)
  assert.match(statsSource, /onClick=\{handleSleepBarClick\}/)
  assert.match(
    statsSource,
    /<NightSleepTrendCard[\s\S]*?entries=\{nightSleepTrend\}[\s\S]*?selectedDate=\{highlightedNightDate\}[\s\S]*?onSelectDate=\{handleNightSelect\}/,
  )
  assert.match(statsSource, /const highlightedNightDate = highlightedSleepDate[\s\S]*?\.nightDate/)
  assert.match(statsSource, /const match = sleepCycleDays\.find\(day => day\.nightDate === nightDate\)/)
  assert.match(statsSource, /nightDate: day\.nightDate,/)
  assert.match(cardSource, /const highlighted = selectedDate === entry\.nightDate\b/)
  assert.doesNotMatch(cardSource, /selectedDate === entry\.nightDate \|\| selectedDate === entry\.nextDate/)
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
  assert.match(cardSource, /role=\{scrollable \? 'region' : undefined\}/)
  assert.match(cardSource, /点击查看分段明细/)
  assert.match(cardSource, /仅有白天小睡/)
})

test('night rows stay compact: one header line plus a thin split track', () => {
  assert.match(cardSource, /px-1\.5 py-1 text-left/)
  assert.match(cardSource, /h-2\.5 overflow-hidden rounded-full sm:h-3/)
  assert.doesNotMatch(cardSource, /sm:grid-cols-/)
  assert.doesNotMatch(cardSource, /NightSplitCaption/)
  assert.doesNotMatch(cardSource, /TRACK_LABEL_MIN_PERCENT/)
})

test('night list shows up to seven nights without a scrollbar and caps itself above that', () => {
  assert.match(cardSource, /const NIGHT_VISIBLE_ROWS = 7/)
  assert.match(cardSource, /const scrollable = sortedEntries\.length > NIGHT_VISIBLE_ROWS/)
  assert.match(cardSource, /scrollable \? 'thin-scroll-region overflow-y-auto' : ''/)
  assert.match(cardSource, /querySelectorAll<HTMLElement>\('button'\)\)\.slice\(0, NIGHT_VISIBLE_ROWS\)/)
  assert.match(cardSource, /style=\{listMaxHeight \? \{ maxHeight: listMaxHeight \} : undefined\}/)
  assert.doesNotMatch(cardSource, /max-h-\[248px\]/)
  assert.doesNotMatch(cardSource, /sm:max-h-\[304px\]/)
})

test('the active timer bar is a compact collapsible pill, not a full-width card', () => {
  assert.match(composerProviderSource, /data-active-timer-bar=""/)
  assert.match(composerProviderSource, /pointer-events-none fixed inset-x-0 bottom-\[calc\(6\.5rem\+env\(safe-area-inset-bottom,0px\)\)\]/)
  const sharedTimer = readFileSync(new URL('../lib/ui/RecordComposer.tsx', import.meta.url), 'utf8')
  const styles = readFileSync(new URL('../lib/ui/shared.css', import.meta.url), 'utf8')
  assert.match(composerProviderSource, /<TimerPill .*onCollapse=\{updateTimerBarCollapsed\}/)
  assert.match(sharedTimer, /onCollapse\(true\)/)
  assert.match(sharedTimer, /onCollapse\(false\)/)
  assert.match(styles, /\.bf-timer-pill \{[^}]*var\(--surface-glass\)[^}]*border-radius: 999px;/)
  assert.doesNotMatch(composerProviderSource, /inset-x-3 bottom-\[calc\(7rem/)
  assert.doesNotMatch(composerProviderSource, /shadow-\[0_12px_36px_rgba\(15,23,42,0\.18\)\]/)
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

test('each bar labels only the total, with the split left to the tooltip', () => {
  assert.match(statsSource, /<LabelList dataKey="labelFlat" content=\{renderSleepValueLabel\(sleepLabelFontSizeValue\)\} \/>/)
  assert.match(statsSource, /<LabelList dataKey="labelTop" content=\{renderSleepValueLabel\(sleepLabelFontSizeValue\)\} \/>/)
  assert.match(statsSource, /labelFlat: daytimeMinutes > 0 \? '' : totalLabel/)
  assert.match(statsSource, /labelTop: daytimeMinutes > 0 \? totalLabel : ''/)
  assert.match(statsSource, /点击柱体高亮对应夜晚/)
  assert.doesNotMatch(statsSource, /renderSleepStackLabel|SLEEP_LABEL_LINE_COLORS|labelBlock/)
  assert.doesNotMatch(statsSource, /sleepLabelStyle, '夜'|sleepLabelStyle, '昼'/)
  assert.doesNotMatch(statsSource, /useNarrowChart|hideSleepBarLabels/)
  assert.doesNotMatch(statsSource, /dataKey="sleepLabel"/)
})

test('bar labels pick their granularity from the measured bar slot', () => {
  assert.match(statsSource, /onWidthChange=\{setSleepChartWidth\}/)
  assert.match(statsSource, /sleepBarSlotWidth\(sleepChartWidth, sleepCycleDays.length\)/)
  assert.match(statsSource, /pickSleepLabelStyle\(sleepBarSlot\)/)
  assert.match(statsSource, /sleepLabelFontSize\(sleepLabelStyle, sleepBarSlot\)/)
})

test('dense ranges swap the bar legend for the line legend and drop the click hint', () => {
  assert.match(
    statsSource,
    /\{isDenseRange \? \(\s*<>\s*<span className="flex items-center gap-1">\s*<span className="h-0 w-4 border-t-2 border-plum-500" \/>\s*总睡眠/,
  )
  assert.match(statsSource, /border-t-2 border-dashed border-plum-500/)
  assert.match(
    statsSource,
    /\{hasIncompleteSleepDay \? \(\s*<span className="text-foreground-subtle">半透明为今日累计中<\/span>\s*\) : null\}[\s\S]*?<span className="text-foreground-subtle">点击柱体高亮对应夜晚<\/span>/,
  )
})

test('daily trend charts reserve right margin for the last axis label', () => {
  const margins = [
    ...statsSource.matchAll(
      /<ComposedChart data=\{(?:chartData|sleepChartData|diaperChartData|feedingStructureData|breastSideData)\} margin=\{\{ top: \d+, right: (\d+)/g,
    ),
  ]
  assert.equal(margins.length, 5)
  for (const [, right] of margins) {
    assert.ok(Number(right) >= 16, `right margin ${right} clips the last tick label`)
  }
})

test('dashboard and timeline merge daily sleep intervals and dashboard exposes one-tap wake up', () => {
  const service = readFileSync(new URL('../lib/day-records-service.ts', import.meta.url), 'utf8')
  const panel = readFileSync(new URL('../lib/ui/DashboardDay.tsx', import.meta.url), 'utf8')
  const shared = readFileSync(new URL('../lib/dashboard.ts', import.meta.url), 'utf8')
  assert.match(service, /summarizeDayMetrics\(feedingRecords, healthRecords, dateStr/)
  assert.match(panel, /day\.summary\.activeOngoingSleep/)
  assert.match(dashboardSource, /<DayPanel/)
  assert.match(dashboardSource, /openFinishSleep\(\{/)
  assert.match(shared, /getDashboardSleepDisplayTime/)
  assert.match(timelineSource, /summarizeDayMetrics\(feedingRecords, healthRecords, currentDateStr\)/)
  assert.match(timelineSource, /sleepSourceRecords: initialSleepSourceRecords/)
  assert.match(timelineSource, /sleepCycleOverride\?\.key === dayKey/)
  assert.match(service, /sleepSourceRecords: sleepCycleRecords \?\? healthRecords/)
  assert.match(dailyMetricsSource, /buildSleepTrend\(sleepRecords/)
  assert.match(dailyMetricsSource, /findActiveOngoingSleep\(sleepRecords/)
})

test('live sleep timer persists to DB, syncs across devices, and closes via PUT', () => {
  assert.match(composerProviderSource, /readOngoingSleep\(recordRequest\(targetBabyId, [^)]+\), targetBabyId\)/)
  assert.match(composerProviderSource, /syncOngoingSleepFromServer/)
  const timer = readFileSync(new URL('../lib/record-timer.ts', import.meta.url), 'utf8')
  assert.match(timer, /findActiveOngoingSleep\(/)
  const client = readFileSync(new URL('../lib/record-client.ts', import.meta.url), 'utf8')
  assert.match(composerProviderSource, /startSleep\(recordRequest\(babyId, [^)]+\), babyId\)/)
  assert.match(timer, /method: 'POST'[\s\S]*?type: 'SLEEP'/)
  assert.match(composerProviderSource, /openFinishSleep/)
  assert.match(composerEditorSource, /await saveRecord\(/)
  assert.match(client, /currentSleepWrite\(request, draft\.babyId, draft\.editingRecordId, draft\.originalSleepStart\)/)
  assert.match(timer, /expectOpen=true/)
  assert.match(client, /method = isClosingOngoingSleep \? 'PUT' : 'POST'/)
  assert.match(composerEditorSource, /确认醒来并保存/)
})
