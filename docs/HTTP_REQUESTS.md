# HTTP API 接口文档

本文档列出了 Baby Feed 应用所有支持的 HTTP API 接口，包括请求方式、参数、作用及返回结构。

## 成长日历与疫苗计划

### 家庭协作与兼容约定

- `PUT /api/feeding/ID`、`PUT /api/memo/ID`（带 `babyId`）和普通健康记录一样支持可选 `expectedUpdatedAt`，原样回传对应行版本（非 null），错误格式 400，旧版本冲突 409。`memoRecords[]`、`agenda[]` 提供 `updatedAt` 供核对；省略版本保留原行为。

- `GET /api/milestones` 返回每条观察的 `updatedAt` 与 `updatedByLabel`。更新或删除已有观察时可原样传 `expectedUpdatedAt`，冲突返回 409；新建不传，不接受 null。`GET /api/growth` 与 `/api/vaccine-plan` 的 `history[].updatedAt` 可用于普通健康记录的版本核对；`reminderAlias` 为当前成员看到的宝宝提醒代号，不用于鉴权。所有宝宝级喂养、健康、备忘与提醒外发在投递前复核成员身份。

- `GET /api/checkups` 的 `profileRecorded=false` 表示没有保存过照护资料。为兼容仍返回 `profile.premature=false`，不能据此断定足月。`GET /api/age-guide` 的 `guide.guidanceType` 为 `general`（通用）、`term`、`premature` 或 `age`（按实际年龄）；`guide.policy` 标明地区、年龄、版本、资料核对日期、临床复核状态及适用范围。来源核对不等于临床审核。
- `notes[]`、`nodes[].visit`、`nodes[].items[].result` 提供 `updatedAt` 与 `updatedByLabel`（家庭称谓，非账号资料）。`readings[]` 有单独的 `updatedAt`。`PUT /api/checkups` 的 `note`、`visit`、`result` 和撤销操作可传 `expectedUpdatedAt`：原样回传相应对象的 UTC ISO 毫秒串，`null` 表示预期不存在。`visit` 可另传 `expectedReadingUpdatedAt: {"weight":"2026-12-26T01:00:00.000Z","height":null,"headCircumference":null}`，按字段校验保留的测量。未提交的测量不清除，改到访日时关联测量同步移动。非法版本 400，冲突 409；保留草稿、重新获取并确认合并，不要盲目重试。旧客户端可省略版本，旧写入不享受跨请求冲突保护。
- `PUT /api/health/ID` 可带该健康记录自身的 `expectedUpdatedAt`，不接受 null。有 `visitKey` 的测量不能通过普通健康入口改类型或时间（409），头围从儿保修改。更正或删除测量后应重新获取到访版本。儿保测量与普通录入共享健康变更通知，头围事件可含 `data.headCircumference`（cm）。同值保存不产生重复事件。
- `GET /api/growth` 与 `GET /api/vaccine-plan` 的 `history[].productConflict=true` 表示原名称与产品码冲突，保留 `vaccineProduct`，`product=null`，不作为已接种依据或自动完成关联待办。旧记录缺针次可在核实表单补录，不猜填。`items[].date` 仍是程序参考或已登记日期。已接种不再提醒；未完成的关联待办优先，另有医生日期时同时核对；否则个人 `due` 开启后按 `override.date` 在北京 9 点时段合并核对，未调整的项目沿用程序参考日。成长和自动测温提醒的 `babyName` 为成员专属代号，`triggerConfig.snapshot` 是测温规则的内部时效标记，不供客户端构造。

### 月龄指南与儿保

以下资源均按 `babyId` 鉴权，要求 VIEWER 及以上，使用北京日期和 `no-store`。写入均为 PUT JSON，Cookie 请求需同源。保存成功返回 `{"ok":true}`。参数错误返回 400，无权限返回 403 或 404，超出频率返回 429。

- `GET /api/age-guide?babyId=ID&month=6` 的 `month` 可选 0～83，默认实际满月龄。超龄默认返回 `guide=null`，显式传 84 返回 400。`guide.issues` 为阶段常见问题与注意事项（字符串，非诊断；早产宝宝遵循随访团队评估），旧服务可能没有；`guide.references` 为依据，`states` 仅返回当前成员在当前版本的偏好。仅当前月龄有 `recent`，复用近 7 天的 `summary`（见第 8 节）；`lastSolid` 和 `hasTooth` 查询截至当前的历史。
- `PUT /api/age-guide?babyId=ID` 使用 `{"guideKey":"2026-12-22:6","field":"starred","value":true}`。从读取结果取键，字段仅允许 `starred`、`read`、`deferred`，值为布尔型。VIEWER 可修改本人偏好。
- `GET /api/checkups?babyId=ID` 返回 `profile` 与 `nodes`。节点含 `visitKey`、`start`、`end`、`focus`、`visit` 和 `items`。项目含 `itemKey`、`result` 及 `outside`。未记录为 null，检查和到访独立，`blood:6-8` 为两个随访节点共享的同一检查。
- `PUT /api/checkups?babyId=ID` 至少 EDITOR。`{"action":"profile","premature":true,"dueDate":"2026-07-01","dischargeDate":"2026-06-12"}` 整体更新。日期均为 `YYYY-MM-DD` 或 null，出院日在出生日至今天之间，预产期仅在早产标记开启时填写，须晚于生日且在出生后六个自然月内。
- 到访传 `{"action":"visit","key":"month:6","date":"2026-12-11"}`，检查传 `{"action":"result","key":"blood:6-8","date":"2026-12-11","pending":true}`。按返回的对应键写入，`pending` 默认 false，同键更新，日期传 null 撤销。只登记已发生事实，阶段血检须位于满 6 至未满 9 个月的窗口内。
- `PUT /api/growth?babyId=ID` 的 `alerts` 支持可选布尔 `checkupAlert`、`monthAlert`、`followupAlert`，省略保留原值。仍须提供 `due` 和 `booking`。三类提醒默认关闭，分别在随访起始日、满 1～83 月龄及未完成的复查当天北京 9 点时段触发。

### 就诊与发育

- `GET /api/visit-summary?babyId=ID` 至少 VIEWER。`start` 至 `today` 共七个北京自然日，`metrics` 复用指南统计并增加喂养记录日 `feedingDays`、有量化奶量日 `bottleDays`、瓶喂母乳及配方合计 `milkMl`、亲喂次数 `nursingCount` 和夜奶次数 `nightCount`。`trends` 按指标返回最近三条有效正值及单位，`vaccines` 为实际接种史。
- `GET /api/checkups?babyId=ID` 增加 `notes` 与 `readings`。EDITOR 可在 `visit` 同时提交正数 `weight`（kg，最多 100）、`height`（cm，最多 200）、`headCircumference`（cm，最多 100）。同宝宝、节点和类型只保存一条健康记录，日期按北京零时落库，留空保留。头围沿用 `CUSTOM` 类型，须通过儿保编辑。撤销到访保留健康测量。
- `result` 支持 `resultValue`（字符串，最多 100 字）、`unit`（最多 30 字）。传 null 清空，`pending=true` 时两者应留空。`{"action":"note","key":"month:6","questions":"想咨询辅食","facility":"儿保门诊","advice":"按期复查","followup":"2027-01-08","reviewedOn":null}` 可在到访前后单独保存。问题和建议各 1000 字，机构 100 字，复查与实际复查日用北京日期，实际日期不得晚于今天。省略字段保留原值。
- `GET /api/milestones?babyId=ID` 至少 VIEWER，返回 `records`，按日期倒序，`first` 标记同能力最早有效观察，`age` 用当前生日重算。`PUT` 至少 EDITOR，`{"action":"save","skill":"move","date":"2026-12-10","description":"向前爬了一小段"}` 返回 `id`，带原 `id` 可更新。描述最多 500 字，观察日期为出生日至今天。项目枚举为 `roll/sit/move/walk/reach/transfer/draw/find/sort/sound/word/story/smile/share/feelings`。传 `{"action":"remove","id":"记录ID"}` 删除对应宝宝记录。观察日包含在 `/api/timeline-dates`。

`GET /api/growth?babyId=ID&fromMonth=0&months=12` 与 `GET /api/vaccine-plan?babyId=ID` 共用读取契约，至少 VIEWER。北京自然月 `fromMonth` 可选 0～83，默认当前月龄，`months` 可选 1～12，默认 12。范围只裁剪 `groups` 月组，`items`、`history` 和 `links` 始终覆盖完整计划与历史。`membership` 只包含当前用户角色与开关。`age` 为空时仅核实生日和历史。响应禁止缓存。

`items` 含 `itemKey`、`title`、`month`、`displayMonth`、`date`、`earliest`、`end`、`status`、`reason`、`version`、`section`、`fact`、`override` 和 `memo`。`covered` 表示有可计入证据，`projected` 依赖前序，`review` 需门诊核实，`check` 提示核对记录，`upcoming` 为未来参考。`date` 用于日历排序，`earliest` 为空时不得作为确定接种日。

`PUT /api/growth?babyId=ID` 发送 JSON，成功返回 `{"ok":true}`。Cookie 请求须同源。非法参数 400，无权限 403/404，关联冲突 409，限流 429。

| action | 字段 | 权限 |
| --- | --- | --- |
| alerts | `due`、`booking` 均为布尔值，仅修改本人 | VIEWER |
| region | 兼容旧客户端写入，最多 40 字，不影响全国通用程序 | EDITOR |
| choice | `product` 取 PCV13CRM、RV5、Hib、VarV、IIV、EV71，`preference` 取未决定、有意接种、已开始、暂不考虑、需咨询、已完成 | EDITOR |
| override | `itemKeys` 单项，`date` 北京日期 YYYY-MM-DD，`reason` 1～200 字。日期传 null 清除 | EDITOR |
| book | `itemKeys` 和未来五年内的 `scheduledAt` 带时区时间 | EDITOR |
| link / unlink | `itemKeys` 和同宝宝 `memoId` | EDITOR |

预约与关联的 `itemKeys` 为 1～20 个不重复的目标键，取自 `items` 或 `optionalTargets`。自选项目使用 `optional[].bookingKey` 关联下一次核对，不作为接种许可。已有未完成预约会拒绝重复占用，已处理且尚无接种证据的目标可重新预约，保留旧备忘。改期及结束预约复用 `PUT /api/memo/ID?babyId=ID`，分别传 `scheduledAt` 或 `completed`，不写接种事实。提醒使用 `reminder.fired`，`triggerType` 为 `growth`，仅发送给开启提醒的成员。`items[].quad` 表示适用民海 DTaP-Hib 四联说明书的剂次，前三剂至少间隔一个自然月。`history[].candidate` 只是候选，不能据此确认剂次。

`POST /api/health` 和 `PUT /api/health/ID?babyId=ID` 的 VACCINE 支持 `vaccineProduct`（HepB、BCG、IPV、bOPV、DTaP、Penta、Quad、Hib、MMR、JEL、JEI、MenA、MenAC、HepAL、HepAI、PCV13CRM、RV5、VarV、IIV、EV71）和 `vaccineKind`（routine、emergency）。产品须经核实，传 null 撤销确认，`vaccineConfirmedBy` 由服务端记录。更换名称或厂家时须重新确认。原名称、针次、总针次仍按原契约填写。`optional` 返回自选产品记录、来源与参考窗口，`regionalIPV` 恒为 false，`region` 恒为 null。

