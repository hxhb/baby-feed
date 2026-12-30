# Baby Feed 设计说明

> 双端颜色、圆角和阴影定义在 `lib/ui/theme.css`，共享组件使用 `lib/ui/shared.css`。`app/globals.css` 和 `miniprogram/src/app.scss` 负责各端基础字号与平台专用样式。

---

## 一、设计方向

| 维度 | 决策 |
|------|------|
| **整体风格** | 温馨、柔和、可爱，但不幼稚；信息密度优先 |
| **色调基底** | 暖米白背景 + 珊瑚红主色 + 陶土/鼠尾草/梅紫三类记录色 |
| **明暗模式** | 亮色「暖米白」与暗色「暖夜」两套令牌，跟随 `prefers-color-scheme` |
| **目标平台** | 移动端优先（375px+），桌面端自适应；可安装 PWA |
| **信息表达** | 数字优先、单位紧跟、同类指标横向对齐；每个数字都要能追溯到口径 |

三条硬性原则：

1. **不产生歧义**：同一屏里对「睡眠」「喂养」的口径必须一致，跨口径的数字不放在一起比较。
2. **密集但不拥挤**：一张卡片内允许多行小字，但每行只讲一件事（主值、构成、时间范围）。
3. **可爱服务于辨识**：颜色和图标用于区分记录类型，不用来装饰。

---

## 二、色彩系统

### 语义令牌（亮色）

| Token | 色值 | 用途 |
|---|---|---|
| `--background` | `#fffbf5` | 页面底色 |
| `--surface` | `#ffffff` | 卡片表面 |
| `--surface-muted` | `#fdf6ee` | 次级容器、输入框 |
| `--surface-sunken` | `#f7ece1` | 内嵌区块、图表底 |
| `--border-soft` | `#f0e0d2` | 卡片描边 |
| `--border-strong` | `#e7d8ca` | 分隔线与强调描边 |
| `--foreground` | `#33261e` | 主文字 |
| `--foreground-muted` | `#7a6659` | 次级文字、说明 |
| `--foreground-subtle` | `#94806f` | 辅助文字、占位符 |
| `--brand` | `#f27457` | 主操作、FAB、进度 |
| `--surface-glass` | `rgba(255,255,255,0.86)` | 导航栏毛玻璃 |

Tailwind 侧对应 `bg-surface`、`text-foreground-muted`、`border-border-soft` 等语义类，不直接写 `bg-white`。

### 记录类型色

| 类型 | 色值 | 令牌 |
|---|---|---|
| 亲喂母乳 | `#e0705f` | `accent.breast` |
| 瓶喂母乳 / 奶粉 | `#c08552` | `accent.bottle` / `accent.formula` |
| 睡眠 | `#8f6f9d` | `accent.sleep` / `plum-500` |
| 尿布 | `#f59e0b` | `accent.diaper` |
| AD / 维生素 D | `#f97316` | `accent.ad` |
| 健康 / 体重 | `#10b981` | `accent.health` |
| 身高 | `#6b9a7c` | `accent.height` / `sage-500` |

### 夜睡专用令牌

夜睡图需要「00:00 前 / 00:00 后」两段稳定可辨的填充，单独定义，不随记录色变化：

| Token | 亮色 | 暗色 | 用途 |
|---|---|---|---|
| `--night-sleep-before` | `#745a82` | `#b296bd` | 0 点前条形 |
| `--night-sleep-after` | `#c9b0d2` | `#7d6389` | 0 点后条形 |
| `--night-sleep-track` | `#f7f2f7` | `#2f2525` | 未睡时段轨道 |
| `--night-sleep-midnight` | `#8f6f9d` | `#c9b0d2` | 0 点刻度线 |

### 暗色模式

- 通过 `@media (prefers-color-scheme: dark)` 覆盖同名令牌，组件代码不需要分支。
- 组件里仍在使用的中性色/彩色 Tailwind 类，由 `node scripts/generate-dark-bridge.mjs` 生成桥接规则写入 `globals.css` 的 `DARK-BRIDGE` 区块；新增颜色类后要重新生成，否则夜间会糊成一片。
- 浏览器主题色由 `app/layout.tsx` 的 `viewport.themeColor` 按亮/暗分别给出 `#fffbf5` / `#1a1512`。

---

## 三、字体与数字

- 正文与标题使用本地 Geist（`--font-geist-sans`），中文回退 `PingFang SC`、`Hiragino Sans GB`、`Microsoft YaHei`。
- 等宽仅用于时间戳等对齐场景（`--font-geist-mono`）。
- **所有统计数字加 `tabular-nums`**，避免刷新时数字跳动。
- 数字与单位分层：主值用 `text-xl`/`2xl` 加粗，单位用 `text-xs` 常规色；构成说明用 `text-[10px]`~`text-[11px]`。

---

## 四、圆角、阴影与间距

| Token | 值 | 用途 |
|---|---|---|
| `rounded-card` | 22px | 卡片 |
| `rounded-button` | 16px | 按钮、输入框 |
| `rounded-element` | 12px | 标签、图标底、内嵌块 |
| `shadow-card` | `0 2px 14px rgba(176,114,72,0.08)` | 普通卡片 |
| `shadow-elevated` | `0 6px 20px rgba(242,116,87,0.28)` | FAB、弹窗、主按钮 |
| `shadow-pressed` | `0 1px 4px rgba(176,114,72,0.12)` | 按下态 |
| `shadow-nav` | `0 -4px 22px rgba(130,82,50,0.08)` | 底部导航 |

间距以 4px 为基准；卡片内边距移动端 `p-3`、桌面 `p-3.5`，卡片间距 `gap-2`~`gap-3`。

---

## 五、布局与响应式

