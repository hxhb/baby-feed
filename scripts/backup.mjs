/**
 * 生成 SQLite 一致性快照。
 *
 * 应用运行在 WAL 模式：写入先落在 baby-feed.db-wal，主库文件只在 checkpoint
 * 之后才更新，因此定时备份不能只复制 baby-feed.db。VACUUM INTO 通过同一个
 * 连接读取（包含 WAL 中尚未落盘的提交）并写出压实后的独立数据库，在容器内
 * 执行时与正在运行的写入天然一致。
 *
 * 用法：
 *   node scripts/backup.mjs [输出路径]
 *   docker exec -u nextjs baby-feed node scripts/backup.mjs /app/data/backup.db
 *
 * 校验通过才会替换上一份备份；任何异常都会保留旧备份并以非零码退出。
 */

import Database from 'better-sqlite3'
import { existsSync, mkdirSync, renameSync, rmSync, statSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'

const DATABASE_URL = process.env.DATABASE_URL || 'file:/app/data/baby-feed.db'
const sourcePath = resolve(
  DATABASE_URL.startsWith('file:') ? DATABASE_URL.slice('file:'.length) : DATABASE_URL,
)
const outputPath = resolve(process.argv[2] || join(dirname(sourcePath), 'backup.db'))
const tempPath = outputPath + '.tmp'

function fail(message) {
  console.error('❌ ' + message)
  rmSync(tempPath, { force: true })
  process.exit(1)
}

if (sourcePath === outputPath) {
  fail('输出路径不能与数据库文件相同')
}

if (!existsSync(sourcePath)) {
  fail('数据库文件不存在: ' + sourcePath)
}

mkdirSync(dirname(outputPath), { recursive: true })
rmSync(tempPath, { force: true })

const source = new Database(sourcePath, { timeout: 10000 })
source.pragma('busy_timeout = 10000')

try {
  source.exec("VACUUM INTO '" + tempPath.replaceAll("'", "''") + "'")
} catch (error) {
  source.close()
  fail('快照失败: ' + (error instanceof Error ? error.message : String(error)))
}

const listTables = db =>
  db
    .prepare("SELECT name FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%' ORDER BY name")
    .all()
    .map(row => String(row.name))

const countRows = (db, table) => {
  const escaped = table.replaceAll('"', '""')
  return Number(db.prepare('SELECT count(*) AS total FROM "' + escaped + '"').get().total)
}

let snapshot
try {
  snapshot = new Database(tempPath, { readonly: true })
  snapshot.pragma('busy_timeout = 10000')
} catch (error) {
  source.close()
  fail('无法打开快照: ' + (error instanceof Error ? error.message : String(error)))
}

const integrity = snapshot.pragma('integrity_check', { simple: true })
const sourceTables = listTables(source)
const snapshotTables = new Set(listTables(snapshot))
const missingTables = sourceTables.filter(table => !snapshotTables.has(table))

const counts = {}
for (const table of sourceTables) {
  if (!snapshotTables.has(table)) continue
  counts[table] = countRows(snapshot, table)
}

const sourceMigrations = countRows(source, '_prisma_migrations')
const snapshotMigrations = counts._prisma_migrations ?? -1

snapshot.close()

if (integrity !== 'ok') {
  source.close()
  fail('快照完整性校验失败: ' + integrity)
}

if (missingTables.length > 0) {
  source.close()
  fail('快照缺少数据表: ' + missingTables.join(', '))
}

if (sourceMigrations !== snapshotMigrations) {
  source.close()
  fail('快照迁移记录不一致: 源库 ' + sourceMigrations + ' 条，快照 ' + snapshotMigrations + ' 条')
}

source.close()

try {
  renameSync(tempPath, outputPath)
} catch (error) {
  fail('写入备份文件失败: ' + (error instanceof Error ? error.message : String(error)))
}

console.log(
  JSON.stringify({
    ok: true,
    source: sourcePath,
    output: outputPath,
    bytes: statSync(outputPath).size,
    migrations: snapshotMigrations,
    tables: Object.keys(counts).length,
    counts,
  }),
)
