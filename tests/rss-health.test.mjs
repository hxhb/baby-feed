import test from 'node:test'
import assert from 'node:assert/strict'
import { summarizeHealthDays, measurementAsOf } from '../lib/rss-health.ts'
import { createFeedingReport, renderFeedingRss } from '../lib/feeding-rss.ts'
import { comparisonRows, renderCompactRssDay } from '../lib/rss-daily-summary.ts'

const now = new Date('2026-10-28T10:00:00+08:00')
const rangeStart = new Date('2026-10-24T00:00:00+08:00')
const rangeEnd = new Date('2026-10-28T00:00:00+08:00')
const health = (type, time, values = {}) => ({type,recordedAt:time,...values})
const options = (healthRecords = [], records = []) => ({ subscription:{id:'subscription',name:'日常',feedDays:2,compareDays:3,includeToday:false,active:true},baby:{id:'baby',name:'宝宝'},siteUrl:'https://example.invalid',now,healthRecords,records })

test('mixed diapers count one change and one observation in each elimination category', () => {
  const day=summarizeHealthDays([
    health('DIAPER','2026-10-27T08:00:00+08:00',{diaperType:'BOTH',diaperStatus:'黄色软便'}),
    health('DIAPER','2026-10-27T09:00:00+08:00',{diaperType:'PEE'}),
    health('DIAPER','2026-10-27T10:00:00+08:00',{diaperType:'POOP'}),
  ],rangeStart,rangeEnd,now).get('2026-10-27')
  assert.equal(day.diaperCount,3)
  assert.equal(day.peeCount,2)
  assert.equal(day.poopCount,2)
  assert.equal(day.mixedCount,1)
})

test('sleep splits at Beijing midnight, deduplicates overlapping intervals and clips the feed range', () => {
  const days=summarizeHealthDays([
    health('SLEEP','2026-10-28T03:00:00+08:00',{sleepStartTime:'2026-10-26T22:00:00+08:00',sleepEndTime:'2026-10-27T02:00:00+08:00'}),
    health('SLEEP','2026-10-27T03:00:00+08:00',{sleepStartTime:'2026-10-26T23:00:00+08:00',sleepEndTime:'2026-10-27T03:00:00+08:00'}),
    health('SLEEP','2026-10-28T06:00:00+08:00',{sleepStartTime:'2026-10-27T23:00:00+08:00',sleepEndTime:'2026-10-28T06:00:00+08:00'}),
  ],rangeStart,rangeEnd,now)
  assert.equal(days.get('2026-10-26').sleepMinutes,120)
  assert.equal(days.get('2026-10-26').sleepCount,1)
  assert.equal(days.get('2026-10-27').sleepMinutes,240)
  assert.equal(days.get('2026-10-27').sleepCount,2)
  assert.equal(days.has('2026-10-28'),false)
  assert.equal(days.get('2026-10-27').unfinishedSleeps.length,0)
})

test('unfinished sleep is explicitly reported but does not fabricate a duration', () => {
  const day=summarizeHealthDays([health('SLEEP','2026-10-27T22:00:00+08:00',{sleepStartTime:'2026-10-27T22:00:00+08:00',sleepEndTime:null})],rangeStart,rangeEnd,now).get('2026-10-27')
  assert.equal(day.sleepMinutes,0)
  assert.equal(day.sleepCount,0)
  assert.equal(day.unfinishedSleeps.length,1)
})

test('latest growth measurements are selected as of each report day without leaking later measurements', () => {
  const records=[
    health('WEIGHT','2026-09-15T08:00:00+08:00',{weight:6.1}),
    health('WEIGHT','2026-10-27T11:00:00+08:00',{weight:6.4}),
    health('WEIGHT','2026-10-28T08:00:00+08:00',{weight:6.5}),
  ]
  assert.equal(measurementAsOf(records,'WEIGHT','2026-10-26',now).value,6.1)
  assert.equal(measurementAsOf(records,'WEIGHT','2026-10-27',now).value,6.4)
  assert.equal(measurementAsOf(records,'HEIGHT','2026-10-27',now),null)
  const report=createFeedingReport(options(records))
  assert.match(renderCompactRssDay('2026-10-26',report),/6.1 kg（最近 2026-09-15）/)
  assert.doesNotMatch(renderCompactRssDay('2026-10-26',report),/6.4 kg|6.5 kg/)
})

