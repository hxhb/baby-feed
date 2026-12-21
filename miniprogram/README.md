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
5. 打开「今日」，检查北京时间和后端联调地址，点击「后端连通性检测」。连接成功后点击「微信登录」；首次登录可创建新账号（需要时填写家庭邀请码）或绑定已有邮箱账号。登录成功后查看用户和宝宝列表，再从「设置」退出。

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

`src/services/storage.ts` 按后端地址隔离会话。升级旧骨架或切换到新地址后需要重新登录。`src/services/api.ts` 对并发 401 只刷新一次，网络故障、429 和服务端错误保留会话。`src/services/auth.ts` 实现微信登录相关接口。暖米白设计令牌统一定义在 `src/app.scss`。时间轴与统计目前为后续业务接入预留的页面。

主仓库 TypeScript、ESLint 和 Docker 的配置已排除 `miniprogram/`。从根目录运行 `npm test`、`npx tsc --noEmit`、`npm run lint` 验证主工程。
