import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'

const source = readFileSync(new URL('../components/Stats.tsx', import.meta.url), 'utf8')

test('feeding trend renders grouped dual-axis bars with value labels and no extra detail panel', () => {
  assert.doesNotMatch(source, /每日亲喂明细/)
  assert.match(source, /<Bar yAxisId="min" dataKey="母乳时长"[^>]*name="亲喂时长\(分钟\)"/)
  assert.match(source, /<Bar yAxisId="ml" dataKey="母乳瓶喂量"[^>]*name="瓶喂量\(ml\)"/)
  assert.match(source, /<Bar yAxisId="ml" dataKey="奶粉量"[^>]*name="奶粉量\(ml\)"/)
  assert.match(source, /<LabelList dataKey="母乳时长" content=\{renderFeedingBarLabel\(palette\.coral, '分'/)
  assert.match(source, /<LabelList dataKey="母乳瓶喂量" content=\{renderFeedingBarLabel\(palette\.clay/)
  assert.match(source, /<LabelList dataKey="奶粉量" content=\{renderFeedingBarLabel\(palette\.sage\)\}/)
})

test('feeding trend tooltip uses the shared precise duration text', () => {
  assert.match(source, /d\?\.breastTooltipText \?\? formatBreastDuration\(value\)/)
})
