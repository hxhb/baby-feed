/**
 * 将指定邮箱的用户设为管理员
 * 用法: node scripts/set-admin.mjs <email>
 * 如果不传邮箱，则将第一个注册的用户设为管理员
 *
 * 使用 better-sqlite3 直接操作 SQLite，无需 Prisma CLI 或 libsql
 */
import Database from 'better-sqlite3';

const DATABASE_URL = process.env.DATABASE_URL || 'file:/app/data/baby-feed.db';

function resolveDatabasePath(url) {
  return url.startsWith('file:') ? url.slice('file:'.length) : url;
}

function main() {
  const dbPath = resolveDatabasePath(DATABASE_URL);
  const db = new Database(dbPath, { timeout: 10000 });

  try {
    const email = process.argv[2]?.trim().toLowerCase();

    let user;
    if (email) {
      user = db.prepare('SELECT id, name, email, role FROM "User" WHERE lower(email) = ?').get(email);
      if (!user) {
        console.error(`❌ 未找到邮箱为 ${email} 的用户`);
        process.exit(1);
      }
    } else {
      user = db.prepare('SELECT id, name, email, role FROM "User" ORDER BY createdAt ASC LIMIT 1').get();
      if (!user) {
        console.error('❌ 数据库中没有用户');
        process.exit(1);
      }
    }

    const identity = user.email || user.id;
    if (user.role === 'ADMIN') {
      console.log(`✅ 用户 ${user.name} (${identity}) 已经是管理员`);
      return;
    }

    db.prepare('UPDATE "User" SET role = ? WHERE id = ?').run('ADMIN', user.id);

    console.log(`✅ 已将 ${user.name} (${identity}) 设为管理员`);
  } finally {
    db.close();
  }
}

try {
  main();
} catch (err) {
  console.error('设置管理员失败:', err);
  process.exit(1);
}
