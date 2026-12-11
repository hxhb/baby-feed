import test from 'node:test'
import assert from 'node:assert/strict'
import { cpSync, existsSync } from 'node:fs'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { spawnSync } from 'node:child_process'
import Database from 'better-sqlite3'

function runBackup(databaseUrl, output) {
  return spawnSync(process.execPath, ['scripts/backup.mjs', output], {
    cwd: process.cwd(),
    env: { ...process.env, DATABASE_URL: databaseUrl },
    encoding: 'utf8',
  })
}

function seedWalDatabase(directory) {
  const databasePath = join(directory, 'baby-feed.db')
  const db = new Database(databasePath)
  db.pragma('journal_mode = WAL')
  db.exec('CREATE TABLE "Baby" ("id" TEXT PRIMARY KEY NOT NULL, "name" TEXT NOT NULL)')
  db.exec('CREATE TABLE "_prisma_migrations" ("id" TEXT PRIMARY KEY NOT NULL, "migration_name" TEXT NOT NULL)')
  // 先把建表语句落盘，之后插入的行只存在于 -wal，用来验证快照确实会读 WAL
  db.pragma('wal_checkpoint(TRUNCATE)')
  db.prepare('INSERT INTO "Baby" ("id", "name") VALUES (?, ?)').run('cbaby1', '小糯米')
  db.prepare('INSERT INTO "_prisma_migrations" ("id", "migration_name") VALUES (?, ?)').run('m1', '0001_init')
  return { db, databasePath }
}

test('快照包含仍停留在 WAL 中的提交', async t => {
  const directory = await mkdtemp(join(tmpdir(), 'baby-feed-backup-'))
  t.after(() => rm(directory, { recursive: true, force: true }))

  const { db, databasePath } = seedWalDatabase(directory)
  const output = join(directory, 'backup.db')

  try {
    // 主库文件本身还没有这条记录，单纯复制 .db 会丢数据
    const naivePath = join(directory, 'naive.db')
    cpSync(databasePath, naivePath)
    const naive = new Database(naivePath, { readonly: true })
    assert.equal(naive.prepare('SELECT count(*) AS total FROM "Baby"').get().total, 0)
    naive.close()
    assert.ok(existsSync(databasePath + '-wal'))

    const result = runBackup('file:' + databasePath, output)
    assert.equal(result.status, 0, result.stdout + result.stderr)

    const report = JSON.parse(result.stdout.trim().split('\n').pop())
    assert.equal(report.ok, true)
    assert.equal(report.counts.Baby, 1)
    assert.equal(report.migrations, 1)

    const snapshot = new Database(output, { readonly: true })
    assert.equal(snapshot.prepare('SELECT count(*) AS total FROM "Baby"').get().total, 1)
    assert.equal(snapshot.pragma('integrity_check', { simple: true }), 'ok')
    snapshot.close()

    // 快照是独立单文件，不需要 -wal 才能读出完整数据
    assert.equal(existsSync(output + '-wal'), false)
  } finally {
    db.close()
  }
})

test('重复执行覆盖上一份备份', async t => {
  const directory = await mkdtemp(join(tmpdir(), 'baby-feed-backup-'))
  t.after(() => rm(directory, { recursive: true, force: true }))

  const { db, databasePath } = seedWalDatabase(directory)
  const output = join(directory, 'backup.db')

  try {
    const first = runBackup('file:' + databasePath, output)
    assert.equal(first.status, 0, first.stderr)

    db.prepare('INSERT INTO "Baby" ("id", "name") VALUES (?, ?)').run('cbaby2', '小汤圆')

    const second = runBackup('file:' + databasePath, output)
    assert.equal(second.status, 0, second.stderr)

    const report = JSON.parse(second.stdout.trim().split('\n').pop())
    assert.equal(report.counts.Baby, 2)
  } finally {
    db.close()
  }
})

test('输出路径与数据库相同时拒绝执行', async t => {
  const directory = await mkdtemp(join(tmpdir(), 'baby-feed-backup-'))
  t.after(() => rm(directory, { recursive: true, force: true }))

  const { db, databasePath } = seedWalDatabase(directory)

  try {
    const result = runBackup('file:' + databasePath, databasePath)
    assert.equal(result.status, 1)
    assert.match(result.stderr, /输出路径不能与数据库文件相同/)
  } finally {
    db.close()
  }
})
