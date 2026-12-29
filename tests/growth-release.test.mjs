import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { chmodSync, existsSync, mkdtempSync, readFileSync, rmSync, statSync, symlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'
import { fileURLToPath } from 'node:url'
import Database from 'better-sqlite3'
import { exportBaby, restoreSnapshot } from '../scripts/release-snapshot.mjs'

test('26+3 迁移、WAL 恢复、按宝宝导出、并发订阅与撤权', () => {
  const script = fileURLToPath(new URL('../scripts/release-rehearsal.mjs', import.meta.url))
  const result = JSON.parse(execFileSync(process.execPath, [
    '--disable-warning=MODULE_TYPELESS_PACKAGE_JSON', '--experimental-strip-types', script, '2',
  ], { env: { DATABASE_URL: 'file:unused.db', GROWTH_ALERTS_ENABLED: 'false' }, timeout: 60_000 }))
  assert.deepEqual(result.migrations, [26, 29])
  assert.equal(result.restores, 2)
  assert.equal(result.exports, 4)
  assert.equal(result.deliveries, 6)
  assert.equal(result.revoked, 1)
  assert.equal(result.cancelled, 4)
})

test('离线导出只取指定宝宝白名单字段，恢复及导出均拒绝覆盖', context => {
  const directory = mkdtempSync(join(tmpdir(), 'release-snapshot-'))
  context.after(() => rmSync(directory, { recursive: true, force: true }))
  const source = join(directory, 'sample.db')
  const destination = join(directory, 'restore')
  const output = join(directory, 'data.json')
  const db = new Database(source)
  db.exec(`
    CREATE TABLE Baby(id TEXT PRIMARY KEY);
    CREATE TABLE FeedingRecord(id TEXT, babyId TEXT REFERENCES Baby(id), type TEXT, startTime TEXT,
      endTime TEXT, formulaAmount REAL, breastMilkAmount REAL, leftBreastDuration INTEGER,
      rightBreastDuration INTEGER, adGiven INTEGER, notes TEXT);
    CREATE TABLE HealthRecord(id TEXT, babyId TEXT REFERENCES Baby(id), type TEXT, recordedAt TEXT,
      weight REAL, height REAL, temperature REAL, adGiven INTEGER, vitaminDGiven INTEGER,
      sleepStartTime TEXT, sleepEndTime TEXT, vaccineName TEXT, vaccineDoseNumber INTEGER, vaccineTotalDoses INTEGER);
    INSERT INTO Baby VALUES ('first'), ('second');
    INSERT INTO FeedingRecord(id,babyId,formulaAmount,notes) VALUES ('a','first',101,'excluded'),('b','second',202,'other');
    INSERT INTO HealthRecord(id,babyId,weight) VALUES ('c','first',6),('d','second',7);
  `)
  db.close()
  chmodSync(source, 0o600)
  const original = readFileSync(source)
  const restored = restoreSnapshot(source, destination)
  assert.equal(statSync(destination).mode & 0o777, 0o700)
  assert.throws(() => restoreSnapshot(source, destination))
  assert.deepEqual(readFileSync(restored), original)
  assert.throws(() => exportBaby(source, "first' OR 1=1 --", output))
  assert(!existsSync(output))
  assert.deepEqual(exportBaby(source, 'first', output), { feeding: 1, health: 1 })
  const exported = readFileSync(output, 'utf8')
  assert.equal(statSync(output).mode & 0o777, 0o600)
  const { feeding, health } = JSON.parse(exported)
  assert.equal(feeding[0].formulaAmount, 101)
  assert.equal(health[0].weight, 6)
  assert(!/notes|excluded|babyId|first|second|"id"/.test(exported))
  assert.throws(() => exportBaby(source, 'second', output))
  assert.equal(readFileSync(output, 'utf8'), exported)
  assert.deepEqual(readFileSync(source), original)
  const link = join(directory, 'link.json')
  symlinkSync(output, link)
  assert.throws(() => exportBaby(source, 'second', link))
  assert.equal(readFileSync(output, 'utf8'), exported)
  chmodSync(directory, 0o755)
  assert.throws(() => restoreSnapshot(source, join(directory, 'unsafe')))
})

test('拒绝损坏、外键失配和仍带 WAL 的快照', context => {
  const directory = mkdtempSync(join(tmpdir(), 'release-invalid-'))
  context.after(() => rmSync(directory, { recursive: true, force: true }))
  const source = join(directory, 'invalid.db')
  const destination = join(directory, 'restore')
  writeFileSync(source, 'not a database', { mode: 0o600 })
  assert.throws(() => restoreSnapshot(source, destination))
  const foreign = join(directory, 'foreign.db')
  const db = new Database(foreign)
  db.pragma('foreign_keys = OFF')
  db.exec('CREATE TABLE Parent(id PRIMARY KEY); CREATE TABLE Child(id REFERENCES Parent(id)); INSERT INTO Child VALUES (1)')
  db.close()
  chmodSync(foreign, 0o600)
  assert.throws(() => restoreSnapshot(foreign, destination))
  const wal = join(directory, 'active.db')
  const active = new Database(wal)
  try {
    chmodSync(wal, 0o600)
    active.pragma('journal_mode = WAL')
    active.exec('CREATE TABLE Baby(id TEXT PRIMARY KEY)')
    assert.throws(() => restoreSnapshot(wal, destination))
  } finally {
    active.close()
  }
  assert(!existsSync(destination))
})
