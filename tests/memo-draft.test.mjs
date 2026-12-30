import test from 'node:test'
import assert from 'node:assert/strict'
import { readMemoDraft, storeMemoDraft } from '../components/MemoDraft.ts'

test('备忘草稿不继承无归属的旧数据，保存和清除只影响当前宝宝', () => {
  const key = 'baby-feed:add-record-memo-draft'
  const values = new Map([[key, JSON.stringify({ title: '旧草稿' })]])
  const storage = {
    getItem: name => values.get(name),
    setItem: (name, value) => values.set(name, value),
    removeItem: name => values.delete(name),
  }
  assert.equal(readMemoDraft(storage, 'A'), undefined)
  const draft = { title: '甲', content: '备注', scheduledAt: '2026-12-30T15:00' }
  storeMemoDraft(storage, 'A', draft)
  assert.equal(readMemoDraft(storage, 'B'), undefined)
  storeMemoDraft(storage, 'B', { ...draft, title: '乙' })
  assert.deepEqual(readMemoDraft(storage, 'A'), { ...draft, babyId: 'A' })
  storeMemoDraft(storage, 'A')
  assert.equal(readMemoDraft(storage, 'A'), undefined)
  assert.equal(readMemoDraft(storage, 'B').title, '乙')
  storeMemoDraft(storage, 'B')
  assert.equal(values.size, 0)
})