- **桌面**：顶部 sticky 毛玻璃导航（`md:block`），内容最大宽度居中，统计页使用两栏/三栏网格。
- **移动**：顶部标题 + 底部固定导航（`md:hidden`，28px 顶部圆角 + 毛玻璃），中间悬浮「记录」入口；尊重 `env(safe-area-inset-*)`。
- 交互元素最小触控高度 44px（`mobile-touch-target`）。
- 时间轴、统计页在移动端保持单列，图表高度 `h-56`，桌面 `h-64`。

---

## 六、图表规范

### 通用

- 网格、坐标轴、刻度、tooltip 全部走 `--chart-grid` / `--chart-axis` / `--chart-tick` / `--chart-tooltip-*`，暗色自动切换。
- 右侧预留至少 16px，避免最后一个日期标签被裁掉。
- 横轴超过 7 天时按 `pickAxisTicks` 抽稀中间日期，首尾（含今天）始终保留；不允许出现「某些日期完全没刻度」。
- 7 天以内用柱状（可堆叠），更长的范围改用折线，避免柱子细到看不见。
- tooltip 至少包含：日期 + 月龄、合计、分项、次数；未完成/进行中的数据要写明「暂不计入日均」。

### 每日睡眠趋势（醒来日口径）

- 一根柱子 = **昨夜整段夜睡 + 当天白天小睡**；夜睡不按 00:00 拆开，整段归到醒来的那天。
- 颜色：夜睡 `#8f6f9d`（plum-500），小睡 `#d9c6e0`（plum-200）。
- 柱顶只显示一个合计数字，分项放 tooltip；日期标签用 `formatSleepLabel` 按可用宽度自动切换「小时+分钟 / 小时」。
- 今天仍在累计（或夜睡未结束）的柱子半透明，且不计入日均、不画趋势线。
- 点击柱子高亮对应夜晚，并与下方「夜睡分布」卡片双向联动（通过 `nightDate` 换算）。
- 清晨 06:00–07:00、距最后醒来 ≤90 分钟的续睡计入同一晚，避免回笼觉被算成小睡。

### 夜睡分布卡片

- 每行一晚：日期、入睡→醒来、0 点前/后拆分、总时长、夜醒次数。
- 0 点前后的条形必须与上方趋势图使用同一套夜晚归属（入睡日），拆分文字与条形同色。
- 顶部指标只放「平均/晚、夜醒、最长连续」这类每晚质量指标，不放整周总计。
- 未结束的夜晚显示「睡眠中」，不参与平均。
- 列表最多展示 7 晚：7 晚以内整块展开、不出现滚动条；超过 7 晚时按实测行高截到 7 行并出现细滚动条（`thin-scroll-region`），行高随字号与换行自适应。

---

## 七、组件规范

设计组件时先按[复用评估](DEVELOPMENT_STANDARDS.md#reuse-design)对照同类用户流程，明确共享面板、交互状态和原生控件的边界。交付前按[复用审查清单](DEVELOPMENT_STANDARDS.md#reuse-review)复查两端差异。

- **卡片**：`rounded-card border border-* bg-surface p-3 shadow-card`；标题 14px 半粗，副标题 11px 弱化色。
- **胶囊/徽标**：`rounded-full px-1.5 py-0.5 text-[10px]`，只用于状态（今日累计中、夜睡进行中、已逾期）。
- **比例条**：左右乳、0 点前后等对比用比例条 + 图例，不叠加文字标签。
- **弹窗**：移动端底部抽屉，桌面居中；标题 + 一句话说明 + 主次按钮，危险操作必须二次确认。
- **空状态**：图标 + 一句说明 + 一个可执行入口，不写长文案。
- **Toast**：成功/失败各一种，2.5s 自动消失，不遮挡底部导航。
- **进行中计时条**：贴在底部导航上方居中的胶囊（桌面右下角）；外层 `pointer-events-none`、只有胶囊本身 `pointer-events-auto` 接收点击；毛玻璃 `--surface-glass` + `shadow-card`，宽度随内容收缩，不整宽铺满。结构为「状态图标 + 名称/计时 + 主操作（醒了/完成）+ 收起箭头」，收起后只剩图标与计时，点击计时展开；收起状态记在 `sessionStorage`。计时每秒跳动，因此不加 `aria-live`，改用按钮上的可读 `aria-label`。
- 计时条出现时 `body[data-active-timer='true']` 会给移动端内容区多加一段底部内边距，最后几条记录仍能滚动到计时条上方。

---

## 八、动效

- 只用 CSS transition/keyframes，不引入动画库。
- 时长 150–220ms，缓动 `ease-out`；按下态 `active:scale-[0.98]`。
- 页面级动效只保留开屏（`.splash-*`）、记录面板上滑（`composer-enter`）、Toast（`toast-in`）。

---

## 九、无障碍

- 文字与背景对比度满足 WCAG AA；暗色下不直接复用亮色的深色文字。
- 图标按钮必须有 `aria-label`；图表的数值在 tooltip 之外也要有可读文本（卡片、列表）。
- 颜色不是唯一信息载体：夜睡除颜色外还有「0 点前/后」文字与刻度线。
- 尊重减少动效偏好时可关闭非必要动画。

---

## 十、维护约束

1. 新增颜色先加 CSS 变量（亮/暗各一份），再在 `tailwind.config.ts` 暴露语义类。
2. 组件里禁止硬编码十六进制（Recharts 的 `stroke`/`fill` 可用 `var(--chart-*)`）。
3. 改动 Tailwind 颜色类后执行 `node scripts/generate-dark-bridge.mjs` 并提交 `globals.css`。
4. 前端调整不应触碰 Prisma schema、API 路由与认证中间件；需要改口径时先更新本文档与 [HTTP API 文档](HTTP_REQUESTS.md)。
