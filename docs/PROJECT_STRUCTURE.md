# 项目结构

```
baby-feed/
├── app/                          # Next.js App Router
│   ├── layout.tsx                # 根布局（PWA、字体、主题色、Service Worker 注册）
│   ├── page.tsx                  # 首页（今日概览与快捷记录）
│   ├── add/                      # 添加记录页
│   ├── admin/                    # 管理员面板
│   ├── login/ · register/        # 登录与注册
│   ├── offline/                  # PWA 离线回退页
│   ├── settings/                 # 设置页（账号、API Key、快捷记录、提醒、RSS、Webhook、家庭共享）
│   ├── stats/                    # 统计页
│   ├── timeline/                 # 时间轴页
│   ├── fonts/                    # 本地 Geist 字体
│   ├── generated/prisma/         # Prisma 生成的客户端（构建产物，勿手改）
│   └── api/                      # API 路由
│       ├── admin/                # 管理员（身份检查、站点设置、用户管理、邀请码）
│       ├── auth/                 # NextAuth、注册、会话、微信小程序登录
│       ├── babies/               # 宝宝 CRUD、成员与邀请码
│       ├── baby-invites/         # 接受家庭邀请
│       ├── feeding/ health/      # 喂养、健康记录 CRUD
│       ├── memo/                 # 备忘 CRUD
│       ├── reminders/            # 提醒规则、偏好配置、执行日志
│       ├── stats/                # 多日统计 + 单日统计
│       ├── sleep-summary/        # 单日睡眠摘要（自然日拆分）
│       ├── timeline-dates/       # 时间轴有效日期
│       ├── rss/ rss-subscriptions/ # 宝宝日报 RSS 与订阅管理
│       ├── webhooks/             # Webhook 端点与投递记录
│       ├── cron/                 # 外部 Webhook runner 触发
│       ├── site/                 # 公开站点信息（注册状态）
│       ├── system/               # 版本与更新检查
│       └── user/                 # 资料、密码、注销、API Key、快捷记录偏好
├── components/                   # Web 页面组件与平台适配
│   ├── platform-ui.tsx           # @platform/ui 的浏览器控件实现
│   ├── Dashboard.tsx             # 首页今日概览
│   ├── Timeline.tsx              # 时间轴与当日概览
│   ├── Stats.tsx                 # 统计页图表与洞察
│   ├── StatsUi.tsx               # 统计页通用 UI（面板、范围选择、分段标签）
│   ├── NightSleepTrendCard.tsx   # 夜睡分布卡片（0 点前后拆分、每晚指标）
│   ├── ToothGrowthStats.tsx · ToothChart.tsx · ToothEruptionFields.tsx  # 长牙统计与牙位图
│   ├── MemoSection.tsx · MemoForm.tsx · MemoFormModal.tsx               # 备忘列表与表单
│   ├── ReminderManager.tsx       # 提醒规则管理
│   ├── WebhookManager.tsx        # Webhook 端点与投递状态
│   ├── RssSubscriptionManager.tsx# 宝宝日报 RSS 订阅
│   ├── ApiKeyManager.tsx         # API Key 管理
│   ├── Settings.tsx              # 设置页容器
│   ├── BabySharing.tsx           # 家庭共享（成员与邀请码）
│   ├── QuickRecordSettings.tsx   # 快捷记录偏好
│   ├── RecordComposerProvider.tsx# 记录面板状态与实时计时
│   ├── record-composer/          # 记录面板编辑器与各类型字段
│   ├── Navbar.tsx · RecordTabBar.tsx · RecordActionBar.tsx              # 导航与记录入口
│   ├── AdminPanel.tsx            # 管理员面板
│   └── AdaptiveDialog.tsx · ConfirmDialog.tsx · CopyToast.tsx          # 通用交互组件
├── miniprogram/                  # 微信小程序工程
│   ├── src/pages/                # 页面入口、生命周期与微信分享
│   ├── src/components/platform-ui.tsx  # @platform/ui 的微信控件实现
│   └── src/services/             # 微信认证、存储与请求适配
├── lib/                          # 共享界面、领域逻辑与服务端数据访问
│   ├── ui/                       # 双端业务组件、Hooks、控件契约、主题和样式
│   ├── family.ts · family-client.ts  # 家庭模型、角色、邀请和共享请求方法
│   ├── dashboard.ts · record-text.ts # 首页展示数据和记录文本
│   ├── day-records-service.ts    # 单日数据查询（SSR 与 HTTP 共用，仅服务端）
│   ├── beijing-date.ts           # 北京时间（UTC+8）唯一基础日期/区间原语
│   ├── daily-metrics.ts          # 统一领域聚合层（单日/多日指标、夜奶判定，纯函数）
│   ├── sleep-trend.ts            # 夜睡/自然日/醒来日聚合与异常过滤（纯函数，含单元测试）
│   ├── stats-service.ts          # 多日统计统一查询与组装服务（API 与 SSR 共用）
│   ├── stats-query.ts            # 统计查询参数校验与睡眠分段合并（纯函数）
│   ├── server-stats.ts           # 统计页首屏预取（复用 stats-service）
│   ├── server-dashboard.ts       # 首页首屏预取
│   ├── server-timeline.ts        # 时间轴首屏预取
│   ├── server-babies.ts          # 宝宝上下文预取
│   ├── auth.ts · server-auth.ts · api-key.ts · baby-access.ts · invite.ts   # 认证与权限
│   ├── miniprogram-token.ts      # 小程序 Access/Refresh Token
│   ├── reminder-*.ts · reminder-evaluators/                                # 提醒调度与判定
│   ├── webhook-*.ts              # Webhook 事件、签名与投递
│   ├── rss-*.ts                  # RSS 日报、订阅与渲染
│   ├── retention.ts · retention-config.ts · activity-logger.ts · cron-parser.ts # 清理与审计
│   ├── chart-axis.ts · sleep-chart-labels.ts · breast-trend.ts             # 图表辅助
│   ├── time.ts · api-helpers.ts · validation.ts · logger.ts                # 时间、响应、校验、日志
│   ├── rate-limit.ts · rate-limit-config.ts · request-origin.ts           # 限流与来源校验
│   ├── prisma.ts                 # Prisma 客户端（better-sqlite3 adapter）
│   ├── version-utils.ts · update-check.ts                                 # 版本与更新检查
│   └── who-growth-standards.ts · tooth-eruptions.ts · quick-records.ts    # 业务常量
├── prisma/                       # 数据库
│   ├── schema.prisma             # 数据模型
│   └── migrations/               # 顺序迁移（scripts/migrate.mjs 执行）
├── scripts/
│   ├── migrate.mjs               # 启动时轻量迁移（无需 Prisma CLI）
│   ├── backup.mjs                # VACUUM INTO 一致性备份（含 WAL 与完整性校验）
│   ├── set-admin.mjs             # 设置管理员
│   ├── generate-icons.mjs · generate-dark-bridge.mjs                      # 图标与暗色桥接样式生成
│   ├── verify-rss.mjs · verify-rss-browser.mjs                            # RSS 验证
│   └── webhook-receiver/         # 示例 Webhook 接收端（Python + 配置样例）
├── tests/                        # node:test 单元/契约测试（npm test）
├── docs/                         # 设计、API、Webhook、RSS 与结构文档
├── public/                       # 静态资源（manifest、Service Worker、图标）
├── types/                        # TypeScript 类型扩展（NextAuth）
├── middleware.ts                 # 路由保护（页面跳登录，API 返回 401）
├── instrumentation.ts            # 启动提醒调度器
├── Dockerfile                    # 多阶段构建（standalone + 原生 better-sqlite3）
├── docker-compose.yml            # 部署编排
├── start.sh                      # 容器入口（迁移 + 降权启动）
└── README.md                     # 用户与部署文档
```

## 相关文档

| 文档 | 内容 |
|---|---|
| [开发规范与架构约束](DEVELOPMENT_STANDARDS.md) | [开发前复用评估](DEVELOPMENT_STANDARDS.md#reuse-design)与[修改后复用审查](DEVELOPMENT_STANDARDS.md#reuse-review) |
| [HTTP API](HTTP_REQUESTS.md) | 全部端点、字段与示例 |
| [Webhook](WEBHOOKS.md) · [部署指南](WEBHOOK_SETUP.md) | 事件、签名、接收端 |
| [RSS](RSS.md) | 宝宝日报订阅与统计口径 |
| [技术栈与数据模型](TECH_STACK.md) | 选型、模型关系、认证 |
| [设计说明](DESIGN.md) | 视觉与交互规范 |
| [添加记录交互](add-record-interaction-design.md) | 记录面板细节 |
