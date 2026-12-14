import test from 'node:test'
import assert from 'node:assert/strict'

import {
  buildMergedDaySleepSegments,
  parseIncludeHistory,
  parseStatsDayInclude,
} from '../lib/stats-query.ts'

test('parseStatsDayInclude handles empty, valid, deduplicated, and invalid tokens', () => {
  const empty = parseStatsDayInclude(null)
  assert.equal(empty.valid, true)
  assert.deepEqual(Array.from(empty.includes), [])

  const blank = parseStatsDayInclude('  , ')
  assert.equal(blank.valid, true)
  assert.deepEqual(Array.from(blank.includes), [])

  const valid = parseStatsDayInclude('feeding, health, sleepSegments, sleepCycle, growth, memo, feeding')
  assert.equal(valid.valid, true)
  assert.deepEqual(Array.from(valid.includes), [
    'feeding',
    'health',
    'sleepSegments',
    'sleepCycle',
    'growth',
    'memo',
  ])

  const invalid = parseStatsDayInclude('feeding,unknownField')
  assert.equal(invalid.valid, false)
  assert.match(invalid.error, /unknownField/)
})

test('parseIncludeHistory defaults to true and rejects invalid strings', () => {
  assert.deepEqual(parseIncludeHistory(null), { valid: true, includeHistory: true })
  assert.deepEqual(parseIncludeHistory(''), { valid: true, includeHistory: true })
  assert.deepEqual(parseIncludeHistory('true'), { valid: true, includeHistory: true })
  assert.deepEqual(parseIncludeHistory('false'), { valid: true, includeHistory: false })

  const invalid = parseIncludeHistory('0')
  assert.equal(invalid.valid, false)
})

test('buildMergedDaySleepSegments clips cross-midnight sleep and merges overlapping intervals', () => {
  const result = buildMergedDaySleepSegments(
    [
      // Cross-midnight: 2026-12-13 21:10 -> 2026-12-14 06:50 (410 min on 12-14)
      {
        id: 'night-1',
        sleepStartTime: new Date('2026-12-13T13:10:00.000Z'),
        sleepEndTime: new Date('2026-12-13T22:50:00.000Z'),
        sleepQuality: null,
        notes: null,
      },
      // Two overlapping daytime naps on 2026-12-14: 10:45-12:05 and 11:30-12:20 -> merged 10:45-12:20 (95 min)
      {
        id: 'nap-1',
        sleepStartTime: new Date('2026-12-14T02:45:00.000Z'),
        sleepEndTime: new Date('2026-12-14T04:05:00.000Z'),
        sleepQuality: 'GOOD',
        notes: '  小睡  ',
      },
      {
        id: 'nap-dup',
        sleepStartTime: new Date('2026-12-14T03:30:00.000Z'),
        sleepEndTime: new Date('2026-12-14T04:20:00.000Z'),
        sleepQuality: null,
        notes: null,
      },
      // Ongoing sleep without end time should be excluded from completed segments
      {
        id: 'open-1',
        sleepStartTime: new Date('2026-12-14T06:00:00.000Z'),
        sleepEndTime: null,
        sleepQuality: null,
        notes: null,
      },
      // Dirty record longer than 24 hours should be excluded just like calculateMergedDaySleep
      {
        id: 'dirty-30h',
        sleepStartTime: new Date('2026-12-13T00:00:00.000Z'),
        sleepEndTime: new Date('2026-12-14T06:00:00.000Z'),
        sleepQuality: null,
        notes: null,
      },
    ],
    '2026-12-14',
  )

  assert.equal(result.count, 2)
  assert.equal(result.totalMinutes, 505)
  assert.equal(result.segments[0].id, 'night-1')
  assert.equal(result.segments[0].segmentMinutes, 410)
  assert.equal(result.segments[0].isFullRecord, false)
  assert.equal(result.segments[1].id, 'nap-1')
  assert.equal(result.segments[1].segmentMinutes, 95)
  assert.equal(result.segments[1].quality, 'GOOD')
  assert.equal(result.segments[1].note, '小睡')
  assert.equal(result.segments[1].isFullRecord, true)
})
