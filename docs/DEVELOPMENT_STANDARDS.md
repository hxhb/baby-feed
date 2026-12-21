# 开发规范与架构约束

本文档定义 Baby Feed 的核心工程规范，确保后续功能迭代、API 扩展、前端页面、RSS 报告与 Agent Skill 始终保持**单一真源（Single Source of Truth）**、**数据口径一致**与**数据安全**。

---

## 1. 分层架构与代码复用规范（单一真源）

<a id="reuse-design"></a>

### 开发前必须评估复用

所有新功能、修复和重构都按业务能力设计，即使需求只提到一个页面或一个平台。目标是让同一条业务规则或同一段用户流程发生变化时，开发者只需修改一个实现。完成后必须再做一轮[复用审查](#reuse-review)。

1. **先描述能力。** 去掉页面名、平台名和具体按钮，说明谁在什么条件下执行什么操作，输入、输出、权限、状态变化、失败和重试分别是什么。指出哪些行为应始终一致，哪些差异由实际场景决定。
2. **沿调用链查找现有实现。** 按业务词、字段名、接口路径和行为搜索，检查定义、调用方和测试。至少对照 Web 和小程序的同类入口，涉及数据时再查 SSR、API、RSS、Webhook 或 Skill。记录候选模块及其适用范围。找不到同名组件不能作为新建理由。
3. **按顺序决策。** 直接复用 → 组合已有能力 → 扩展现有契约并兼容原调用方 → 抽取共同部分并迁移相关调用方 → 确认存在能力缺口后新建。若保留独立实现，说明无法共用的具体语义、平台或安全约束，以及仍可共享的部分。

### 实现时共享到哪一层

从完整用户流程向下检查，选择语义一致、职责内聚的最高层。每层只把确有差异的部分交给调用方。

| 观察到的共性 | 应复用的单元 | 应留给调用方的差异 |
|---|---|---|
| 目标、操作顺序和布局一致 | 完整业务面板或表单，包含校验、提交、防重、失败恢复和反馈 | 宿主页面、弹窗容器、完成后的导航 |
| 交互流程一致，布局不同 | Hook 或状态机，返回状态和操作 | 控件排布、手势、焦点管理 |
| 数据语义一致，展示方式不同 | 类型、查询与提交方法、展示模型、格式化函数 | 图表渲染、图标、平台原生控件 |
| 业务规则跨越多个入口 | 领域函数或服务端查询服务 | 请求解析、认证、序列化和传输 |

**新增能力从第一个调用方起就要可复用。** 明确最小输入、输出、事件和错误语义。通过参数、回调、子组件或适配器传递差异。共享模块不得反向导入具体页面，也不得依赖某个页面的全局状态、固定路由或特定宝宝。无论当前有几个调用方，都要能说明另一个合理场景如何直接接入。没有真实差异时不预建配置体系或空壳组件。

**示例：为微信家庭页增加“发给家人”。** 先评估完整的家庭邀请流程。角色选择、有效期、生成、过期过滤、复制与撤销由 `FamilyPanel` 和 `InvitationList` 共同承担，微信入口通过 `share` 插入原生分享按钮。Web 继续使用同一列表。新增另一个分享渠道时，只需提供对应操作。若只共用按钮样式，两端仍各写一遍邀请流程，复用审查不能通过。

**边界反例。** 同样显示“睡眠时长”的卡片可能分别使用醒来日和自然日指标。可以共享卡片与时长格式化，调用方必须明确传入正确口径，不能让组件根据 `isHome`、`isWechat` 等标记决定计算方式。授权仍由服务端执行。

### 现有实现索引

任何统计指标、时间换算或业务规则都**只能有一份权威实现**，禁止在 API 路由、SSR 预加载、前端组件或 RSS 中各自手写重复计算。

| 层级 | 权威模块 | 职责与约束 |
|---|---|---|
| **时间原语层** | `lib/beijing-date.ts` | 唯一北京时间（UTC+08:00）日期、区间与偏移实现。`lib/api-helpers.ts`、`lib/time.ts`、`lib/rss-dates.ts`、`lib/sleep-trend.ts` 均委托本模块；**禁止**在业务代码里手写 `+ 8 * 3600 * 1000` 或在循环中反复调用 `Date.now()` 推算日期序列（应使用 `enumerateBeijingDates`）。 |
| **睡眠领域层** | `lib/sleep-trend.ts`、`lib/stats-query.ts` | 唯一睡眠分类、跨午夜拆分、重叠合并、清晨回笼觉归并、异常时长过滤（`MAX_SLEEP_MINUTES = 24 * 60`）与进行中睡眠判定（`findActiveOngoingSleep`）实现。 |
| **统计领域层** | `lib/daily-metrics.ts` | 纯函数聚合引擎（不依赖 Prisma，前后端/SSR/RSS/单测共用）。所有单日汇总走 `summarizeDayMetrics`，多日汇总走 `buildStatsRangeAggregation`，夜奶判定走 `isNightMilkFeeding`。 |
| **服务端聚合查询层** | `lib/stats-service.ts` | 统一多日统计的 Prisma 原始查询与报告组装（`getBabyStatsReport`）。`app/api/stats/route.ts` 与 `lib/server-stats.ts` **必须**共用同一函数，禁止维护双份查询代码。 |
| **输入校验与权限层** | `lib/validation.ts`、`lib/baby-access.ts`、`lib/reminder-validation.ts` | 所有枚举、数值范围、时间顺序与家庭成员角色权限（`OWNER` / `EDITOR` / `VIEWER`）统一走共享校验器。 |

### Web 和小程序共享组件

- 同一业务界面优先在 `lib/ui/` 实现一份 React 组件，包含表单状态、加载和错误反馈、权限相关的显示逻辑。平台可选操作用回调或子组件传入，示例见 `DayPanel` 和 `FamilyPanel`。
- 共享组件通过 `@platform/ui` 使用 `Box`、`Label`、`Action`、`Choice`、`Field`、`Feedback` 和确认对话框。类型定义在 `lib/ui/controls.ts`，Web 和微信适配器分别位于 `components/platform-ui.tsx` 与 `miniprogram/src/components/platform-ui.tsx`。
- 共用样式写入 `lib/ui/shared.css`，语义变量写入 `lib/ui/theme.css`。尺寸以 `em` 和 `--bf-size` 为基准。小程序构建将主题的 `:root` 转为 `page`。
- 业务请求接收 `RequestJson`，由各端注入 `fetch` 或 `Taro.request` 封装。平台登录、持久化、页面生命周期和分享留在入口。服务端授权和数据库操作不进入客户端。
- 首页预加载和 `/api/stats/day` 共用 `loadDayRecords`，只在已确认宝宝访问权限后调用。两端使用 `dashboardDay` 将结果转换为同一种展示数据。变更时同步验证 `tests/shared-ui.test.mjs` 和 `tests/family-auth.test.mjs`。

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

<a id="reuse-review"></a>

### 修改后必须单独做一轮复用审查

实现完成后、提交或交付前，开发者或 Agent 必须从整体架构重新审阅本次变更。以任务开始时的代码为基线，覆盖已暂存、未暂存、新增文件和受影响的既有调用方。已有未提交工作时，区分原有改动与本次改动。即使没有 PR，也要执行并记录这一步。

- [ ] **向已有代码回查。** 按最终实现的行为和数据重新搜索。是否已有模块可直接复用、组合或扩展？是否复制了完整流程、状态、请求、类型、校验、计算、文案或样式？若判定没有可复用实现，列出查过的候选及不适用原因。
- [ ] **向其他场景验证。** 选一个不同页面、入口或平台，说明如何调用本次新增或修改的能力。能否仅传入业务数据与必要适配器？是否需要复制源码、改共享内部逻辑、引入平台依赖或新增页面开关？
- [ ] **复核抽象层级。** 假设下次同一业务规则改变，需要改几处？若多个页面仍分别编排相同流程，继续向上抽取。若共用模块充满互斥分支，拆出真正独立的职责。检查旧调用方是否已迁移，删除本次替代的重复实现。
- [ ] **验证行为和边界。** 用相同输入对照相关调用方的正常、空数据、失败、权限及切换场景。核对现有行为、统计口径、服务端授权和平台依赖。为有风险的复用点补充回归测试，列出未验证项。

发现可消除的重复、单点耦合或无依据的平台分叉，必须在本次修改中修复，重跑受影响的检查并再次审查。确需保留的差异须记录原因和范围。**自动化测试通过不能代替复用审查。**

审查记录统一使用[仓库 PR 模板](../.github/pull_request_template.md)中的四项内容。没有 PR 时，在交付说明中按相同结构简要记录。结论要能追溯到具体模块、调用方和验证结果，不能只写“已复用”或“无重复”。纯文档变更说明权威文档、引用入口和重复条款检查即可。

### 自动化验证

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

# 5. 共享客户端代码、界面或平台适配器变更时
npm run build
npm --prefix miniprogram run typecheck
npm --prefix miniprogram run build:weapp

# 6. 涉及 Skill 或 API 契约时
bash .agents/skills/baby-feed-assistant/scripts/test-skill.sh
```
