import test from 'node:test'
import assert from 'node:assert/strict'
import { isCalendarDate, selectTimelineLocation, timelineUrl, safeLoginReturnPath } from '../lib/timeline-location.ts'

test('timeline links select the requested owned baby and exact day, including empty days', () => {
  const selected=selectTimelineLocation({babyId:'baby-2',date:'2026-10-26'},[{id:'baby-1'},{id:'baby-2'}],'baby-1','2026-10-28')
  assert.deepEqual(selected,{babyId:'baby-2',date:'2026-10-26',explicitDate:true})
  const url=new URL(timelineUrl('baby-2','2026-10-26','https://example.invalid'))
  assert.equal(url.searchParams.get('date'),'2026-10-26')
  assert.equal(url.searchParams.get('babyId'),'baby-2')
})

test('invalid dates, repeated parameters and another user baby never bypass the owned selection', () => {
  for(const date of ['2026-02-30','bad',['2026-10-27'],'2026-10-29'])assert.equal(selectTimelineLocation({babyId:'other-user',date},[{id:'owned'}],'owned','2026-10-28').explicitDate,false)
  assert.equal(selectTimelineLocation({babyId:'other-user',date:'2026-10-27'},[{id:'owned'}],null,'2026-10-28').babyId,'owned')
  assert.equal(isCalendarDate('2024-02-29'),true)
  assert.equal(isCalendarDate('2025-02-29'),false)
})

test('login preserves same-site timeline targets and rejects external redirects', () => {
  const path='/timeline?babyId=baby-1&date=2026-10-27'
  assert.equal(safeLoginReturnPath('https://example.invalid'+path,'https://example.invalid'),path)
  assert.equal(safeLoginReturnPath(path,'https://example.invalid'),path)
  for(const target of ['https://attacker.invalid/path','//attacker.invalid/path','javascript:alert(1)','/\\attacker.invalid','/login'])assert.equal(safeLoginReturnPath(target,'https://example.invalid'),'/')
})
