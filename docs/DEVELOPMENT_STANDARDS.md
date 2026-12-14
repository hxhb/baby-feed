# 开发规范与架构约束

本文档定义 Baby Feed 的核心工程规范，确保后续功能迭代、API 扩展、前端页面、RSS 报告与 Agent Skill 始终保持**单一真源（Single Source of Truth）**、**数据口径一致**与**数据安全**。

---

## 1. 分层架构与代码复用规范（单一真源）

任何统计指标、时间换算或业务规则都**只能有一份权威实现**，禁止在 API 路由、SSR 预加载、前端组件或 RSS 中各自手写重复计算。

| 层级 | 权威模块 | 职责与约束 |
|---|---|---|
| **时间原语层** | `lib/beijing-date.ts` | 唯一北京时间（UTC+08:00）日期、区间与偏移实现。`lib/api-helpers.ts`、`lib/time.ts`、`lib/rss-dates.ts`、`lib/sleep-trend.ts` 均委托本模块；**禁止**在业务代码里手写 `+ 8 * 3600 * 1000` 或在循环中反复调用 `Date.now()` 推算日期序列（应使用 `enumerateBeijingDates`）。 |
| **睡眠领域层** | `lib/sleep-trend.ts`、`lib/stats-query.ts` | 唯一睡眠分类、跨午夜拆分、重叠合并、清晨回笼觉归并、异常时长过滤（`MAX_SLEEP_MINUTES = 24 * 60`）与进行中睡眠判定（`findActiveOngoingSleep`）实现。 |
| **统计领域层** | `lib/daily-metrics.ts` | 纯函数聚合引擎（不依赖 Prisma，前后端/SSR/RSS/单测共用）。所有单日汇总走 `summarizeDayMetrics`，多日汇总走 `buildStatsRangeAggregation`，夜奶判定走 `isNightMilkFeeding`。 |
| **服务端聚合查询层** | `lib/stats-service.ts` | 统一多日统计的 Prisma 原始查询与报告组装（`getBabyStatsReport`）。`app/api/stats/route.ts` 与 `lib/server-stats.ts` **必须**共用同一函数，禁止维护双份查询代码。 |
| **输入校验与权限层** | `lib/validation.ts`、`lib/baby-access.ts`、`lib/reminder-validation.ts` | 所有枚举、数值范围、时间顺序与家庭成员角色权限（`OWNER` / `EDITOR` / `VIEWER`）统一走共享校验器。 |

### 新增指标时的标准流程
1. 先在 `lib/daily-metrics.ts`（或 `lib/sleep-trend.ts`）中实现纯函数计算逻辑；
2. 在 `tests/daily-metrics.test.mjs` 或对应单测中补充跨模块一致性回归测试；
3. 让 API、SSR、前端组件与 RSS 直接消费同一函数输出，不得在消费侧二次重算。

---

## 2. 统一业务数据口径规范

### 2.1 喂养与夜奶
- **瓶喂奶量**：仅统计 `BREAST_MILK_BOTTLE` + `FORMULA`（单位 `ml`），不将亲喂时长折算为奶量。
- **夜奶次数（`nightFeedingCount`）**：统一使用 `isNightMilkFeeding`——北京时间 `22:00–06:00` 内的奶类喂养（`BREAST_MILK`、`BREAST_MILK_BOTTLE`、`FORMULA`），**不包含 `SOLID_FOOD`**。
- **辅食次数（`solidFoodCount`）**：单日与多日统计（`stats/day`、`stats`、SSR、Dashboard、Timeline、RSS）必须全部包含。

### 2.2 营养补充（AD / 维生素 D）
- `adGiven` 与 `vitaminDGiven` 为两个独立布尔值，不得合并或互相推断。
- `adGiven` 聚合必须兼容历史遗留的 `FeedingRecord.adGiven === true` 与当前的 `HealthRecord(AD_VITAMIN).adGiven === true`。
- `vitaminDGiven` 必须在单日与多日统计中保持一致输出。

### 2.3 健康测量与排泄
- **自然日裁剪**：当查询结果带有跨午夜或前溯窗口（如睡眠 lookback）时，所有非 `SLEEP` 健康指标（体重、身高、体温、尿布、AD/VD）**必须**先按北京自然日 `getBeijingDateStr(recordedAt) === dateStr` 裁剪后再聚合。
- **当日测量值**：同一天多条体重/身高/体温记录，按 `recordedAt` 时间戳取**最晚**一条有效正数，不得依赖输入数组的排序方向。
- **尿布**：`BOTH` 记为 1 次换尿布，同时使 `peeCount + 1`、`poopCount + 1`。

