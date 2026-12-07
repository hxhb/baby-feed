/**
 * 轻量级 SQLite 迁移脚本
 * 替代 prisma migrate deploy，避免在运行镜像中引入庞大的 Prisma CLI 依赖
 *
 * 实现基于 better-sqlite3（与运行时同一个驱动），因此镜像里不再需要
 * libsql 的 Rust 原生库与远程传输依赖。
 *
 * 工作原理：
 * 1. 读取 prisma/migrations 目录下的所有迁移
 * 2. 检查 _prisma_migrations 表，跳过已执行的迁移
 * 3. 按顺序执行未应用的迁移 SQL
 * 4. 兼容 Prisma 的迁移记录格式
 */

import Database from 'better-sqlite3';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { randomUUID } from 'node:crypto';
import { createHash } from 'node:crypto';

const DATABASE_URL = process.env.DATABASE_URL || 'file:/app/data/baby-feed.db';
const MIGRATIONS_DIR = join(process.cwd(), 'prisma', 'migrations');

function resolveDatabasePath(url) {
  return url.startsWith('file:') ? url.slice('file:'.length) : url;
}

/**
 * 计算迁移文件的 checksum（与 Prisma 格式兼容）
 */
function computeChecksum(sql) {
  return createHash('sha256').update(sql).digest('hex');
}

function ensureMigrationsTable(db) {
  db.exec(`
    CREATE TABLE IF NOT EXISTS "_prisma_migrations" (
      "id"                    TEXT PRIMARY KEY NOT NULL,
      "checksum"              TEXT NOT NULL DEFAULT '',
      "finished_at"           DATETIME,
      "migration_name"        TEXT NOT NULL,
      "logs"                  TEXT,
      "rolled_back_at"        DATETIME,
      "started_at"            DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
      "applied_steps_count"   INTEGER NOT NULL DEFAULT 0
    )
  `);
}

function tableExists(db, tableName) {
  const row = db.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name=?").get(tableName);
  return Boolean(row);
}

function indexExists(db, indexName) {
  const row = db.prepare("SELECT name FROM sqlite_master WHERE type='index' AND name=?").get(indexName);
  return Boolean(row);
}

function columnExists(db, tableName, columnName) {
  const escaped = tableName.replaceAll('"', '""');
  const rows = db.prepare(`PRAGMA table_info("${escaped}")`).all();
  return rows.some(row => String(row.name) === columnName);
}

function getStatementTarget(stmt) {
  const identifier = '(?:"([^"]+)"|([A-Za-z_][A-Za-z0-9_$]*))';
  const alterColumnMatch = stmt.match(new RegExp(`^ALTER\\s+TABLE\\s+${identifier}\\s+ADD\\s+COLUMN\\s+${identifier}`, 'i'));
  if (alterColumnMatch) {
    return {
      kind: 'column',
      tableName: alterColumnMatch[1] || alterColumnMatch[2],
      name: alterColumnMatch[3] || alterColumnMatch[4],
    };
  }

  const createTableMatch = stmt.match(new RegExp(`^CREATE\\s+TABLE\\s+(?:IF\\s+NOT\\s+EXISTS\\s+)?${identifier}`, 'i'));
  if (createTableMatch) {
    return { kind: 'table', name: createTableMatch[1] || createTableMatch[2] };
  }

  const createIndexMatch = stmt.match(new RegExp(`^CREATE\\s+(?:UNIQUE\\s+)?INDEX\\s+(?:IF\\s+NOT\\s+EXISTS\\s+)?${identifier}`, 'i'));
  if (createIndexMatch) {
    return { kind: 'index', name: createIndexMatch[1] || createIndexMatch[2] };
  }

  return null;
}

function statementTargetExists(db, target) {
  if (!target) return false;
  if (target.kind === 'table') return tableExists(db, target.name);
  if (target.kind === 'index') return indexExists(db, target.name);
  return columnExists(db, target.tableName, target.name);
}

/**
 * 单条执行迁移语句。仅在目标表、索引或列已存在时跳过，其他错误保持失败。
 */