test('care-only days show diaper, temperature, supplements, medication, vaccine, teeth and custom observations', () => {
  const records=[
    health('DIAPER','2026-10-27T06:00:00+08:00',{diaperType:'BOTH',notes:'需要观察'}),
    health('TEMPERATURE','2026-10-27T09:00:00+08:00',{temperature:37.2}),
    health('TEMPERATURE','2026-10-27T18:00:00+08:00',{temperature:37.8}),
    health('AD_VITAMIN','2026-10-27T10:00:00+08:00',{adGiven:true,vitaminDGiven:false}),
    health('MEDICATION','2026-10-27T12:00:00+08:00',{medicationName:'示例药品',medicationDose:'1 ml',notes:'按医嘱记录'}),
    health('VACCINE','2026-10-27T13:00:00+08:00',{vaccineName:'示例疫苗',vaccineDoseNumber:2,vaccineTotalDoses:4}),
    health('TOOTH_ERUPTION','2026-10-27T14:00:00+08:00',{toothEruptions:[{toothCode:'71'}]}),
    health('CUSTOM','2026-10-27T15:00:00+08:00',{customName:'精神状态',notes:'活跃，正常玩耍'}),
  ]
  const body=renderCompactRssDay('2026-10-27',createFeedingReport(options(records)))
  for(const pattern of [/尿 1 次、便 1 次/,/37.2–37.8 °C/,/最近 18:00 37.8 °C/,/维生素 AD：已记录补充/,/维生素 D：记录为未补充/,/示例药品，1 ml/,/第 2\/4 针/,/左下门牙/,/精神状态：活跃/])assert.match(body,pattern)
  assert.doesNotMatch(body,/已确诊|发烧|健康正常/)
})

test('comparisons use per-category coverage and omit unmeasured breast milk volumes', () => {
  const feeds=[{type:'BREAST_MILK',startTime:'2026-10-27T08:00:00+08:00',leftBreastDuration:20,rightBreastDuration:10,formulaAmount:null,breastMilkAmount:null}]
  const records=[
    health('DIAPER','2026-10-27T08:00:00+08:00',{diaperType:'PEE'}),
    health('DIAPER','2026-10-25T08:00:00+08:00',{diaperType:'BOTH'}),
    health('TEMPERATURE','2026-10-26T08:00:00+08:00',{temperature:37}),
  ]
  const report=createFeedingReport(options(records,feeds))
  const rows=comparisonRows('2026-10-27',report)
  assert.equal(rows.find(row=>row.label==='尿记录').coverage,1)
  assert.equal(rows.some(row=>row.label==='瓶喂奶量'),false)
  const body=renderCompactRssDay('2026-10-27',report)
  assert.match(body,/未记录瓶喂奶量/)
  assert.doesNotMatch(body,/<td>0 ml/)
})

test('RSS body remains compact semantic HTML without CSS and links every article to its own baby and date', () => {
  const xml=renderFeedingRss(options([health('CUSTOM','2026-10-27T08:00:00+08:00',{customName:'<script>danger</script>',notes:'<img src=x onerror=alert(1)>'})]))
  const decode=value=>value.replace(/&lt;/g,'<').replace(/&gt;/g,'>').replace(/&quot;/g,'"').replace(/&apos;/g,"'").replace(/&amp;/g,'&')
  const body=decode(xml.match(/<description>(.*?)<\/description><\/item>/s)[1])
  assert.match(body,/<table>/)
  assert.match(body,/<th scope="row">排泄<\/th>/)
  assert.doesNotMatch(body,/<(?:dl|dt|dd|div|span)\b|\b(?:style|class)=|<script>|<img /)
  assert.match(body,/&lt;script&gt;danger&lt;\/script&gt;/)
  const entries=[...xml.matchAll(/<item>(.*?)<\/item>/gs)]
  for(const [index,entry] of entries.entries()) {
    const link=decode(entry[1].match(/<link>(.*?)<\/link>/)[1])
    const url=new URL(link)
    assert.equal(url.pathname,'/timeline')
    assert.equal(url.searchParams.get('babyId'),'baby')
    assert.equal(url.searchParams.get('date'),index===0?'2026-10-27':'2026-10-26')
    assert.equal(url.searchParams.has('token'),false)
  }
})
