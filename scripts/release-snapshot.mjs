import Database from 'better-sqlite3'
import assert from 'node:assert/strict'
import { constants, copyFileSync, existsSync, lstatSync, mkdirSync, writeFileSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

function privateDirectory(path) {
  const directory = lstatSync(path)
  assert(directory.isDirectory() && directory.uid === process.getuid() && (directory.mode & 0o077) === 0)
}

function snapshot(path) {
  assert(path && path.endsWith('.db') && !path.endsWith('/dev.db') && path !== 'dev.db')
  privateDirectory(dirname(path))
  const file = lstatSync(path)
  assert(file.isFile() && file.nlink === 1 && file.uid === process.getuid() && (file.mode & 0o077) === 0)
  for (const suffix of ['-wal', '-shm', '-journal']) assert(!existsSync(path + suffix))
  const db = new Database(path, { readonly: true, fileMustExist: true })
  try {
    db.pragma('trusted_schema = OFF')
    assert.equal(db.pragma('integrity_check', { simple: true }), 'ok')
    assert.equal(db.pragma('foreign_key_check').length, 0)
    return db
  } catch (error) {
    db.close()
    throw error
  }
}

export function restoreSnapshot(source, directory) {
  assert(directory)
  const db = snapshot(source)
  db.close()
  mkdirSync(directory, { mode: 0o700 })
  const destination = join(directory, 'restored.db')
  copyFileSync(source, destination, constants.COPYFILE_EXCL)
  snapshot(destination).close()
  return destination
}

export function exportBaby(source, babyId, output) {
  assert(babyId?.trim() && output?.endsWith('.json'))
  privateDirectory(dirname(output))
  const db = snapshot(source)
  try {
    assert(db.prepare('SELECT 1 FROM Baby WHERE id = ?').get(babyId))
    const feeding = db.prepare(`SELECT type, startTime, endTime, formulaAmount, breastMilkAmount,
      leftBreastDuration, rightBreastDuration, adGiven FROM FeedingRecord
      WHERE babyId = ? ORDER BY startTime, id`).all(babyId)
    const health = db.prepare(`SELECT type, recordedAt, weight, height, temperature, adGiven, vitaminDGiven,
      sleepStartTime, sleepEndTime, vaccineName, vaccineDoseNumber, vaccineTotalDoses FROM HealthRecord
      WHERE babyId = ? ORDER BY recordedAt, id`).all(babyId)
    writeFileSync(output, JSON.stringify({ feeding, health }), { flag: 'wx', mode: 0o600 })
    return { feeding: feeding.length, health: health.length }
  } finally {
    db.close()
  }
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const [action, ...args] = process.argv.slice(2)
  try {
    assert(process.platform === 'linux')
    if (action === 'restore' && args.length === 2) restoreSnapshot(...args)
    else if (action === 'export' && args.length === 3) exportBaby(...args)
    else throw new Error()
    console.log('离线校验通过')
  } catch {
    console.error('操作失败：检查参数、私有目录、快照完整性及目标是否已存在。不要使用未完成的输出。')
    process.exitCode = 1
  }
}