function executeStatement(db, stmt) {
  const target = getStatementTarget(stmt);
  if (statementTargetExists(db, target)) {
    console.log(`    ⚠ 跳过（已存在）: ${stmt.substring(0, 80)}...`);
    return false;
  }

  try {
    db.exec(stmt);
    return true;
  } catch (err) {
    // 处理另一进程在预检查后完成相同 DDL 的极小竞态窗口。
    if (statementTargetExists(db, target)) {
      console.log(`    ⚠ 跳过（已存在）: ${stmt.substring(0, 80)}...`);
      return false;
    }
    throw err;
  }
}

function isForeignKeysPragma(stmt) {
  return /^PRAGMA\s+foreign_keys\s*=\s*(?:ON|OFF|1|0)\s*$/i.test(stmt);
}

function disablesForeignKeys(statements) {
  return statements.some(stmt => /^PRAGMA\s+foreign_keys\s*=\s*(?:OFF|0)\s*$/i.test(stmt));
}

function migrate() {
  const databasePath = resolveDatabasePath(DATABASE_URL);
  const db = new Database(databasePath, { timeout: 10000 });

  try {
    ensureMigrationsTable(db);

    const appliedRows = db
      .prepare('SELECT migration_name FROM "_prisma_migrations" WHERE rolled_back_at IS NULL')
      .all();
    const appliedSet = new Set(appliedRows.map(row => row.migration_name));

    const migrationDirs = readdirSync(MIGRATIONS_DIR, { withFileTypes: true })
      .filter(entry => entry.isDirectory() && !entry.name.startsWith('.'))
      .sort((a, b) => a.name.localeCompare(b.name));

    let appliedCount = 0;

    for (const dir of migrationDirs) {
      if (appliedSet.has(dir.name)) continue;

      const sqlPath = join(MIGRATIONS_DIR, dir.name, 'migration.sql');
      let sql;
      try {
        sql = readFileSync(sqlPath, 'utf-8');
      } catch {
        console.warn(`  跳过 ${dir.name}（无 migration.sql）`);
        continue;
      }

      const checksum = computeChecksum(sql);
      const trimmed = sql.replace(/--.*$/gm, '').trim();
      if (!trimmed) {
        db.prepare(`INSERT INTO "_prisma_migrations" ("id", "checksum", "migration_name", "finished_at", "applied_steps_count") VALUES (?, ?, ?, datetime('now'), 1)`)
          .run(randomUUID(), checksum, dir.name);
        console.log(`  ✓ ${dir.name}（空迁移，已标记）`);
        appliedCount++;
        continue;
      }

      console.log(`  ▸ 执行 ${dir.name} ...`);

      const statements = sql
        .split(';')
        .map(statement => statement.replace(/--.*$/gm, '').trim())
        .filter(statement => statement.length > 0);

      const needsForeignKeysOff = disablesForeignKeys(statements);
      const transactionalStatements = statements.filter(statement => !isForeignKeysPragma(statement));

      // SQLite 要求 PRAGMA foreign_keys 在事务外切换；表重建等 DDL/DML 统一包在写事务内保证原子性
      if (needsForeignKeysOff) db.pragma('foreign_keys = OFF');

      let executedCount = 0;
      try {
        const runMigration = db.transaction(() => {
          let executed = 0;
          for (const stmt of transactionalStatements) {
            if (executeStatement(db, stmt)) executed++;
          }
          db.prepare(`INSERT INTO "_prisma_migrations" ("id", "checksum", "migration_name", "finished_at", "applied_steps_count") VALUES (?, ?, ?, datetime('now'), ?)`)
            .run(randomUUID(), checksum, dir.name, statements.length);
          return executed;
        });
        executedCount = runMigration();
      } finally {
        if (needsForeignKeysOff) db.pragma('foreign_keys = ON');
      }

      const skippedCount = transactionalStatements.length - executedCount;
      const skippedLabel = skippedCount > 0 ? `，跳过 ${skippedCount} 条已存在语句` : '';
      console.log(`  ✓ ${dir.name}（执行 ${executedCount} 条${skippedLabel}）`);
      appliedCount++;
    }

    if (appliedCount === 0) {
      console.log('数据库已是最新，无需迁移。');
    } else {
      console.log(`成功应用 ${appliedCount} 个迁移。`);
    }
  } finally {
    db.close();
  }
}

console.log('开始数据库迁移...');
try {
  migrate();
  console.log('迁移完成。');
  process.exit(0);
} catch (err) {
  console.error('迁移失败:', err);
  process.exit(1);
}