### 2.4 睡眠（严格区分两套口径，禁止混用）
- **主口径（醒来日 + 入睡夜，与 App 首页、统计页及 Skill 默认一致）**：
  - **日总睡眠**采用 `sleepCycleTrend`（昨夜整晚夜睡 + 当日白天小睡）；
  - **单晚夜睡**采用 `nightSleepTrend`（按入睡夜 `nightDate` 聚合，含入睡/醒来时间、0 点前后拆分、夜醒清醒间隔 `wakeGapMinutes`）；
  - **夜睡归属**：跨午夜、00:00–06:00 入睡（归前一夜）、≥19:00 入睡且结束 ≥21:30 或（≥90 分钟且结束 ≥21:00）归当晚；06:00–07:00 开始且距当晚醒来 ≤90 分钟的清晨回笼觉归入同一晚夜睡；
  - **异常与进行中**：单条超过 24 小时（`> MAX_SLEEP_MINUTES`）视为脏数据忽略；已被更晚完成的睡眠覆盖的未结束记录视为幽灵记录忽略（`findActiveOngoingSleep`）；`isIncomplete: true`（今天或进行中夜睡）不计入多日日均。
- **自然日 `00:00` 切分口径**（`/api/sleep-summary`、`/api/stats/day` 顶层 `sleepDurationMinutes`、`lastDays`、RSS）：
  - 仅用于自然日边界对账与历史接口兼容；
  - **严禁**将整晚时间范围（如 `21:10–06:50`）与 `00:00` 切分后的片段时长（如 `410 分钟`）配对展示。

---

## 3. API 设计、可组合性与安全规范

1. **原子端点 + 声明式按需投影**：
   - 原子 REST 端点（`/api/feeding`、`/api/health`、`/api/sleep-summary`、`/api/memo` 等）保持单一职责，永远是写操作与明细查询的真源；
   - 需要减少请求次数时，优先通过**声明式查询参数**按需投影或裁剪（如 `GET /api/stats/day?include=feeding,health,sleepSegments,sleepCycle,growth,memo`、`GET /api/stats?includeHistory=false`），子块字段必须复用原子接口结构，不另造场景化大杂烩接口或通用 `/api/batch` 网关。
2. **严格参数校验与向后兼容**：
   - 所有新增枚举/开关参数必须白名单校验，非法值返回 `400`；
   - 新增查询参数默认行为必须与旧版 100% 一致，不得破坏未传该参数的调用方。
3. **统一请求安全管线**：
   - 认证：`auth(request)`（支持 Cookie Session 与 `Bearer bfk_...` API Key）；
   - 限流：`enforceRateLimit(...)`；
   - 权限：所有宝宝维度资源统一走 `requireBabyAccess(userId, babyId, minimumRole)`（读 `VIEWER`、写 `EDITOR`、删宝宝 `OWNER`），禁止只按 `Baby.createdBy` 校验；
   - CSRF 与缓存：写操作校验 `validateSameOrigin(request)`，所有 API 响应附带 `noStoreHeaders`。

---

## 4. 数据库与迁移安全规范

- 迁移文件位于 `prisma/migrations/<timestamp>_<name>/migration.sql`，由 `scripts/migrate.mjs` 按目录名顺序执行。
- **数据安全第一**：
  - 优先采用增量、幂等、非破坏性迁移（例如 `CREATE INDEX IF NOT EXISTS`、新增可空列）；
  - 严禁在无迁移回填方案的情况下直接删除或破坏性修改已有数据列（例如保留历史 `FeedingRecord.adGiven`）；
  - 修改 `prisma/schema.prisma` 后必须执行 `npx prisma validate`；不要手动编辑 `app/generated/prisma/` 下的生成产物。

---

## 5. Agent Skill 同步与安全规范（`.agents/skills/baby-feed-assistant`）

1. **契约同步**：任何 API 字段、校验范围、统计口径、权限模型或 Webhook 载荷变化，必须同步更新：
   - `docs/HTTP_REQUESTS.md`
   - `.agents/skills/baby-feed-assistant/SKILL.md`
   - `.agents/skills/baby-feed-assistant/references/api.md`
   - 对应脚本（如 `day-snapshot.sh`、`analyze-event.sh`）与 `scripts/tests/test_skill.py`
2. **确定性计算下沉与旧版回退**：
   - 多接口并发聚合、北京时间转换、字段裁剪、睡眠口径对齐与宝宝名匹配应封装在确定性脚本中，减少模型手抄 CUID 与多轮拼装；
   - Skill 调用新后端特性（如 `stats/day?include=...`）时，必须保留对旧版部署实例的无感回退。
3. **凭据与隐私红线**：
   - 严禁将 `config.local` 或明文 API Key 提交到 Git、打印到终端或写入 payload；
   - 缺失配置时必须 **Fail-Fast** 并提示配置方式，禁止探测本地 `dev.db`、读取 `ApiKey.keyHash`、自动启动本地服务或未经确认跨目录复制密钥；
   - 临时写入文件必须 `chmod 600` 并在退出时删除；只读聚合优先在内存中完成，不落盘到 `/tmp`。

---

## 6. 提交前验证清单（Definition of Done）

每次改动提交前，按涉及范围运行以下检查并全部通过：

```bash
# 1. 涉及 prisma/schema.prisma 时
npx prisma validate

# 2. 后端与领域单元测试（含跨模块口径一致性测试）
npm test

# 3. 全量 TypeScript 类型检查
npx tsc --noEmit

# 4. 代码规范检查（需 0 warning / 0 error）
npm run lint

# 5. 涉及 Skill 或 API 契约时
bash .agents/skills/baby-feed-assistant/scripts/test-skill.sh
```
