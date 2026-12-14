# 技术栈与数据模型

## 技术栈

| 领域 | 技术 |
|------|------|
| **前端框架** | Next.js 15（App Router，standalone 输出） |
| **开发语言** | TypeScript |
| **UI 运行时** | React 18 |
| **样式方案** | Tailwind CSS 3 + CSS 变量设计令牌（亮/暗两套） |
| **图表库** | Recharts 3 |
| **图标库** | Lucide React |
| **数据库** | SQLite（嵌入式单文件，WAL 模式） |
| **ORM** | Prisma 7 + @prisma/adapter-better-sqlite3 |
| **认证** | NextAuth 4（Cookie/API Key）+ 自签小程序 Token |
| **密码加密** | bcryptjs |
| **PWA** | 自定义 Service Worker + Web App Manifest |
| **测试** | node:test（无需额外测试框架） |
| **部署** | Docker Alpine 多阶段构建 |

## 数据模型

```
User（账号）
 ├── ApiKey / AuthIdentity / RefreshToken        ← 认证凭据
 ├── BabyMember（成员关系 + 角色）               ← 家庭共享
 ├── BabyInvite（邀请码，创建者）
 ├── FeedingRecord / HealthRecord                ← 记录（保留创建人）
 ├── Memo（备忘）
 ├── ReminderRule / ReminderExecution            ← 提醒与执行日志
 ├── WebhookEndpoint / WebhookEvent / WebhookDelivery ← 通知
 └── RssSubscription（日报订阅）

Baby（宝宝）
 ├── BabyMember（OWNER / EDITOR / VIEWER）
 ├── BabyInvite
 ├── FeedingRecord / HealthRecord
 │    └── ToothEruption（长牙，挂在 HealthRecord 下）
 ├── Memo
 ├── ReminderRule
 └── RssSubscription
```

- `User` 与 `Baby` 是**多对多**（通过 `BabyMember`），不再是一对多；一个宝宝可以有多位家庭成员，一个账号也能管理多个宝宝。
- 角色由 `BabyMember.role` 决定（`OWNER` / `EDITOR` / `VIEWER`），所有读写路由都会重新校验，前端隐藏按钮不构成权限。
- `SiteSettings` 是 key-value 单例表，保存注册开关、邀请策略等站点配置。
- 记录上的 `createdBy` 只表示「谁录入」，权限以成员关系为准。

### 级联与保留

- 删除 `User` 或 `Baby` 会级联删除成员关系、邀请码、记录、备忘、提醒规则、Webhook、RSS 订阅和长牙记录。
- 记录上的 `createdBy` 与备忘的 `createdBy` 使用 `onDelete: SetNull`：账号注销后记录本身仍然保留，只是不再指向具体的人。
- 删除宝宝仅限所有者；仍是唯一所有者时需要先转让或删除宝宝。

### 数据库 Schema

详见 [`prisma/schema.prisma`](../prisma/schema.prisma)。

迁移由 `scripts/migrate.mjs` 在容器启动时顺序执行（无需 Prisma CLI），已应用的迁移记录在 `_prisma_migrations`。升级前建议先用 `scripts/backup.mjs` 做一致性备份。

## 认证系统

支持三种调用方式：

1. **Cookie/Session 认证** — Web 端登录后由 NextAuth 自动携带。
2. **API Key 认证** — `Authorization: Bearer bfk_<64 位十六进制>`，适合外部程序与 Agent。
3. **小程序 Token** — `/api/auth/wechat/login` 返回 15 分钟 Access Token 与 30 天 Refresh Token，同样走 `Authorization: Bearer`。

API Key 安全特性：

| 安全措施 | 说明 |
|---|---|
| **哈希存储** | 数据库只存 SHA-256 哈希值 |
| **单次显示** | 创建时显示一次，关闭后无法再查看 |
| **用户隔离** | 每个 Key 绑定创建者 |
| **速率限制** | 登录 5 分钟 10 次；业务读写按用户 + 动作分别限流 |
| **过期机制** | 支持 7/30/90/180/365 天有效期 |
| **数量上限** | 每用户最多 10 个 Key |

小程序 Refresh Token 同样只存 SHA-256 哈希，轮换时旧 Token 立即失效。纯微信账号可以在网页端首次设置密码并补全邮箱，之后也能用邮箱登录。