成长计划返回 `agenda`，包含当前宝宝明确关联或按明确疫苗标题、接种意向内容识别的疫苗待办。儿保、访视及养育指南备忘仅在正文提到接种证或接种史时不归类为疫苗待办；显式关联优先。`id` 为原待办 ID，`scheduledAt` 为原时间，`date` 为北京时间日期，`completed` 为处理状态，`keys` 为手动关联的目标，`topics` 仅供说明与回顾。`consultation` 表示咨询，`conflict` 表示前后 14 天内有其他同类未处理接种安排。此提示不影响剂次、不自动合并、不产生新通知。家庭待办不是医院预约成功或接种事实。详见 [使用说明](GROWTH_CALENDAR.md)。

## 目录

- [认证方式](#认证方式)
- [通用错误响应](#通用错误响应)
- [1. 认证相关](#1-认证相关)
  - [1.1 用户注册](#11-用户注册)
  - [1.2 用户登录 (NextAuth)](#12-用户登录-nextauth)
  - [1.3 获取当前会话](#13-获取当前会话)
- [2. 用户管理](#2-用户管理)
  - [2.1 获取用户信息](#21-获取用户信息)
  - [2.2 修改用户名](#22-修改用户名)
  - [2.3 修改密码](#23-修改密码)
  - [2.4 注销账户](#24-注销账户)
- [3. API Key 管理](#3-api-key-管理)
  - [3.1 获取 API Key 列表](#31-获取-api-key-列表)
  - [3.2 创建 API Key](#32-创建-api-key)
  - [3.3 删除 API Key](#33-删除-api-key)
  - [3.4 获取 API Key 请求日志](#34-获取-api-key-请求日志)
  - [3.5 清理 API Key 请求日志](#35-清理-api-key-请求日志)
- [4. 婴儿管理](#4-婴儿管理)
  - [4.1 获取婴儿列表](#41-获取婴儿列表)
  - [4.2 创建婴儿](#42-创建婴儿)
  - [4.3 获取婴儿详情](#43-获取婴儿详情)
  - [4.4 更新婴儿信息](#44-更新婴儿信息)
  - [4.5 删除婴儿](#45-删除婴儿)
- [5. 喂养记录](#5-喂养记录)
  - [5.1 获取喂养记录列表](#51-获取喂养记录列表)
  - [5.2 创建喂养记录](#52-创建喂养记录)
  - [5.3 更新喂养记录](#53-更新喂养记录)
  - [5.4 删除喂养记录](#54-删除喂养记录)
- [6. 健康记录](#6-健康记录)
  - [6.1 获取健康记录列表](#61-获取健康记录列表)
  - [6.2 创建健康记录](#62-创建健康记录)
  - [6.3 更新健康记录](#63-更新健康记录)
  - [6.4 删除健康记录](#64-删除健康记录)
- [7. 备忘录](#7-备忘录)
  - [7.1 获取备忘录列表](#71-获取备忘录列表)
  - [7.2 创建备忘录](#72-创建备忘录)
  - [7.3 更新备忘录](#73-更新备忘录)
  - [7.4 删除备忘录](#74-删除备忘录)
- [8. 统计数据](#8-统计数据)
  - [8.1 获取多日统计数据](#81-获取多日统计数据)
  - [8.2 获取单日统计数据](#82-获取单日统计数据)
  - [8.3 获取单日睡眠摘要](#83-获取单日睡眠摘要)
- [9. 时间轴](#9-时间轴)
  - [9.1 获取时间轴有效日期](#91-获取时间轴有效日期)
- [10. 站点设置（公开）](#10-站点设置公开)
  - [10.1 查询注册状态](#101-查询注册状态)
- [11. 管理员接口](#11-管理员接口)
  - [11.1 检查管理员身份](#111-检查管理员身份)
  - [11.2 获取站点设置](#112-获取站点设置)
  - [11.3 更新站点设置](#113-更新站点设置)
  - [11.4 获取用户列表](#114-获取用户列表)
  - [11.5 删除用户](#115-删除用户)
  - [11.6 修改用户角色](#116-修改用户角色)
  - [11.7 注册邀请码](#117-注册邀请码)
- [12. 提醒系统](#12-提醒系统)
  - [12.1 获取提醒规则列表](#121-获取提醒规则列表)
  - [12.2 创建提醒规则](#122-创建提醒规则)
  - [12.3 更新提醒规则](#123-更新提醒规则)
  - [12.4 删除提醒规则](#124-删除提醒规则)
  - [12.5 获取执行日志](#125-获取执行日志)
  - [12.6 清理执行日志](#126-清理执行日志)
- [13. 家庭共享（成员与邀请）](#13-家庭共享成员与邀请)
  - [13.1 获取成员与邀请码](#131-获取成员与邀请码)
  - [13.2 修改成员角色或称谓](#132-修改成员角色或称谓)
  - [13.3 移除成员或退出共享](#133-移除成员或退出共享)
  - [13.4 生成邀请码](#134-生成邀请码)
  - [13.5 撤销邀请码](#135-撤销邀请码)
  - [13.6 使用邀请码加入宝宝](#136-使用邀请码加入宝宝)
- [14. 其他接口](#14-其他接口)
  - [14.1 快捷记录偏好](#141-快捷记录偏好)
  - [14.2 版本与更新检查](#142-版本与更新检查)
  - [14.3 提醒偏好](#143-提醒偏好)
  - [14.4 小程序登录](#144-小程序登录)
  - [14.5 相关文档](#145-相关文档)
- [枚举值参考](#枚举值参考)

---

## 认证方式

除公开接口外，请使用以下凭证之一。显式发送 Bearer 时只验证该凭证，验证失败返回 `401`，不会回退到同一请求携带的 Cookie。Cookie 写请求还需通过同源校验。

| 方式 | 说明 |
|---|---|
| **Cookie/Session** | 通过 NextAuth JWT Session Token 认证（浏览器自动携带） |
| **API Key** | 请求头 `Authorization: Bearer bfk_<64位十六进制字符>` |
| **微信小程序** | 请求头 `Authorization: Bearer <accessToken>`，见第 14.4 节 |

## 通用错误响应

所有接口共享以下错误格式：

```json
{ "error": "错误描述信息" }
```

| HTTP 状态码 | 说明 |
|---|---|
| `400` | 请求参数验证失败 |
| `401` | 未认证 |
| `403` | 权限不足 / CSRF 校验失败 |
| `404` | 资源不存在 |
| `429` | 请求过于频繁（响应头包含 `Retry-After`） |
| `500` | 服务器内部错误 |

---

## 1. 认证相关

### 1.1 用户注册

注册新用户账户。可用 `?code=` 携带管理员邀请码或家庭邀请码。关闭注册且未传邀请码时返回 `403`。显式提供无效、已撤销、过期或用尽的码会返回 `409`，不会创建账号。

- **URL**: `POST /api/auth/register`
- **认证**: 不需要（公开接口）
- **限流**: 5 次/60秒（按 IP）

**请求体 (JSON)**:

| 字段 | 类型 | 必填 | 说明 |
|---|---|---|---|
| `email` | string | 是 | 邮箱地址，格式需符合 `^[^\s@]+@[^\s@]+\.[^\s@]+$` |
| `password` | string | 是 | 密码，8-32 位，需包含大小写字母、数字和特殊字符 |
| `name` | string | 是 | 用户名，1-50 个字符 |

**成功响应** (`201`):

```json
{
  "id": "cxxxxxxxxxxxxxxxxxxxxxxxx",
  "email": "user@example.com",
  "name": "用户名"
}
```

**可能的错误**:
- `403` - 管理员已关闭注册功能
- `400` - 缺少必要字段 / 邮箱格式不正确 / 密码强度不足 / 注册失败

---

### 1.2 用户登录 (NextAuth)

由 NextAuth.js 处理的认证端点（Credentials Provider）。

- **URL**: `POST /api/auth/callback/credentials`
- **认证**: 不需要

**请求体 (form data)**:

| 字段 | 类型 | 必填 | 说明 |
|---|---|---|---|
| `email` | string | 是 | 邮箱地址 |
| `password` | string | 是 | 密码 |
| `csrfToken` | string | 是 | NextAuth CSRF Token |

> NextAuth 还暴露了一系列其他端点（`GET/POST /api/auth/*`），如 `/api/auth/csrf`、`/api/auth/providers`、`/api/auth/signout` 等，均由 NextAuth 框架自动处理。

---

### 1.3 获取当前会话

获取当前已认证用户的会话信息。

- **URL**: `GET /api/auth/session`
- **认证**: 可选（未认证返回 `user: null`）

**成功响应** (`200`):

```json
{
  "user": {
    "id": "cxxxxxxxxxxxxxxxxxxxxxxxx",
    "email": "user@example.com",
    "name": "用户名"
  }
}
```

**未认证响应** (`200`):

```json
{
  "user": null
}
```

---

## 2. 用户管理

### 2.1 获取用户信息

获取当前登录用户的详细信息。

- **URL**: `GET /api/user/profile`
- **认证**: 需要
- **限流**: 60 次/60秒

**成功响应** (`200`):

```json
{
  "id": "cxxxxxxxxxxxxxxxxxxxxxxxx",
  "email": "user@example.com",
  "name": "用户名",
  "activeBabyId": "cxxxxxxxxxxxxxxxxxxxxxxxx",
  "createdAt": "2024-01-01T00:00:00.000Z",
  "hasPassword": true,
  "wechatBound": false
}
```

| 字段 | 类型 | 说明 |
|---|---|---|
| `email` | string / null | 账号邮箱，纯微信账号可能尚未设置邮箱 |
| `activeBabyId` | string / null | 当前选中的宝宝 ID，未选择时为 `null` |
| `hasPassword` | boolean | 是否已经设置登录密码 |
| `wechatBound` | boolean | 是否已绑定当前部署配置的小程序，未配置时为 `false` |

---

### 2.2 修改用户名

修改当前登录用户的用户名或当前宝宝，至少提供一个字段。

- **URL**: `PUT /api/user/profile`
- **认证**: 需要
- **限流**: 10 次/10分钟
- **CSRF**: 需要 Origin 校验

**请求体 (JSON)**:

| 字段 | 类型 | 必填 | 说明 |
|---|---|---|---|
| `name` | string | 否 | 新用户名，去除首尾空白后 1-50 个字符 |
| `activeBabyId` | string / null | 否 | 当前用户有权查看的宝宝 CUID，传 `null` 取消选择，空字符串返回 `400` |

**成功响应** (`200`):

```json
{
  "id": "cxxxxxxxxxxxxxxxxxxxxxxxx",
  "email": "user@example.com",
  "name": "新用户名",
  "activeBabyId": null
}
```

---

### 2.3 修改密码

修改当前用户的密码。

- **URL**: `PUT /api/user/password`
- **认证**: 需要
- **限流**: 5 次/10分钟
- **CSRF**: 需要 Origin 校验

**请求体 (JSON)**:

| 字段 | 类型 | 必填 | 说明 |
|---|---|---|---|
| `currentPassword` | string | 有密码时 | 当前密码 |
| `newPassword` | string | 是 | 至少 8 位，包含字母和数字，不能与当前密码相同 |
| `confirm` | boolean | 无密码时 | 通过微信登录并传 `true`，API Key 不能替代该登录 |
| `email` | string | 否 | 未设置邮箱时可补充未占用的邮箱，供网页登录 |

**成功响应** (`200`):

```json
{
  "message": "密码修改成功，请重新登录"
}
```

---

### 2.4 注销账户

永久删除账号和仅本人使用的宝宝。其他家庭成员共享的历史记录保留。若本人是共享宝宝的唯一所有者，须先转让所有权，否则返回 `409`。

- **URL**: `DELETE /api/user/delete`
- **认证**: 需要
- **限流**: 3 次/15分钟
- **CSRF**: 需要 Origin 校验

**请求体 (JSON)**:

| 字段 | 类型 | 必填 | 说明 |
|---|---|---|---|
| `password` | string | 有密码时 | 当前密码（用于确认） |
| `confirm` | boolean | 无密码时 | 通过微信登录并传 `true`，API Key 不能替代该登录 |

**成功响应** (`200`):

```json
{
  "message": "账户已注销"
}
```

---

## 3. API Key 管理

### 3.1 获取 API Key 列表

列出当前用户的所有 API Key（不返回明文或哈希值）。

- **URL**: `GET /api/user/api-keys`
- **认证**: 需要
- **限流**: 60 次/60秒

**成功响应** (`200`):

```json
[
  {
    "id": "cxxxxxxxxxxxxxxxxxxxxxxxx",
    "name": "My Key",
    "prefix": "bfk_abcd1234",
    "lastUsedAt": "2024-01-01T00:00:00.000Z",
    "expiresAt": "2025-01-01T00:00:00.000Z",
    "createdAt": "2024-01-01T00:00:00.000Z"
  }
]
```

---

### 3.2 创建 API Key

创建新的 API Key。明文 Key 仅在创建时返回一次。每个用户最多 10 个 Key。

- **URL**: `POST /api/user/api-keys`
- **认证**: 需要
- **限流**: 5 次/10分钟
- **CSRF**: 需要 Origin 校验

**请求体 (JSON)**:

| 字段 | 类型 | 必填 | 说明 |
|---|---|---|---|
| `name` | string | 是 | Key 名称/用途描述，最长 100 字符 |
| `expiresInDays` | number | 否 | 过期天数（1-365），不传则永不过期 |

**成功响应** (`201`):

```json
{
  "id": "cxxxxxxxxxxxxxxxxxxxxxxxx",
  "name": "My Key",
  "prefix": "bfk_abcd1234",
  "expiresAt": "2025-01-01T00:00:00.000Z",
  "createdAt": "2024-01-01T00:00:00.000Z",
  "key": "bfk_<64位十六进制字符>",
  "message": "请立即保存此 API Key，之后将无法再次查看完整 Key。"
}
```

---

### 3.3 删除 API Key

吊销（删除）一个 API Key。

- **URL**: `DELETE /api/user/api-keys`
- **认证**: 需要
- **限流**: 10 次/10分钟
- **CSRF**: 需要 Origin 校验

**请求体 (JSON)**:

| 字段 | 类型 | 必填 | 说明 |
|---|---|---|---|
| `keyId` | string | 是 | 要删除的 API Key ID（CUID 格式） |

**成功响应** (`200`):

```json
{
  "message": "API Key 已删除"
}
```

---

### 3.4 获取 API Key 请求日志

获取通过 API Key 发起的请求日志（仅保留最近 24 小时，存储在内存中，进程重启后清空）。

- **URL**: `GET /api/user/api-key-logs`
- **认证**: 需要
- **限流**: 60 次/60秒

**查询参数**:

| 参数 | 类型 | 必填 | 说明 |
|---|---|---|---|
| `keyId` | string | 否 | 筛选指定 API Key 的日志 |
| `limit` | number | 否 | 返回条数，默认 50，最大 100 |
| `offset` | number | 否 | 分页偏移量，默认 0 |

**成功响应** (`200`):

```json
{
  "logs": [
    {
      "id": "a1b2c3d4",
      "timestamp": 1716700000000,
      "source": "api-key",
      "userId": "cxxxxxxxxxxxxxxxxxxxxxxxx",
      "groupKey": "cxxxxxxxxxxxxxxxxxxxxxxxx",
      "groupLabel": "iOS快捷指令",
      "status": "success",
      "summary": "GET /api/feeding",
      "meta": {
        "method": "GET",
        "path": "/api/feeding",
        "ip": "192.168.1.1"
      }
    }
  ],
  "total": 42,
  "offset": 0,
  "limit": 50
}
```

---

### 3.5 清理 API Key 请求日志

手动清理 API Key 请求日志。

- **URL**: `DELETE /api/user/api-key-logs`
- **认证**: 需要
- **限流**: 10 次/10分钟
- **CSRF**: 需要 Origin 校验

**查询参数**:

| 参数 | 类型 | 必填 | 说明 |
|---|---|---|---|
| `keyId` | string | 否 | 仅清理指定 Key 的日志，不传则清理全部 |

**成功响应** (`200`):

```json
{
  "success": true,
  "deleted": 42
}
```

---

## 4. 婴儿管理

### 4.1 获取婴儿列表

获取当前用户创建的所有婴儿。

- **URL**: `GET /api/babies`
- **认证**: 需要
- **限流**: 120 次/60秒

**成功响应** (`200`):

```json
[
  {
    "id": "cxxxxxxxxxxxxxxxxxxxxxxxx",
    "name": "宝宝",
    "birthDate": "2024-01-01T00:00:00.000Z",
    "gender": "MALE",
    "createdBy": "cxxxxxxxxxxxxxxxxxxxxxxxx",
    "createdAt": "2024-01-01T00:00:00.000Z",
    "updatedAt": "2024-01-01T00:00:00.000Z"
  }
]
```

---

### 4.2 创建婴儿

创建新的婴儿记录。

- **URL**: `POST /api/babies`
- **认证**: 需要
- **限流**: 20 次/10分钟
- **CSRF**: 需要 Origin 校验

**请求体 (JSON)**:

| 字段 | 类型 | 必填 | 说明 |
|---|---|---|---|
| `name` | string | 是 | 婴儿名称，1-50 个字符 |
| `birthDate` | string | 是 | 出生日期，ISO 8601 格式 |
| `gender` | string | 是 | 性别，可选值: `MALE`, `FEMALE` |

**成功响应** (`201`):

```json
{
  "id": "cxxxxxxxxxxxxxxxxxxxxxxxx",
  "name": "宝宝",
  "birthDate": "2024-01-01T00:00:00.000Z",
  "gender": "MALE",
  "createdBy": "cxxxxxxxxxxxxxxxxxxxxxxxx",
  "createdAt": "2024-01-01T00:00:00.000Z",
  "updatedAt": "2024-01-01T00:00:00.000Z"
}
```

---

### 4.3 获取婴儿详情

获取单个婴儿的详细信息。

- **URL**: `GET /api/babies/:id`
- **认证**: 需要
- **限流**: 120 次/60秒

**路径参数**:

| 参数 | 类型 | 说明 |
|---|---|---|
| `id` | string | 婴儿 ID（CUID 格式） |

**成功响应** (`200`):

```json
{
  "id": "cxxxxxxxxxxxxxxxxxxxxxxxx",
  "name": "宝宝",
  "birthDate": "2024-01-01T00:00:00.000Z",
  "gender": "MALE",
  "createdBy": "cxxxxxxxxxxxxxxxxxxxxxxxx",
  "createdAt": "2024-01-01T00:00:00.000Z",
  "updatedAt": "2024-01-01T00:00:00.000Z"
}
```

---

### 4.4 更新婴儿信息

更新婴儿信息（支持部分更新）。

- **URL**: `PUT /api/babies/:id`
- **认证**: 需要
- **限流**: 20 次/10分钟
- **CSRF**: 需要 Origin 校验

**路径参数**:

| 参数 | 类型 | 说明 |
|---|---|---|
| `id` | string | 婴儿 ID（CUID 格式） |

**请求体 (JSON)**（所有字段可选）:

| 字段 | 类型 | 必填 | 说明 |
|---|---|---|---|
| `name` | string | 否 | 婴儿名称，1-50 个字符 |
| `birthDate` | string | 否 | 出生日期，ISO 8601 格式 |
| `gender` | string | 否 | 性别，可选值: `MALE`, `FEMALE` |

**成功响应** (`200`): 同婴儿详情结构。

---

### 4.5 删除婴儿

删除婴儿及其所有关联的喂养和健康记录（级联删除）。

- **URL**: `DELETE /api/babies/:id`
- **认证**: 需要
- **限流**: 10 次/15分钟
- **CSRF**: 需要 Origin 校验

**路径参数**:

| 参数 | 类型 | 说明 |
|---|---|---|
| `id` | string | 婴儿 ID（CUID 格式） |

**成功响应** (`200`):

```json
{
  "success": true
}
```

---

## 5. 喂养记录

### 5.1 获取喂养记录列表

获取喂养记录，支持按婴儿和日期筛选。

- **URL**: `GET /api/feeding`
- **认证**: 需要
- **限流**: 180 次/60秒

**查询参数**:

| 参数 | 类型 | 必填 | 说明 |
|---|---|---|---|
| `babyId` | string | 否 | 婴儿 ID（CUID 格式），筛选指定婴儿 |
| `date` | string | 否 | 日期，格式 `YYYY-MM-DD`（北京时间），筛选当天记录 |

**成功响应** (`200`):

```json
[
  {
    "id": "cxxxxxxxxxxxxxxxxxxxxxxxx",
    "babyId": "cxxxxxxxxxxxxxxxxxxxxxxxx",
    "type": "BREAST_MILK",
    "leftBreastDuration": 15,
    "rightBreastDuration": 10,
    "breastMilkAmount": null,
    "formulaAmount": null,
    "solidFoodName": null,
    "solidFoodAmount": null,
    "adGiven": null,
    "startTime": "2024-01-01T02:00:00.000Z",
    "endTime": "2024-01-01T02:30:00.000Z",
    "notes": "备注",
    "createdBy": "cxxxxxxxxxxxxxxxxxxxxxxxx",
    "createdAt": "2024-01-01T02:00:00.000Z",
    "updatedAt": "2024-01-01T02:00:00.000Z",
    "baby": {
      "id": "cxxxxxxxxxxxxxxxxxxxxxxxx",
      "name": "宝宝",
      "birthDate": "2024-01-01T00:00:00.000Z",
      "gender": "MALE",
      "createdBy": "cxxxxxxxxxxxxxxxxxxxxxxxx",
      "createdAt": "2024-01-01T00:00:00.000Z",
      "updatedAt": "2024-01-01T00:00:00.000Z"
    }
  }
]
```

---

### 5.2 创建喂养记录

创建新的喂养记录。根据 `type` 的不同，需要传递不同的字段。

- **URL**: `POST /api/feeding`
- **认证**: 需要
- **限流**: 60 次/10分钟
- **CSRF**: 需要 Origin 校验

**请求体 (JSON)**:

| 字段 | 类型 | 必填 | 说明 |
|---|---|---|---|
| `babyId` | string | 是 | 婴儿 ID（CUID 格式） |
| `type` | string | 是 | 喂养类型：`BREAST_MILK`, `BREAST_MILK_BOTTLE`, `FORMULA`, `SOLID_FOOD` |
| `startTime` | string | 是 | 开始时间，ISO 8601 格式 |
| `endTime` | string | 否 | 结束时间，ISO 8601 格式 |
| `notes` | string | 否 | 备注 |

**按类型的附加字段**:

| 类型 | 字段 | 类型 | 说明 |
|---|---|---|---|
| `BREAST_MILK` | `leftBreastDuration` | number | 左侧哺乳时长（分钟） |
| `BREAST_MILK` | `rightBreastDuration` | number | 右侧哺乳时长（分钟） |
| `BREAST_MILK_BOTTLE` | `breastMilkAmount` | number | 母乳瓶喂量（ml） |
| `FORMULA` | `formulaAmount` | number | 配方奶量（ml） |
| `SOLID_FOOD` | `solidFoodName` | string | 辅食名称 |
| `SOLID_FOOD` | `solidFoodAmount` | string | 辅食量 |

**成功响应** (`201`): 返回创建的记录（含 `baby` 关联对象），结构同列表中的单条记录。

---

### 5.3 更新喂养记录

更新喂养记录（支持部分更新）。未提供的字段保持不变；更改 `type` 时，非对应类型的字段会自动清空。

- **URL**: `PUT /api/feeding/:id?babyId=ID`
- **认证**: 需要
- **限流**: 30 次/10分钟
- **CSRF**: 需要 Origin 校验

**路径参数**:

| 参数 | 类型 | 说明 |
|---|---|---|
| `id` | string | 喂养记录 ID（CUID 格式） |

**请求体 (JSON)**（所有字段可选）:

| 字段 | 类型 | 说明 |
|---|---|---|
| `type` | string | 喂养类型 |
| `startTime` | string | 开始时间 |
| `endTime` | string \| null | 结束时间，传 `null` 可清空 |
| `leftBreastDuration` | number | 左侧哺乳时长 |
| `rightBreastDuration` | number | 右侧哺乳时长 |
| `breastMilkAmount` | number | 母乳瓶喂量 |
| `formulaAmount` | number | 配方奶量 |
| `solidFoodName` | string | 辅食名称 |
| `solidFoodAmount` | string | 辅食量 |
| `adGiven` | boolean | 是否给予 AD |
| `notes` | string | 备注 |

**成功响应** (`200`): 返回更新后的记录（含 `baby` 关联对象）。

---

### 5.4 删除喂养记录

删除一条喂养记录。

- **URL**: `DELETE /api/feeding/:id?babyId=ID`
- **认证**: 需要
- **限流**: 20 次/15分钟
- **CSRF**: 需要 Origin 校验

**路径参数**:

| 参数 | 类型 | 说明 |
|---|---|---|
| `id` | string | 喂养记录 ID（CUID 格式） |

**成功响应** (`200`):

```json
{
  "success": true
}
```

---

## 6. 健康记录

### 6.1 获取健康记录列表

获取健康记录，支持按婴儿、日期和类型筛选。睡眠记录支持跨天查询（`sleepStartTime` 或 `recordedAt` 落在指定日期内均会返回）。

- **URL**: `GET /api/health`
- **认证**: 需要
- **限流**: 180 次/60秒

**查询参数**:

| 参数 | 类型 | 必填 | 说明 |
|---|---|---|---|
| `babyId` | string | 否 | 婴儿 ID（CUID 格式） |
| `date` | string | 否 | 日期，格式 `YYYY-MM-DD`（北京时间） |
| `type` | string | 否 | 健康记录类型，见[枚举值参考](#枚举值参考) |

**成功响应** (`200`):

```json
[
  {
    "id": "cxxxxxxxxxxxxxxxxxxxxxxxx",
    "babyId": "cxxxxxxxxxxxxxxxxxxxxxxxx",
    "type": "WEIGHT",
    "weight": 5.5,
    "height": null,
    "temperature": null,
    "medicationName": null,
    "medicationDose": null,
    "vaccineName": null,
    "vaccineManufacturer": null,
    "vaccineDoseNumber": null,
    "vaccineTotalDoses": null,
    "diaperType": null,
    "diaperStatus": null,
    "adGiven": null,
    "sleepStartTime": null,
    "sleepEndTime": null,
    "sleepQuality": null,
    "toothEruptions": [],
    "recordedAt": "2024-01-01T02:00:00.000Z",
    "notes": null,
    "createdBy": "cxxxxxxxxxxxxxxxxxxxxxxxx",
    "createdAt": "2024-01-01T02:00:00.000Z",
    "updatedAt": "2024-01-01T02:00:00.000Z",
    "baby": { ... }
  }
]
```

---

### 6.2 创建健康记录

创建新的健康记录。根据 `type` 的不同，需要传递不同的字段，非对应类型的字段会被存为 `null`。

- **URL**: `POST /api/health`
- **认证**: 需要
- **限流**: 60 次/10分钟
- **CSRF**: 需要 Origin 校验

**请求体 (JSON)**:

| 字段 | 类型 | 必填 | 说明 |
|---|---|---|---|
| `babyId` | string | 是 | 婴儿 ID（CUID 格式） |
| `type` | string | 是 | 记录类型：`WEIGHT`, `HEIGHT`, `TEMPERATURE`, `MEDICATION`, `VACCINE`, `DIAPER`, `AD_VITAMIN`, `SLEEP`, `TOOTH_ERUPTION`, `CUSTOM` |
| `recordedAt` | string | 是 | 记录时间，ISO 8601 格式 |
| `notes` | string | 否 | 备注 |

**按类型的附加字段**:

| 类型 | 字段 | 类型 | 必填 | 说明 |
|---|---|---|---|---|
| `WEIGHT` | `weight` | number | 否 | 体重（kg） |
| `HEIGHT` | `height` | number | 否 | 身高（cm） |
| `TEMPERATURE` | `temperature` | number | 否 | 体温（℃） |
| `MEDICATION` | `medicationName` | string | 否 | 药品名称 |
| `MEDICATION` | `medicationDose` | string | 否 | 药品剂量 |
| `VACCINE` | `vaccineName` | string | 是 | 疫苗名称 |
| `VACCINE` | `vaccineManufacturer` | string | 否 | 疫苗生产商 |
| `VACCINE` | `vaccineDoseNumber` | number | 是 | 当前针次 |
| `VACCINE` | `vaccineTotalDoses` | number | 是 | 总针数 |
| `DIAPER` | `diaperType` | string | 否 | 尿布类型：`PEE`, `POOP`, `BOTH` |
| `DIAPER` | `diaperStatus` | string | 否 | 尿布状态 |
| `AD_VITAMIN` | `adGiven` | boolean | 否 | 是否给予 AD 维生素 |
| `SLEEP` | `sleepStartTime` | string | 否 | 睡眠开始时间，ISO 8601 格式 |
| `SLEEP` | `sleepEndTime` | string | 否 | ISO 8601；新增和更新时，醒来须晚于入睡且单次不超过 24 小时，否则返回 400；进行中可为 null |
| `SLEEP` | `sleepQuality` | string | 否 | 睡眠质量 |
| `TOOTH_ERUPTION` | `toothCodes` | string[] | 是 | 本次同时萌出的乳牙 FDI 编码，1-20 个且不可重复 |

乳牙编码使用 FDI 两位编号：上颌右侧 `51`-`55`、上颌左侧 `61`-`65`、下颌左侧 `71`-`75`、下颌右侧 `81`-`85`。同一次请求中的牙齿视为同时萌出；同一宝宝的同一牙位只能记录一次。

**成功响应** (`201`): 返回创建的记录（含 `baby` 关联对象）。

---

### 6.3 更新健康记录

更新健康记录（支持部分更新）。未提供的字段保持不变；更改 `type` 时，非对应类型的字段会自动清空。

- **URL**: `PUT /api/health/:id?babyId=ID`
- 结束计时时追加 `&expectOpen=true`。仅允许写入仍未结束的 `SLEEP`，状态不符返回 `409`，请刷新核对。普通历史编辑省略该参数。
- **认证**: 需要
- **限流**: 30 次/10分钟
- **CSRF**: 需要 Origin 校验

**路径参数**:

| 参数 | 类型 | 说明 |
|---|---|---|
| `id` | string | 健康记录 ID（CUID 格式） |

**请求体 (JSON)**（所有字段可选）:

| 字段 | 类型 | 说明 |
|---|---|---|
| `type` | string | 记录类型 |
| `recordedAt` | string | 记录时间 |
| `weight` | number | 体重 |
| `height` | number | 身高 |
| `temperature` | number | 体温 |
| `medicationName` | string | 药品名称 |
| `medicationDose` | string | 药品剂量 |
| `vaccineName` | string | 疫苗名称 |
| `vaccineManufacturer` | string | 疫苗生产商 |
| `vaccineDoseNumber` | number | 当前针次 |
| `vaccineTotalDoses` | number | 总针数 |
| `diaperType` | string | 尿布类型 |
| `diaperStatus` | string | 尿布状态 |
| `adGiven` | boolean | 是否给予 AD |
| `sleepStartTime` | string | 睡眠开始时间 |
| `sleepEndTime` | string | 睡眠结束时间 |
| `sleepQuality` | string | 睡眠质量 |
| `toothCodes` | string[] | 长牙记录的乳牙 FDI 编码；提交时会替换该记录的全部牙位 |
| `notes` | string | 备注 |

**成功响应** (`200`): 返回更新后的记录（含 `baby` 关联对象）。

---

### 6.4 删除健康记录

删除一条健康记录。

- **URL**: `DELETE /api/health/:id?babyId=ID`
- 取消计时时追加 `&expectOpen=true`，仅删除仍未结束的 `SLEEP`。建议同时传 `expectedOngoingStart`（原 `sleepStartTime` 的 UTC ISO 毫秒串）；单传该时间也会检查未结束状态。时间或状态不符返回 `409`，请刷新核对；时间格式错误或重复参数返回 `400`。普通历史删除省略这两个参数。
- **认证**: 需要
- **限流**: 20 次/15分钟
- **CSRF**: 需要 Origin 校验

**路径参数**:

| 参数 | 类型 | 说明 |
|---|---|---|
| `id` | string | 健康记录 ID（CUID 格式） |

**成功响应** (`200`):

```json
{
  "success": true
}
```

---

## 7. 备忘录

### 7.1 获取备忘录列表

获取指定婴儿的所有备忘录，按备忘时间升序排列。支持按完成状态和日期范围筛选。

- **URL**: `GET /api/memo`
- **认证**: 需要
- **限流**: 180 次/60秒

**查询参数**:

| 参数 | 类型 | 必填 | 说明 |
|---|---|---|---|
| `babyId` | string | 否 | 婴儿 ID（CUID 格式），筛选指定婴儿的备忘录 |
| `completed` | string | 否 | 完成状态筛选：`true` 仅已完成，`false` 仅未完成，不传则返回全部 |
| `date` | string | 否 | 中心日期，格式 `YYYY-MM-DD`（北京时间），配合 `rangeDays` 筛选日期范围内的备忘 |
| `rangeDays` | number | 否 | 日期范围天数（1-365），默认 `7`。返回 `[date - rangeDays, date + rangeDays]` 范围内的备忘。需配合 `date` 使用 |

**筛选组合示例**:

```
# 获取某个宝宝所有未完成的备忘
GET /api/memo?babyId=cxxx&completed=false

# 获取 2024-02-01 前后 7 天内未完成的备忘
GET /api/memo?babyId=cxxx&completed=false&date=2024-02-01

# 获取 2024-02-01 前后 14 天内的所有备忘（含已完成）
GET /api/memo?babyId=cxxx&date=2024-02-01&rangeDays=14
```

**成功响应** (`200`):

```json
[
  {
    "id": "cxxxxxxxxxxxxxxxxxxxxxxxx",
    "babyId": "cxxxxxxxxxxxxxxxxxxxxxxxx",
    "title": "接种第二针乙肝疫苗",
    "content": "社区卫生服务中心，需要带接种本",
    "scheduledAt": "2024-02-01T09:00:00.000Z",
    "completed": false,
    "completedAt": null,
    "createdAt": "2024-01-15T02:00:00.000Z",
    "updatedAt": "2024-01-15T02:00:00.000Z",
    "createdBy": "cxxxxxxxxxxxxxxxxxxxxxxxx"
  }
]
```

---

### 7.2 创建备忘录

创建新的备忘录。

- **URL**: `POST /api/memo`
- **认证**: 需要
- **限流**: 60 次/10分钟
- **CSRF**: 需要 Origin 校验

**请求体 (JSON)**:

| 字段 | 类型 | 必填 | 说明 |
|---|---|---|---|
| `babyId` | string | 是 | 婴儿 ID（CUID 格式） |
| `title` | string | 是 | 备忘标题，1-100 个字符 |
| `content` | string | 否 | 备忘详细内容，最长 500 个字符 |
| `scheduledAt` | string | 是 | 备忘时间（计划执行时间），ISO 8601 格式，允许未来 5 年内 |

**成功响应** (`201`):

```json
{
  "id": "cxxxxxxxxxxxxxxxxxxxxxxxx",
  "babyId": "cxxxxxxxxxxxxxxxxxxxxxxxx",
  "title": "接种第二针乙肝疫苗",
  "content": "社区卫生服务中心，需要带接种本",
  "scheduledAt": "2024-02-01T09:00:00.000Z",
  "completed": false,
  "completedAt": null,
  "createdAt": "2024-01-15T02:00:00.000Z",
  "updatedAt": "2024-01-15T02:00:00.000Z",
  "createdBy": "cxxxxxxxxxxxxxxxxxxxxxxxx"
}
```

**可能的错误**:
- `400` - 缺少必要字段 / 标题为空 / 时间格式无效 / 时间超出合理范围
- `404` - 婴儿不存在

---

### 7.3 更新备忘录

更新备忘录（支持部分更新）。可用于修改标题、内容、时间，或标记完成/取消完成。

- **URL**: `PUT /api/memo/:id?babyId=ID`
- **认证**: 需要
- **限流**: 30 次/10分钟
- **CSRF**: 需要 Origin 校验

**路径参数**:

| 参数 | 类型 | 说明 |
|---|---|---|
| `id` | string | 备忘录 ID（CUID 格式） |

**请求体 (JSON)**（所有字段可选）:

| 字段 | 类型 | 说明 |
|---|---|---|
| `title` | string | 备忘标题，1-100 个字符 |
| `content` | string \| null | 备忘内容，传 `null` 或空字符串可清空 |
| `scheduledAt` | string | 备忘时间，ISO 8601 格式 |
| `completed` | boolean | 是否已完成。设为 `true` 时自动记录 `completedAt`；设为 `false` 时清空 `completedAt` |

**成功响应** (`200`):

```json
{
  "id": "cxxxxxxxxxxxxxxxxxxxxxxxx",
  "babyId": "cxxxxxxxxxxxxxxxxxxxxxxxx",
  "title": "接种第二针乙肝疫苗",
  "content": "已完成",
  "scheduledAt": "2024-02-01T09:00:00.000Z",
  "completed": true,
  "completedAt": "2024-02-01T10:30:00.000Z",
  "createdAt": "2024-01-15T02:00:00.000Z",
  "updatedAt": "2024-02-01T10:30:00.000Z",
  "createdBy": "cxxxxxxxxxxxxxxxxxxxxxxxx"
}
```

**可能的错误**:
- `400` - 标题为空 / 时间格式无效
- `404` - 备忘不存在

---

### 7.4 删除备忘录

删除一条备忘录。

- **URL**: `DELETE /api/memo/:id?babyId=ID`
- **认证**: 需要
- **限流**: 20 次/15分钟
- **CSRF**: 需要 Origin 校验

**路径参数**:

| 参数 | 类型 | 说明 |
|---|---|---|
| `id` | string | 备忘录 ID（CUID 格式） |

**成功响应** (`200`):

```json
{
  "success": true
}
```

---

## 8. 统计数据

`/api/stats/day` 增加 `bottleCount`（含母乳瓶喂及配方奶）、`measuredBottleCount`（填写了正数奶量的次数）、`milkMl`（仅合计正数，缺量为 null）和 `nightFeedingCount`（北京 22:00 至次日 06:00 前的奶类记录）。`lastDays` 和 `todayStats` 同样增加 `measuredBottleCount`。原有自然日睡眠字段与历史总计保持兼容。

多日 `/api/stats` 的 `summary`、`/api/age-guide` 的 `recent`、`/api/visit-summary` 的 `metrics` 使用相同口径。以下是记录统计，不是实际摄入或诊断：

| 字段 | 分母和缺失处理 |
| --- | --- |
| `feedingCount`, `feedingDays`, `averageFeedingCount` | 所有喂养含辅食，按有喂养记录日平均 |
| `milkMl`, `bottleCount`, `measuredBottleCount`, `bottleDays`, `averageBottleMl` | 仅瓶喂正量，按有量日平均，无量时合计及平均均为 null；亲喂不换算 |
| `milkDays`, `nightDays`, `nightCount`, `averageNightCount` | 分别为有奶日、有夜奶日、夜奶次数、按有奶日平均；只有辅食时历史 `nightCount` 可为 0，平均为 null |
| `nursingDays`, `nursingCount`, `leftMinutes`, `rightMinutes`, `breastBottleCount`, `formulaCount`, `solidDays`, `solidMeals` | 分别记录亲喂、母乳瓶喂、配方奶和辅食；无亲喂次数为 null |
| `diaperDays`, `peeCount`, `poopCount`, `adDays`, `vitaminDDays`, `temperatureDays`, `latestTemperature` | 有记录的日数或次数，AD 和 D 独立；最新体温含日期，没有为 null |
| `averageIntervalMinutes`, `maxIntervalMinutes` | 仅所选区间相邻喂养记录间隔，取整后大于 0 且小于 720 分钟，无样本为 null |
| `recordedSleepDays`, `nightOnlyDays`, `napOnlyDays`, `pairedDays`, `pairedAverageMinutes`, `sleepText` | 醒来日口径；至少 3 个已结束且同时记录夜睡与小睡的日期才给出配对均值。旧 `sleepDays`、`sleepMinutes` 仅表示已结束且有记录的日数和均值，不证明全天记录完整 |
| `napCount`, `napMinutes`, `nightMinutes`, `ongoingSleep` | 已结束睡段与进行中状态分开，`sleepCycleTrend` 可含 `isDaytimeOngoing`、`finishedNaps` |

`/api/stats` 另返回 `comparison`：`recent`、`previous` 分别含 `start`/`end`，以所选截止日与昨天较早者为准，比较连续两个 7 日窗口，可能早于查询起点。`feeding`、`bottle`、`night`、`sleep` 各有 `recentDays`、`previousDays`、`change`（日均记录差，单位分别为次、ml、次、分钟；两段各至少 4 个对应样本日，否则 null）。这些门槛仅用于避免小样本误读，不是医学判断标准。

### 8.1 获取多日统计数据

获取指定婴儿在一段时间内的综合统计数据，包含每日汇总、趋势数据、喂养热力图等。

- **URL**: `GET /api/stats`
- **认证**: 需要
- **限流**: 120 次/60秒

**查询参数**:

| 参数 | 类型 | 必填 | 说明 |
|---|---|---|---|
| `babyId` | string | 是 | 婴儿 ID（CUID 格式） |
| `days` | number | 否 | 统计天数，1-365，默认 `7`，从今天向前回溯 |
| `startDate` | string | 否 | 自定义范围开始日期 `YYYY-MM-DD`（北京时间），必须与 `endDate` 同时提供 |
| `endDate` | string | 否 | 自定义范围结束日期 `YYYY-MM-DD`，不能晚于今天 |
| `includeHistory` | string | 否 | `true`（默认）或 `false`。设为 `false` 时跳过并省略全量历史字段（`weightTrend`、`heightTrend`、`vaccineRecords`、`toothEruptionRecords`、`memoRecords`），大幅减少单日/区间统计的响应体积 |

`startDate`/`endDate` 同时提供时优先于 `days`；只给其中一个、格式不对、开始晚于结束或范围超过 365 天都会返回 `400`。

**成功响应** (`200`):

```json
{
  "baby": {
    "id": "cxxxxxxxxxxxxxxxxxxxxxxxx",
    "name": "宝宝",
    "birthDate": "2024-01-01T00:00:00.000Z",
    "gender": "MALE",
    "createdAt": "...",
    "updatedAt": "...",
    "createdBy": "..."
  },
  "todayStats": {
    "date": "2024-01-07",
    "breastFeedingCount": 3,
    "totalBreastDuration": 45,
    "leftBreastDuration": 25,
    "rightBreastDuration": 20,
    "breastBottleCount": 1,
    "totalBreastMilkAmount": 120,
    "formulaCount": 2,
    "totalFormulaAmount": 180,
    "solidFoodCount": 1,
    "adGiven": true,
    "vitaminDGiven": false,
    "peeCount": 5,
    "poopCount": 2,
    "nightFeedingCount": 1,
    "sleepDurationMinutes": 480,
    "sleepCount": 3,
    "daytimeSleepMinutes": 120,
    "nightSleepMinutes": 360,
    "nightSleepBeforeMidnightMinutes": 90,
    "nightSleepAfterMidnightMinutes": 270,
    "weight": 5.5,
    "height": 55,
    "temperature": 36.5
  },
  "lastDays": [
    { "date": "2024-01-01", "breastFeedingCount": 0, "...": "..." },
    { "date": "2024-01-02", "...": "..." }
  ],
  "totalStats": {
    "totalFeedings": 42,
    "totalFormulaAmount": 1260,
    "totalBreastDuration": 315,
    "totalBreastMilkAmount": 840
  },
  "weightTrend": [
    { "date": "2024-01-01", "recordedAt": "2024-01-01T02:00:00.000Z", "weight": 3.5 }
  ],
  "heightTrend": [
    { "date": "2024-01-01", "recordedAt": "2024-01-01T02:00:00.000Z", "height": 50 }
  ],
  "vaccineRecords": [
    {
      "id": "cxxxxxxxxxxxxxxxxxxxxxxxx",
      "vaccineName": "乙肝疫苗",
      "vaccineManufacturer": null,
      "date": "2024-01-05",
      "recordedAt": "2024-01-05T02:00:00.000Z",
      "notes": null,
      "vaccineDoseNumber": 1,
      "vaccineTotalDoses": 3
    }
  ],
  "toothEruptionRecords": [
    {
      "id": "cxxxxxxxxxxxxxxxxxxxxxxxx",
      "date": "2024-01-06",
      "recordedAt": "2024-01-06T02:00:00.000Z",
      "createdAt": "2024-01-06T02:00:00.000Z",
      "notes": null,
      "toothEruptions": ["LOWER_CENTRAL_LEFT"]
    }
  ],
  "medicationRecords": [
    {
      "id": "cxxxxxxxxxxxxxxxxxxxxxxxx",
      "medicationName": "维生素D",
      "medicationDose": "400IU",
      "date": "2024-01-06",
      "recordedAt": "2024-01-06T02:00:00.000Z",
      "notes": null
    }
  ],
  "memoRecords": [
    {
      "id": "cxxxxxxxxxxxxxxxxxxxxxxxx",
      "title": "体检",
      "content": null,
      "scheduledAt": "2024-01-10T01:00:00.000Z",
      "completed": false,
      "completedAt": null
    }
  ],
  "feedingIntervals": [120, 150, 180, 90],
  "feedingHeatmap": [
    { "date": "2024-01-07", "hour": 8, "count": 1 },
    { "date": "2024-01-07", "hour": 12, "count": 2 }
  ],
  "nightSleepTrend": [
    {
      "nightDate": "2024-01-06",
      "nextDate": "2024-01-07",
      "bedtime": "2024-01-06T12:30:00.000Z",
      "wakeTime": "2024-01-06T22:45:00.000Z",
      "bedtimeOffsetMinutes": 150,
      "wakeOffsetMinutes": 765,
      "totalMinutes": 615,
      "beforeMidnightMinutes": 210,
      "afterMidnightMinutes": 405,
      "daySplits": [
        { "date": "2024-01-06", "minutes": 210 },
        { "date": "2024-01-07", "minutes": 405 }
      ],
      "segmentCount": 2,
      "wakeGapMinutes": 30,
      "crossesMidnight": true,
      "isOngoing": false,
      "segments": [
        {
          "id": "cxxxxxxxxxxxxxxxxxxxxxxxx",
          "startTime": "2024-01-06T12:30:00.000Z",
          "endTime": "2024-01-06T17:30:00.000Z",
          "durationMinutes": 300,
          "beforeMidnightMinutes": 210,
          "afterMidnightMinutes": 90,
          "crossesMidnight": true,
          "quality": "GOOD",
          "notes": null
        }
      ]
    }
  ],
  "sleepCycleTrend": [
    {
      "date": "2024-01-07",
      "nightDate": "2024-01-06",
      "daytimeMinutes": 120,
      "daytimeCount": 2,
      "nightMinutes": 615,
      "nightSegmentCount": 2,
      "totalMinutes": 735,
      "sleepCount": 4,
      "nightBedtime": "2024-01-06T12:30:00.000Z",
      "nightWakeTime": "2024-01-06T22:45:00.000Z",
      "nightCrossesMidnight": true,
      "isNightOngoing": false,
      "isIncomplete": false
    }
  ],
  "babyBirthDate": "2024-01-01",
  "babyGender": "MALE"
}
```

**字段说明**:

| 字段 | 说明 |
|---|---|
| `todayStats` | 今天（北京时间）那一行；当自定义范围不含今天时退回范围最后一天的行（字段名为历史兼容） |
| `lastDays` | 范围内每天的统计数据，按日期升序；即使当天没有任何记录也会返回一行零值 |
| `totalStats` | 整个查询范围内的汇总统计 |
| `weightTrend` | 所有历史体重记录（不限于查询范围），按时间升序 |
| `heightTrend` | 所有历史身高记录（不限于查询范围），按时间升序 |
| `vaccineRecords` | 所有历史疫苗记录（不限于查询范围），按时间降序 |
| `toothEruptionRecords` | 所有历史长牙记录，按萌出时间升序 |
| `medicationRecords` | 查询范围内的用药记录 |
| `memoRecords` | 该宝宝的全部备忘，按计划时间降序 |
| `feedingIntervals` | 连续喂养之间的间隔分钟数（按喂养时间升序计算，排除 > 720 分钟的间隔） |
| `feedingHeatmap` | 按日期和小时（0-23，北京时间）聚合的喂养次数 |
| `babyBirthDate` / `babyGender` | 出生日期（`YYYY-MM-DD`）与性别（`MALE` / `FEMALE` / `null`） |
| `lastDays[].daytimeSleepMinutes` | 该自然日的白天小睡分钟数 |
| `lastDays[].nightSleepMinutes` | 该自然日的夜间睡眠分钟数（= 24:00 前 + 00:00 后） |
| `lastDays[].nightSleepBeforeMidnightMinutes` | 夜间睡眠中落在当天 24:00 前的分钟数 |
| `lastDays[].nightSleepAfterMidnightMinutes` | 夜间睡眠中承接前夜、落在当天 00:00 后的分钟数 |
| `nightSleepTrend` | 按入睡夜晚聚合的完整夜睡列表（含跨日拆解与分段明细） |
| `sleepCycleTrend` | 按醒来日聚合的睡眠，与统计页「每日睡眠趋势」同源，见下方说明 |

`nightSleepTrend` 的 `nightDate` 是入睡当晚，`nextDate` 是次日；`bedtimeOffsetMinutes` / `wakeOffsetMinutes` 是相对 `nightDate` 18:00 的分钟偏移，用于画跨午夜时间轴和求平均入睡/醒来时刻。跨午夜记录会在 `daySplits` 中分别给出两天的分钟数，`wakeGapMinutes` 是同一晚分段之间的清醒间隙，`isOngoing` 表示仍在睡眠中（不计入平均值）。

`sleepCycleTrend` 按**醒来日**聚合：每一行 = 前一晚的整段夜睡（跨午夜不拆开）+ 当天白天小睡，所以早上醒来后当天立刻有完整数字，不会出现「今天空着、明天多出一截」。

| 字段 | 说明 |
|---|---|
| `date` | 醒来日（`YYYY-MM-DD`） |
| `nightDate` | 这一行对应夜晚的入睡日；当天没有夜睡时为 `null` |
| `nightMinutes` / `nightSegmentCount` | 昨夜整段时长与分段数（夜醒会分成多段） |
| `nightBedtime` / `nightWakeTime` | 昨夜入睡与最后醒来的时间（ISO，没有记录时为 `null`） |
| `nightCrossesMidnight` | 夜睡是否跨过 00:00 |
| `daytimeMinutes` / `daytimeCount` | 当天白天小睡时长与次数 |
| `totalMinutes` / `sleepCount` | 合计时长与段数（夜睡分段 + 小睡） |
| `isNightOngoing` | 当晚仍在睡；这一晚要等醒来才归属到下一个醒来日 |
| `isIncomplete` | 今天仍在累计（或夜睡未结束），界面按半透明处理，且不计入日均 |

清晨 06:00–07:00 之间开始、距当晚最后醒来不超过 90 分钟的续睡（回笼觉）仍计入同一晚夜睡，不会被拆成白天小睡。

两套口径并不矛盾：`lastDays` 是自然日口径（`daytimeSleepMinutes + nightSleepMinutes = sleepDurationMinutes`），用于逐日对账；`sleepCycleTrend` 用于回答「昨晚睡得怎么样」。同一个 24 小时里，自然日会把跨午夜的睡眠在 00:00 切开，醒来日则把它整段归到醒来的那天。

---

### 8.2 获取单日统计数据

获取指定婴儿某一天的喂养、营养补充、大小便、睡眠和测量值汇总。

- **URL**: `GET /api/stats/day`
- **认证**: 需要
- **限流**: 120 次/60秒

**查询参数**:

| 参数 | 类型 | 必填 | 说明 |
|---|---|---|---|
| `babyId` | string | 是 | 婴儿 ID（CUID 格式） |
| `date` | string | 是 | 日期，格式 `YYYY-MM-DD`（北京时间） |
| `include` | string | 否 | 可选逗号分隔的按需投影字段，支持：`feeding`（当天喂养明细）、`health`（当天健康记录，含 `toothEruptions` 与跨午夜进行中睡眠）、`sleepSegments`（与 `/api/sleep-summary` 一致的自然日合并睡眠分段，过滤超过 24 小时的异常记录）、`sleepCycle`（与首页/统计页同口径的醒来日 `{ cycle, night, activeOngoingSleep }`）、`growth`（最新一条体重与身高 `{ latestWeight, latestHeight }`）、`memo`（该日期前后 1 天内未完成备忘）。不传时仅返回基础汇总字段 |

**成功响应** (`200`):

```json
{
  "date": "2024-01-07",
  "breastFeedingCount": 3,
  "totalBreastDuration": 45,
  "breastBottleCount": 1,
  "totalBreastMilkAmount": 120,
  "formulaCount": 2,
  "totalFormulaAmount": 180,
  "solidFoodCount": 1,
  "adGiven": true,
  "vitaminDGiven": false,
  "peeCount": 5,
  "poopCount": 2,
  "sleepDurationMinutes": 480,
  "sleepCount": 3,
  "weight": 5.5,
  "height": 55,
  "temperature": 36.5
}
```

**字段说明**:

| 字段 | 说明 |
|---|---|
| `totalBreastDuration` | 当天亲喂总分钟数（左侧 + 右侧） |
| `solidFoodCount` | 当天辅食记录条数（不返回食物名称和分量，明细请查 `/api/feeding`） |
| `adGiven` / `vitaminDGiven` | 当天是否有对应的补充记录 |
| `peeCount` / `poopCount` | 当天尿布次数；`BOTH` 会同时计入两者 |
| `sleepDurationMinutes` | 当天自然日（00:00）累计睡眠分钟数，跨午夜记录按 00:00 拆分 |
| `sleepCount` | 当天计入的睡眠段数（重叠或重复记录先合并再计数） |
| `weight` / `height` / `temperature` | 当天最后一条对应测量值；没有记录时为 `null` 或缺省 |

只统计已完成的睡眠。未结束的睡眠不会计入 `sleepDurationMinutes`，可用 `GET /api/health?babyId=ID&type=SLEEP&date=TODAY` 找到并补上醒来时间。需要逐段明细时用 [8.3 单日睡眠摘要](#83-获取单日睡眠摘要)。

---

### 8.3 获取单日睡眠摘要

获取指定婴儿某一天的睡眠摘要。跨天的睡眠记录会按北京时间自然日边界（00:00）拆分，只返回属于该天的片段及聚合时长；重叠、重复或首尾相接的记录先合并再计时。

只统计同时有入睡和醒来时间的已完成记录。未结束的睡眠不会出现在 `segments` 中，也不贡献时长。

- **URL**: `GET /api/sleep-summary`
- **认证**: 需要
- **限流**: 120 次/60秒

**查询参数**:

| 参数 | 类型 | 必填 | 说明 |
|---|---|---|---|
| `babyId` | string | 是 | 婴儿 ID（CUID 格式） |
| `date` | string | 是 | 日期，格式 `YYYY-MM-DD`（北京时间） |
| `include` | string | 否 | 可选逗号分隔的按需投影字段，支持：`feeding`（当天喂养明细）、`health`（当天健康记录，含 `toothEruptions` 与跨午夜进行中睡眠）、`sleepSegments`（与 `/api/sleep-summary` 一致的自然日合并睡眠分段，过滤超过 24 小时的异常记录）、`sleepCycle`（与首页/统计页同口径的醒来日 `{ cycle, night, activeOngoingSleep }`）、`growth`（最新一条体重与身高 `{ latestWeight, latestHeight }`）、`memo`（该日期前后 1 天内未完成备忘）。不传时仅返回基础汇总字段 |

**成功响应** (`200`):

```json
{
  "date": "2024-01-12",
  "totalMinutes": 510,
  "count": 2,
  "segments": [
    {
      "id": "cxxxxxxxxxxxxxxxxxxxxxxxx",
      "sleepStart": "2024-01-11T14:00:00.000Z",
      "sleepEnd": "2024-01-11T22:00:00.000Z",
      "segmentStart": "2024-01-11T16:00:00.000Z",
      "segmentEnd": "2024-01-11T22:00:00.000Z",
      "segmentMinutes": 360,
      "quality": "GOOD",
      "note": "睡得很好",
      "isFullRecord": false
    },
    {
      "id": "cyyyyyyyyyyyyyyyyyyyyyyyy",
      "sleepStart": "2024-01-12T12:00:00.000Z",
      "sleepEnd": "2024-01-12T14:00:00.000Z",
      "segmentStart": "2024-01-12T12:00:00.000Z",
      "segmentEnd": "2024-01-12T14:00:00.000Z",
      "segmentMinutes": 120,
      "quality": null,
      "note": null,
      "isFullRecord": true
    }
  ]
}
```

**字段说明**:

| 字段 | 说明 |
|---|---|
| `date` | 查询的日期 |
| `totalMinutes` | 当天所有睡眠片段的总时长（分钟） |
| `count` | 合并后（含首尾相接）的睡眠段数；跨天记录在 00:00 两侧各计一段 |
| `segments[].sleepStart` | 合并后这段睡眠的完整入睡时间（UTC） |
| `segments[].sleepEnd` | 合并后这段睡眠的完整醒来时间（UTC） |
| `segments[].segmentStart` | 属于当天的片段起始时间（UTC） |
| `segments[].segmentEnd` | 属于当天的片段结束时间（UTC） |
| `segments[].segmentMinutes` | 片段时长（分钟） |
| `segments[].quality` | 睡眠质量（原始记录值） |
| `segments[].note` | 备注（原始记录值） |
| `segments[].isFullRecord` | `true` 表示整段睡眠完全在当天内（非跨天），`false` 表示跨天已裁剪 |

---

## 9. 时间轴

### 9.1 获取时间轴有效日期

获取指定婴儿有喂养或健康记录的所有日期列表（用于时间轴导航）。

- **URL**: `GET /api/timeline-dates`
- **认证**: 需要
- **限流**: 180 次/60秒

**查询参数**:

| 参数 | 类型 | 必填 | 说明 |
|---|---|---|---|
| `babyId` | string | 是 | 婴儿 ID（CUID 格式） |

**成功响应** (`200`):

```json
["2024-01-01", "2024-01-02", "2024-01-05", "2024-01-07"]
```

返回一个字符串数组，每个元素为 `YYYY-MM-DD` 格式的日期（北京时间）。

---

## 10. 站点设置（公开）

### 10.1 查询注册状态

查询当前站点是否允许新用户注册。

- **URL**: `GET /api/site/registration-status`
- **认证**: 不需要（公开接口）

**成功响应** (`200`):

```json
{
  "allowRegistration": true
}
```

---

## 11. 管理员接口

以下接口仅限 `ADMIN` 角色的用户访问。

### 11.1 检查管理员身份

检查当前用户是否为管理员。

- **URL**: `GET /api/admin/check`
- **认证**: 需要

**成功响应** (`200`):

```json
{
  "isAdmin": true
}
```

---

### 11.2 获取站点设置

获取站点设置信息。

- **URL**: `GET /api/admin/settings`
- **认证**: 需要（仅 ADMIN）

**成功响应** (`200`):

```json
{
  "allowRegistration": true
}
```

---

### 11.3 更新站点设置

更新站点设置。

- **URL**: `PUT /api/admin/settings`
- **认证**: 需要（仅 ADMIN）
- **CSRF**: 需要 Origin 校验

**请求体 (JSON)**:

| 字段 | 类型 | 必填 | 说明 |
|---|---|---|---|
| `allowRegistration` | boolean | 否 | 是否允许新用户注册 |

**成功响应** (`200`):

```json
{
  "success": true
}
```

---

### 11.4 获取用户列表

获取所有用户列表（含关联数据统计）。

- **URL**: `GET /api/admin/users`
- **认证**: 需要（仅 ADMIN）

**成功响应** (`200`):

```json
[
  {
    "id": "cxxxxxxxxxxxxxxxxxxxxxxxx",
    "email": "user@example.com",
    "name": "用户名",
    "role": "USER",
    "createdAt": "2024-01-01T00:00:00.000Z",
    "_count": {
      "babies": 2,
      "feedingRecords": 150,
      "healthRecords": 80
    }
  }
]
```

---

### 11.5 删除用户

删除指定用户及其所有关联数据。管理员不能删除自己。

- **URL**: `DELETE /api/admin/users`
- **认证**: 需要（仅 ADMIN）
- **CSRF**: 需要 Origin 校验

**请求体 (JSON)**:

| 字段 | 类型 | 必填 | 说明 |
|---|---|---|---|
| `userId` | string | 是 | 要删除的用户 ID（CUID 格式） |

**成功响应** (`200`):

```json
{
  "success": true
}
```

---

### 11.6 修改用户角色

修改指定用户的角色。管理员不能修改自己的角色。

- **URL**: `PUT /api/admin/users`
- **认证**: 需要（仅 ADMIN）
- **CSRF**: 需要 Origin 校验

**请求体 (JSON)**:

| 字段 | 类型 | 必填 | 说明 |
|---|---|---|---|
| `userId` | string | 是 | 用户 ID（CUID 格式） |
| `role` | string | 是 | 目标角色：`USER` 或 `ADMIN` |

**成功响应** (`200`):

```json
{
  "id": "cxxxxxxxxxxxxxxxxxxxxxxxx",
  "role": "ADMIN"
}
```

---

### 11.7 注册邀请码

站点关闭公开注册时，管理员可以生成一次性注册邀请码，把注册链接发给家人。

| 方法 | 路径 | 说明 |
|---|---|---|
| GET | `/api/admin/invite` | 列出全部注册邀请码（含 `code`、`createdBy`、`createdAt`、`usedBy`、`usedAt`） |
| POST | `/api/admin/invite` | 生成新邀请码，返回 `201` 与 `code`、完整注册链接 `url`（`/register?code=...`） |
| DELETE | `/api/admin/invite/:code` | 删除邀请码 |

以上接口都需要管理员身份并通过 Origin 校验；注册时提交 `code` 即可在关闭注册的情况下建号。

---

## 12. 提醒系统

### 12.1 获取提醒规则列表

获取当前用户的所有提醒规则。

- **URL**: `GET /api/reminders`
- **认证**: 需要
- **限流**: 60 次/60秒

**查询参数**:

| 参数 | 类型 | 必填 | 说明 |
|---|---|---|---|
| `babyId` | string | 否 | 筛选指定婴儿的规则 |
| `enabled` | string | 否 | `true` 仅启用的，`false` 仅禁用的 |

**成功响应** (`200`):

```json
[
  {
    "id": "cxxxxxxxxxxxxxxxxxxxxxxxx",
    "name": "喂养间隔提醒",
    "babyId": "cxxxxxxxxxxxxxxxxxxxxxxxx",
    "babyName": "宝宝",
    "enabled": true,
    "triggerType": "interval",
    "triggerConfig": {
      "sourceType": "feeding",
      "intervalMinutes": 180,
      "filterCondition": { "type": ["FORMULA", "BREAST_MILK"] }
    },
    "activeSchedule": {
      "windows": [{ "start": "06:00", "end": "23:00" }]
    },
    "advanceMinutes": 10,
    "notifyTitle": "该喂{{babyName}}了",
    "notifyBody": "距离上次喂养已经超过3小时",
    "lastFiredAt": "2026-05-26T10:00:00.000Z",
    "createdAt": "2026-05-25T12:00:00.000Z"
  }
]
```

---

### 12.2 创建提醒规则

创建新的提醒规则。每个用户最多 50 条规则。

- **URL**: `POST /api/reminders`
- **认证**: 需要
- **限流**: 20 次/10分钟
- **CSRF**: 需要 Origin 校验

**请求体 (JSON)**:

| 字段 | 类型 | 必填 | 说明 |
|---|---|---|---|
| `name` | string | 是 | 规则名称，最长 100 字符 |
| `babyId` | string | 是 | 婴儿 ID（CUID 格式） |
| `triggerType` | string | 是 | 触发器类型：`interval`, `cron`, `event_window` |
| `triggerConfig` | object | 是 | 触发器配置（按类型不同，见下方） |
| `activeSchedule` | object \| null | 否 | 活跃时段配置，null=全天候 |
| `advanceMinutes` | number | 否 | 提前触发分钟数，0-60，默认 0 |
| `notifyTitle` | string | 是 | 通知标题（支持 `{{babyName}}` `{{elapsed}}` `{{ruleName}}` `{{now}}` 变量） |
| `notifyBody` | string | 否 | 通知正文（支持同上变量） |
| `startsAt` | string | 否 | 生效时间，ISO 8601 格式 |
| `expiresAt` | string | 否 | 失效时间，ISO 8601 格式 |

**triggerConfig 按类型**:

**interval（间隔监控）**:
```json
{
  "sourceType": "feeding",
  "intervalMinutes": 180,
  "filterCondition": { "type": ["FORMULA", "BREAST_MILK", "BREAST_MILK_BOTTLE"] }
}
```

**cron（定时循环）**:
```json
{
  "cronExpr": "0 11 * * *"
}
```

**event_window（事件窗口）**:
```json
{
  "anchorTime": "2026-05-26T10:00:00+08:00",
  "windowHours": 48,
  "repeatIntervalMinutes": 480
}
```

**activeSchedule 格式**:
```json
{
  "windows": [{ "start": "06:00", "end": "23:00" }],
  "weekdays": [1, 2, 3, 4, 5, 6, 7]
}
```

**成功响应** (`201`): 返回创建的完整规则对象。

---

### 12.3 更新提醒规则

更新提醒规则（支持部分更新）。规则名称和通知标题不能为空。只有创建者可将手动规则移至其他宝宝，两边均需 `EDITOR` 或更高权限。有执行历史时返回 `409`，避免把原家庭的日志带到新家庭。

- **URL**: `PUT /api/reminders/:id`
- **认证**: 需要
- **限流**: 30 次/10分钟
- **CSRF**: 需要 Origin 校验

**路径参数**:

| 参数 | 类型 | 说明 |
|---|---|---|
| `id` | string | 规则 ID（CUID 格式） |

**请求体 (JSON)**（所有字段可选）:

| 字段 | 类型 | 说明 |
|---|---|---|
| `name` | string | 规则名称 |
| `enabled` | boolean | 启用/禁用 |
| `triggerConfig` | object | 触发器配置 |
| `activeSchedule` | object \| null | 活跃时段 |
| `advanceMinutes` | number | 提前触发分钟数 |
| `notifyTitle` | string | 通知标题 |
| `notifyBody` | string \| null | 通知正文 |
| `startsAt` | string \| null | 生效时间 |
| `expiresAt` | string \| null | 失效时间 |

**成功响应** (`200`): 返回更新后的规则对象。

---

### 12.4 删除提醒规则

删除一条提醒规则。

- **URL**: `DELETE /api/reminders/:id`
- **认证**: 需要
- **限流**: 20 次/15分钟
- **CSRF**: 需要 Origin 校验

**路径参数**:

| 参数 | 类型 | 说明 |
|---|---|---|
| `id` | string | 规则 ID（CUID 格式） |

**成功响应** (`200`):

```json
{ "success": true }
```

---

### 12.5 获取执行日志

从数据库读取当前有权查看的宝宝的执行日志。退出共享后，即使曾经创建规则也无法读取其日志。

- **URL**: `GET /api/reminders/logs`
- **认证**: 需要
- **限流**: 60 次/60秒

**查询参数**:

| 参数 | 类型 | 必填 | 说明 |
|---|---|---|---|
| `ruleId` | string | 否 | 筛选指定规则的日志 |
| `limit` | number | 否 | 返回条数，默认 50，最大 100 |
| `offset` | number | 否 | 分页偏移量，默认 0 |

**成功响应** (`200`):

```json
{
  "logs": [
    {
      "id": "a1b2c3d4",
      "timestamp": 1716700000000,
      "source": "reminder",
      "userId": "cxxxxxxxxxxxxxxxxxxxxxxxx",
      "groupKey": "cxxxxxxxxxxxxxxxxxxxxxxxx",
      "groupLabel": "喂养间隔提醒",
      "status": "success",
      "summary": "喂养间隔提醒 · 该喂宝宝了",
      "meta": {
        "ruleId": "cxxxxxxxxxxxxxxxxxxxxxxxx",
        "triggerType": "interval",
        "babyId": "cxxxxxxxxxxxxxxxxxxxxxxxx",
        "babyName": "宝宝",
        "title": "该喂宝宝了",
        "body": "距离上次喂养已经3小时12分钟",
        "webhookDelivered": true,
        "context": { "elapsedMinutes": 192 }
      }
    }
  ],
  "total": 5,
  "offset": 0,
  "limit": 50
}
```

---

### 12.6 清理执行日志

手动归档提醒执行日志，需要相应宝宝的 `EDITOR` 或更高权限。

- **URL**: `DELETE /api/reminders/logs`
- **认证**: 需要
- **限流**: 10 次/10分钟
- **CSRF**: 需要 Origin 校验

**查询参数**:

| 参数 | 类型 | 必填 | 说明 |
|---|---|---|---|
| `ruleId` | string | 否 | 指定规则时清理其全部日志，不传时只清理本人创建的可编辑规则的日志 |

**成功响应** (`200`):

```json
{ "success": true, "deleted": 5 }
```

---

## 13. 家庭共享（成员与邀请）

一个宝宝可以共享给多位家庭成员。角色分三级：`OWNER`（所有者，可管理成员与邀请码、删除宝宝）、`EDITOR`（可记录）、`VIEWER`（只读）。权限在服务端校验，界面隐藏按钮不构成权限。

### 13.1 获取成员与邀请码

- **URL**: `GET /api/babies/:id/members`
- **认证**: 需要

返回 `babyId`、当前用户的 `role`、`canManage`（仅所有者可管理邀请码）、`members[]`（`userId`、`name`、`email`、`role`、`relationLabel`、`createdAt`、`isMe`）；所有者还会拿到 `invites[]`（`code`、`role`、`expiresAt`、`maxUses`、`usedCount`）。

### 13.2 修改成员角色或称谓

- **URL**: `PATCH /api/babies/:id/members/:userId`
- **认证**: 需要（`OWNER`）
- **请求体**: `{ "role": "EDITOR", "relationLabel": "外婆" }`，两个字段都可选

把最后一位所有者降级会返回 `409`（`至少需要保留一位所有者`）。所有者降级时撤销其为该宝宝签发的邀请。

### 13.3 移除成员或退出共享

- **URL**: `DELETE /api/babies/:id/members/:userId`
- **认证**: 需要（移除他人需 `OWNER`；`userId` 为自己表示退出共享）

成员不存在返回 `404`。移除最后一位成员或最后一位所有者返回 `409`。退出或移除后撤销该成员签发的邀请、停用其对应的 RSS 订阅，Webhook 投递和重试时复核成员资格。

### 13.4 生成邀请码

- **URL**: `POST /api/babies/:id/invites`
- **认证**: 需要（`OWNER`）
- **请求体**: `{ "role": "EDITOR", "expiresInDays": 7 }`。传 `{}` 使用默认值。`role` 只允许 `EDITOR`、`VIEWER`，`expiresInDays` 只允许 1–30 的整数，无效参数返回 `400`。

返回 `201` 与 `id`、`code`（12 位十六进制）、`role`、`expiresAt`、`maxUses`（`0` 表示不限次数）、`usedCount`。

### 13.5 撤销邀请码

- **URL**: `DELETE /api/babies/:id/invites/:inviteId`
- **认证**: 需要（`OWNER`）

### 13.6 使用邀请码加入宝宝

- **URL**: `POST /api/baby-invites/accept`
- **认证**: 需要（未注册的家人可先用邀请码在注册页建号）
- **请求体**: `{ "code": "a1b2c3d4e5f6" }`

成功返回 `babyId`、`name`、`role`（已经是成员时为 `null`）和 `alreadyMember`。邀请码失效返回 `404`，新成员遇到已用尽的邀请码返回 `409`。已有成员重复接受不会消耗次数或变更权限。

---

## 14. 其他接口

### 14.1 快捷记录偏好

- **URL**: `GET /api/user/quick-records` / `PUT /api/user/quick-records`
- **认证**: 需要

`GET` 返回 `{ "keys": ["BREAST_MILK", "FORMULA", "GROUP_HEALTH", "GROUP_MEMO"] }`；`PUT` 用同样的 `keys` 覆盖。可选值是分组 `GROUP_FEEDING` / `GROUP_HEALTH` / `GROUP_MEMO`，以及任意喂养类型（`BREAST_MILK`、`BREAST_MILK_BOTTLE`、`FORMULA`、`SOLID_FOOD`）和健康类型（见[枚举值参考](#健康记录类型-healthtype)）。空数组会回退到默认值。

### 14.2 版本与更新检查

- **URL**: `GET /api/system/version`
- **认证**: 需要

返回 `currentVersion`、`latestVersion`、`updateAvailable`、`releaseName`、`releaseUrl`、`publishedAt`、`checkedAt`。查询 GitHub Release 失败时返回 `502`，仍带 `currentVersion` 与 `error`。

### 14.3 提醒偏好

- **URL**: `GET /api/reminders/config` / `PUT /api/reminders/config`
- **认证**: 需要

配置结构：`autoVaccineReminder`（布尔）、`vaccineReminderDefaults.windowDays`（1-7）、`repeatHours`（1-24）、`scheduleStart` / `scheduleEnd`（`HH:mm`）。`PUT` 会与默认值合并，并把数值夹紧到合法范围。

提醒规则本身（`/api/reminders`）见第 12 节。

### 14.4 小程序登录

微信小程序的登录、注册、绑定、刷新与登出接口在 `/api/auth/wechat/*`，用 `wx.login()` 的 `code` 换取 Access/Refresh Token。完整流程与安全说明见 [README 的「微信小程序接入」](../README.md#微信小程序接入)。

| 接口 | JSON 请求体 | 成功响应 |
|---|---|---|
| `POST /api/auth/wechat/login` | `{ "code": "..." }` | `200`，已绑定时返回 `status: "logged-in"`、`user` 和 Token 对；未绑定时返回 `status: "bind-required"`、`bindTicket` |
| `POST /api/auth/wechat/register` | `{ "bindTicket": "...", "name": "...", "inviteCode": "..." }`，`name`、`inviteCode` 可按注册配置省略 | `201`，返回 `status: "registered"`、`user` 和 Token 对 |
| `POST /api/auth/wechat/bind-existing` | `{ "bindTicket": "...", "email": "...", "password": "..." }` | `200`，返回 `status: "bound"`、`user` 和 Token 对 |
| `POST /api/auth/wechat/refresh` | `{ "refreshToken": "..." }` | `200`，返回轮换后的 Token 对 |
| `POST /api/auth/wechat/logout` | `{ "refreshToken": "..." }` | `200`，返回 `{ "success": true }` |

登录成功、注册和绑定返回的 `user` 对象均包含 `id`、`name`、`email`（可为 `null`）和 `activeBabyId`（可为 `null`）。账号密码设置和微信绑定状态可通过 `GET /api/user/profile` 查询。

Token 对包含 `accessToken`、`refreshToken` 和 `expiresIn`（Access Token 有效期，单位为秒）。使用 `Authorization: Bearer <accessToken>` 访问业务接口。旧刷新凭证的作废与新凭证的签发在同一事务中完成，客户端应保存新的 Token 对。登出吊销 Refresh Token，已签发的 Access Token 最长仍有效 15 分钟。改密后两种凭证均失效。

微信注册与网页注册共用邀请码规则。关闭注册且未传码返回 `403`，无效码返回 `409`。家庭邀请码注册成功后，返回的 `user.activeBabyId` 即加入的宝宝。

开启 `WECHAT_CONTENT_SECURITY=true` 后，使用当前小程序已绑定用户的 openid 对提交的宝宝名称、账号昵称、家庭成员称谓、备忘内容、喂养及健康记录文本进行微信内容安全校验。微信注册时使用绑定凭证中的 openid。校验判定违规时返回 `400` 和 `error` 字段，未绑定当前小程序的用户以及微信平台异常时允许正常提交。

### 14.5 相关文档

- Webhook 端点、事件与投递记录：见 [Webhook 文档](WEBHOOKS.md)。
- 宝宝日报 RSS 与订阅管理 API：见 [RSS 文档](RSS.md)。

---

## 枚举值参考

### 喂养类型 (FeedingType)

| 值 | 说明 |
|---|---|
| `BREAST_MILK` | 亲喂母乳 |
| `BREAST_MILK_BOTTLE` | 瓶喂母乳 |
| `FORMULA` | 配方奶 |
| `SOLID_FOOD` | 辅食 |

### 健康记录类型 (HealthType)

| 值 | 说明 |
|---|---|
| `WEIGHT` | 体重 |
| `HEIGHT` | 身高 |
| `TEMPERATURE` | 体温 |
| `MEDICATION` | 用药 |
| `VACCINE` | 疫苗 |
| `DIAPER` | 尿布 |
| `AD_VITAMIN` | AD 维生素 |
| `SLEEP` | 睡眠 |
| `TOOTH_ERUPTION` | 长牙 |
| `CUSTOM` | 自定义健康记录 |

### 性别 (Gender)

| 值 | 说明 |
|---|---|
| `MALE` | 男 |
| `FEMALE` | 女 |

### 尿布类型 (DiaperType)

| 值 | 说明 |
|---|---|
| `PEE` | 尿 |
| `POOP` | 便 |
| `BOTH` | 混合 |

### 用户角色 (Role)

| 值 | 说明 |
|---|---|
| `USER` | 普通用户 |
| `ADMIN` | 管理员 |

### ID 格式

所有资源 ID 使用 CUID 格式，正则表达式：`/^c[a-z0-9]{20,30}$/`
