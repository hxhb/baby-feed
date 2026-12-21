# Baby Feed 微信小程序

Taro 4.3.3、React 18、TypeScript、Vite 4。本工程有独立的依赖和构建产物。根工程和小程序均使用 Node 22 验证，避免切换 Node 主版本后 SQLite 原生模块无法加载。当前页面提供北京时间、后端连通性检测、微信登录、创建账号、绑定邮箱账号、家庭资料查询及退出登录。

## 1. 启动本地后端

在 Baby Feed 仓库根目录执行：

```bash
fnm use --install-if-missing 22
npm ci
cp -n .env.example .env
```

编辑根目录 `.env`，配置测试小程序的 AppID 和 AppSecret（在微信公众平台获取）：

```dotenv
WECHAT_MINI_APP_ID=
WECHAT_MINI_APP_SECRET=
```

使用已准备好的本地开发数据库及 `NEXTAUTH_SECRET`，启动后端：

```bash
npm run dev
```

默认访问地址为 `http://localhost:3000`。根目录的 `.env` 只供后端读取，AppSecret 留在服务端。

## 2. WSL2 编译小程序

在仓库根目录的 WSL2 终端中执行：

```bash
cd miniprogram
npm ci
cp -n .env.example .env.local
npm run dev:weapp
```

`dev:weapp` 持续监听源码并将微信小程序产物写入 `dist/`。一次性构建和类型检查命令如下：

```bash
npm run typecheck
npm run build:weapp
```

`.env.local` 中的 `TARO_APP_API_BASE_URL` 会在构建时注入，默认 `http://localhost:3000`。如 Windows 或真机无法访问该地址，请改为它们能访问的后端地址，重启监听或重新构建。Windows 宿主机通常可以通过 localhost 访问 WSL2 中的开发服务，如网络转发不可用，可在 WSL2 中运行 `hostname -I` 查询地址。真机需要使用网络可达的地址。正式上传前使用已备案并配置为微信 request 合法域名的 HTTPS 后端地址。

`@/` 指向 `src/`，`@shared/` 指向主仓库的 `../lib/`。首页直接调用 `@shared/beijing-date` 的 `getBeijingTodayStr()`。共享模块应保持纯 TypeScript，适合小程序运行时。

## 3. Windows 微信开发者工具

1. 在 Windows PowerShell 中运行 `wsl -l -v`，确认当前 WSL2 发行版名称。
2. 微信开发者工具中选择「小程序」→「导入项目」。目录选择 WSL2 下的 `miniprogram`（其中包含 `project.config.json`），例如：

   ```text
   \\wsl$\<发行版名>\home\<用户名>\...\baby-feed\master\miniprogram
   ```

   也可在 WSL2 的 `miniprogram` 目录执行 `explorer.exe .`，从资源管理器地址栏复制实际路径。
3. 默认 `project.config.json` 使用 `touristappid`，便于无凭据检查页面及网络连通性。联调真实微信登录时，在 `miniprogram/.env.local` 中设置与后端一致的 `WX_APPID`，重新构建后直接导入 `miniprogram/dist/`。也可以继续导入 `miniprogram/` 并在工具中选择相同的 AppID。确认当前微信具有开发权限。
4. 本地 HTTP 调试时，在开发者工具「详情」→「本地设置」勾选「不校验合法域名、web-view（业务域名）、TLS 版本以及 HTTPS 证书」。项目入口 `miniprogramRoot` 已指向 `dist/`，Taro 负责转译。
5. 在「设置 → 服务连接」检测后端，回到「今日」使用微信登录。首次登录可注册或绑定已有网页账号。登录成功后可在「设置」修改昵称、查看账号状态或退出。

### 第一阶段联调清单

- 在「今日」添加宝宝。出生日期按北京时间保存。仅有一个档案时直接展示，有多个且未选定时由用户选择。切换后回到网页版验证当前宝宝一致。
- 用所有者账号在「家庭」生成只读或可记录的邀请码。默认只读，有效期可选 1、3、7、14 或 30 天。用页面内的「发给家人」定向分享，右上角菜单分享不会携带邀请码。
- 用第二个微信账号打开卡片。新账号可凭码直接注册加入，已有账号登录或绑定后需要确认。也可以从「加入家庭」手动输入 12 位家庭邀请码。管理员的 32 位注册邀请码仅用于创建账号。
- 在「家庭」修改成员称谓和权限、撤销邀请、移除成员或自行退出。检查最后一位所有者保护、已过期和重复使用邀请，以及下拉刷新后的成员状态。移除成员不会使其他人签发的有效邀请码失效，必要时一并撤销。
- 「今日」与 Web 共用喂养、醒来日睡眠、尿布、营养与体征、近期备忘和今日记录组件。切换宝宝后核对记录和备忘是否一起切换。独立时间轴和统计仍为预留页面。

### 第二阶段联调清单

