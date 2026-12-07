import { PrismaClient } from '../app/generated/prisma/client.ts'
import { PrismaBetterSqlite3 } from '@prisma/adapter-better-sqlite3'

const databaseUrl = process.env.DATABASE_URL || 'file:./dev.db'

// better-sqlite3 is a synchronous, single-file driver: no Rust runtime, no
// remote transport. timeout is the busy handler, so concurrent writers queue
// instead of failing with SQLITE_BUSY.
const adapter = new PrismaBetterSqlite3({ url: databaseUrl, timeout: 5000 })

const globalForPrisma = global as unknown as { prisma?: PrismaClient }

export const prisma = globalForPrisma.prisma ?? new PrismaClient({ adapter })

if (process.env.NODE_ENV !== 'production') globalForPrisma.prisma = prisma

// Keep the page cache and journal small so an idle container stays well under
// its memory budget. WAL also lets readers proceed during writes.
void prisma.$queryRawUnsafe('PRAGMA journal_mode = WAL').catch(() => {})
void prisma.$queryRawUnsafe('PRAGMA synchronous = NORMAL').catch(() => {})
void prisma.$queryRawUnsafe('PRAGMA cache_size = -2000').catch(() => {})
void prisma.$queryRawUnsafe('PRAGMA temp_store = MEMORY').catch(() => {})

