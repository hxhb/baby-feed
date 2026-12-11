# syntax=docker/dockerfile:1
# Baby Feed — 多阶段构建，最小化镜像体积与运行内存

# ============================================
# 阶段1: 安装依赖
# ============================================
FROM node:22-alpine AS deps
RUN apk add --no-cache libc6-compat openssl python3 make g++
WORKDIR /app

COPY package.json package-lock.json* ./
# --ignore-scripts: 跳过 postinstall (prisma generate)，deps 阶段没有 prisma schema 文件
RUN npm ci --ignore-scripts

# better-sqlite3 12.x 不附带预编译产物，必须显式从源码编译出 musl 原生模块
RUN npm rebuild better-sqlite3 --build-from-source

# ============================================
# 阶段2: 构建
# ============================================
FROM node:22-alpine AS builder
RUN apk add --no-cache libc6-compat openssl
WORKDIR /app

COPY --from=deps /app/node_modules ./node_modules
COPY . .

ENV NEXT_TELEMETRY_DISABLED=1
ENV NODE_ENV=production

# 构建（npm run build 内部会先执行 prisma generate，产物为 standalone）
RUN npm run build

# 在 builder 阶段完成全部裁剪：镜像层里只保留需要的内容
RUN set -e; standalone=.next/standalone; \
    trim_bs3() { \
      dir="$1"; [ -d "$dir" ] || return 0; \
      find "$dir" -mindepth 1 -maxdepth 1 ! -name package.json ! -name lib ! -name build -exec rm -rf {} +; \
      find "$dir/build" -mindepth 1 -maxdepth 1 ! -name Release -exec rm -rf {} +; \
      find "$dir/build/Release" -mindepth 1 -maxdepth 1 ! -name better_sqlite3.node -exec rm -rf {} +; \
    }; \
    rm -rf "$standalone/node_modules/@img" \
           "$standalone/node_modules/sharp" \
           "$standalone/node_modules/typescript" \
           "$standalone/node_modules/caniuse-lite" \
           "$standalone/node_modules/@libsql" \
           "$standalone/node_modules/libsql" \
           "$standalone/node_modules/recharts" \
           "$standalone/node_modules/@prisma/adapter-better-sqlite3/node_modules/better-sqlite3"; \
    trim_bs3 node_modules/better-sqlite3; \
    trim_bs3 "$standalone/node_modules/better-sqlite3"; \
    du -sh node_modules/better-sqlite3

# ============================================
# 阶段3: 运行（alpine + nodejs，不含 npm/yarn/corepack）
# ============================================
FROM alpine:3.21 AS runner
WORKDIR /app

# 安装完整 ICU（否则 Intl.DateTimeFormat('zh-CN') 会退化为英文），并只保留
# Asia/Shanghai 时区文件供 musl/TZ=Asia/Shanghai 使用，避免常驻整个 tzdata 包
RUN apk add --no-cache nodejs icu-data-full su-exec tzdata && \
    cp /usr/share/zoneinfo/Asia/Shanghai /etc/localtime && \
    echo "Asia/Shanghai" > /etc/timezone && \
    apk del tzdata && \
    mkdir -p /usr/share/zoneinfo/Asia && \
    cp /etc/localtime /usr/share/zoneinfo/Asia/Shanghai && \
    addgroup -S -g 1001 nodejs && \
    adduser -S -u 1001 -G nodejs nextjs

ENV NODE_ENV=production
ENV NEXT_TELEMETRY_DISABLED=1
ENV TZ=Asia/Shanghai
ENV PORT=3000
ENV HOSTNAME="0.0.0.0"

# 限制 V8 堆与新生代，配合 cacheMaxMemorySize=0 降低常驻内存
# （--optimize-for-size 不允许出现在 NODE_OPTIONS 中，由 start.sh 启动时传入）
ENV NODE_OPTIONS="--max-old-space-size=112 --max-semi-space-size=4"

# standalone 产物（已在 builder 阶段裁剪）
COPY --from=builder /app/.next/standalone ./
COPY --from=builder /app/.next/static ./.next/static

# standalone 的 nft 追踪不到原生绑定，显式复制（prebuilds 已裁剪为仅 Linux）
COPY --from=builder /app/node_modules/better-sqlite3 ./node_modules/better-sqlite3
COPY --from=builder /app/node_modules/@prisma/adapter-better-sqlite3 ./node_modules/@prisma/adapter-better-sqlite3

# public / prisma / 生成的客户端 / 脚本
COPY --from=builder /app/public ./public
COPY --from=builder /app/prisma ./prisma
COPY --from=builder /app/app/generated/prisma ./app/generated/prisma
COPY --from=builder /app/scripts/migrate.mjs ./scripts/migrate.mjs
COPY --from=builder /app/scripts/set-admin.mjs ./scripts/set-admin.mjs
COPY --from=builder /app/scripts/backup.mjs ./scripts/backup.mjs
COPY --from=builder /app/start.sh ./start.sh

# 创建数据目录与运行时缓存目录，并设置权限（否则 nextjs 无法写 .next/cache）
RUN mkdir -p /app/data /app/.next/cache && \
    chmod +x ./start.sh && \
    chown -R nextjs:nodejs /app/data /app/prisma /app/.next

# 验证原生驱动、中文 ICU 与北京时间在目标平台正常工作（构建期即失败）
RUN node -e "const D=require('better-sqlite3'); const db=new D(':memory:'); db.prepare('SELECT 1').get(); db.close(); const zh=new Intl.DateTimeFormat('zh-CN',{month:'long',day:'numeric',weekday:'long',timeZone:'Asia/Shanghai'}).format(new Date('2026-12-07T04:00:00Z')); if(!zh.includes('12月7日')||!zh.includes('星期一')) throw new Error('ICU zh-CN broken: '+zh); console.log('runtime ok:', zh)" && \
    date +%z | grep -qx '+0800'

EXPOSE 3000

CMD ["sh", "start.sh"]