- 「今日」使用和 Web 相同的四列快捷面板。点「＋」可查看全部记录类型。只读成员可查看概览，不能打开写入入口。
- 在「自定义」或「设置 → 快捷记录管理」勾选、上移或下移快捷项，点击保存。在 Web 刷新首页核对顺序。偏好按账号保存，至少保留一项。
- 亲喂可以补填左右时长，也可以计时换侧。关闭面板后在首页计时条继续操作。重新进入首页时按服务地址、账号和宝宝恢复本机亲喂计时。完成后确认时长并保存；取消计时需确认。
- 开始睡眠直接写入服务端。在另一端刷新后点「醒了」，确认时间并保存，核对原记录已闭合。取消入睡会删除未完成记录。跨设备变更后下拉刷新。保存失败时核对原记录，网络中断后避免重复提交。
- 对照 Web 测试瓶喂、配方奶、辅食、尿布、AD 与维生素 D、健康测量、备忘。日期和时间都按北京时间输入。成功后刷新当前宝宝的概览、记录和近期备忘。
- 计时条目前在小程序首页显示，普通未保存草稿仅在面板打开期间保留。微信原生输入、选择器、键盘遮挡、滚动、后台恢复及跨设备同步需真机验收。

## 4. CI 预览与上传

使用小程序管理员账号登录微信公众平台，在「开发」→「开发管理」→「开发设置」找到小程序代码上传密钥。生成并下载私钥，在 IP 白名单中配置执行 CI 的机器的公网出口 IP。将私钥存放为 `miniprogram/private.<AppID>.key`，或者通过 `WX_PRIVATE_KEY_PATH` 指定路径。私钥需妥善保存，不得提交到 Git。

在 WSL2 中进入 `miniprogram/`，使用真实 AppID 执行：

```bash
export WX_APPID=你的真实小程序AppID
export TARO_APP_API_BASE_URL=https://你的后端域名
# 如私钥未使用默认文件名，可指定绝对路径或相对 miniprogram/ 的路径
export WX_PRIVATE_KEY_PATH=/path/to/private.key
# 可选，取值为 1-30，默认 1
export WX_ROBOT=1

npm run build:weapp
npm run ci:preview
npm run ci:upload -- --version 0.1.0 --desc "联调版本"
```

预览和上传会核对 `dist/project.config.json` 里的 AppID。上传还检查 `dist/build-info.json` 中的后端地址与当前 HTTPS 配置是否一致。修改配置后须重新构建。预览二维码保存在 `miniprogram/preview.png`。查看参数说明可使用 `node scripts/ci.mjs --help`。真实预览与上传依赖微信 AppID、对应私钥、IP 白名单和网络权限。

## 5. 工程边界

即使需求仅来自微信端，也必须先做[开发前复用评估](../docs/DEVELOPMENT_STANDARDS.md#reuse-design)。以下模块可作为检索起点。修改后按[复用审查清单](../docs/DEVELOPMENT_STANDARDS.md#reuse-review)复查并记录结论。

| 层 | 复用方式 |
|---|---|
| 业务规则和数据类型 | `lib/family.ts` 定义角色、邀请码、宝宝选择及家庭数据类型。`lib/beijing-date.ts`、`lib/time.ts` 统一处理时间和月龄。 |
| 客户端请求 | `lib/family-client.ts` 定义两端一致的请求路径、参数和响应处理。Web 由 `lib/web-family-client.ts` 注入 `fetch`，小程序由 `src/services/family.ts` 注入 `apiRequest`。 |
| 共享 React 组件 | `lib/ui/` 包含宝宝信息与选择、建档、昵称、加入家庭、成员和邀请管理，以及首页概览、睡眠状态、近期备忘、记录列表。两端直接引用相同的 TSX。 |
| 平台控件 | `@platform/ui` 在 Web 解析为 `components/platform-ui.tsx`，在小程序解析为 `miniprogram/src/components/platform-ui.tsx`。原生输入、选择器、确认弹窗、授权、会话和分享由各端适配。 |
| 首页数据 | `lib/dashboard.ts` 组合 `stats/day?include=feeding,health,sleepCycle` 和 `memo?completed=false&rangeDays=3`。Web 预加载与单日接口使用 `lib/day-records-service.ts`，近期备忘按北京时间覆盖今天和前后各三天。 |
| 快捷记录 | `lib/ui/QuickRecords.tsx` 共享首页入口、分组选择和偏好状态。`lib/record-types.ts` 维护类型、颜色和草稿，`lib/record-client.ts` 统一校验与提交，`lib/record-timer.ts` 处理换侧、时长及睡眠同步。 |
| 平台差异 | 多宝宝未选中时，Web 延续首个宝宝回退，小程序等待用户选择。Web 保留弹窗、拖动排序及复杂健康字段的历史建议，小程序用底部面板、原生日期时间选择器和上下移排序。 |

共享模块内部使用相对导入，避免在两端分别指向不同目录的 `@/`。共享代码不依赖 Next.js、Prisma、浏览器 DOM 或 Taro。新增业务请求先定义一次接口方法，再由各端注入请求函数。修改记录图标或色调后从仓库根目录执行 `node miniprogram/scripts/icons.mjs` 更新资源。

`src/services/storage.ts` 按后端地址隔离会话。升级旧骨架或切换到新地址后需要重新登录。`src/services/api.ts` 对并发 401 只刷新一次，网络故障、429 和服务端错误保留会话。`src/services/auth.ts` 实现微信登录相关接口。共享主题和组件样式位于 `lib/ui/theme.css` 和 `lib/ui/shared.css`。小程序端从 `src/app.tsx` 引入，构建时将 `:root` 转为 `page`。

主仓库 TypeScript、ESLint 和 Docker 的配置已排除 `miniprogram/`。从根目录运行 `npm test`、`npx tsc --noEmit`、`npm run lint` 验证主工程。
