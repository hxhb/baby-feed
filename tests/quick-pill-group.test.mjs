import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'

const source = readFileSync(new URL('../components/QuickPillGroup.tsx', import.meta.url), 'utf8')

test('quick pills keep one equal-width row in every selection state', () => {
  assert.match(source, /gridTemplateColumns: `repeat\(\$\{columnCount\}, minmax\(0, 1fr\)\)`/)
  assert.match(source, /className=\{`quick-pill flex h-8 items-center justify-center/)
  assert.doesNotMatch(source, /flex-wrap/)
  assert.doesNotMatch(source, /w-auto/)
})

test('quick pills expose pressed state and accessible labels', () => {
  assert.match(source, /aria-pressed=\{active\}/)
  assert.match(source, /aria-label=\{option\.ariaLabel \?\? option\.label\}/)
})
