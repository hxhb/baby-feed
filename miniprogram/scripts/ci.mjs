import { readFileSync, statSync } from 'node:fs'
import { config as loadEnv } from 'dotenv'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { parseArgs } from 'node:util'

const root = fileURLToPath(new URL('../', import.meta.url))
const dist = path.join(root, 'dist')
loadEnv({ path: path.join(root, '.env.local') })

function usage() {
  console.log(`用法：
  node scripts/ci.mjs preview [--version 0.1.0] [--desc "联调预览"]
  node scripts/ci.mjs upload --version 0.1.0 [--desc "版本说明"]

环境变量：
  WX_APPID             必填，微信小程序真实 AppID
  WX_PRIVATE_KEY_PATH  代码上传私钥路径，默认 miniprogram/private.<AppID>.key
  WX_ROBOT             CI 机器人编号（1-30），默认 1
  TARO_APP_API_BASE_URL 上传时须与构建使用的 HTTPS 后端地址一致

请先运行 npm run build:weapp，再执行预览或上传。`)
}

async function main() {
  const { values, positionals } = parseArgs({
    options: {
      help: { type: 'boolean', short: 'h' },
      version: { type: 'string' },
      desc: { type: 'string' },
    },
    allowPositionals: true,
  })

  if (values.help) {
    usage()
    return
  }

  const [command] = positionals
  if (positionals.length !== 1 || !['preview', 'upload'].includes(command)) {
    usage()
    throw new Error('请指定 preview 或 upload 命令')
  }

  const appid = process.env.WX_APPID?.trim()
  if (!appid || !/^wx[a-zA-Z0-9]+$/.test(appid)) {
    throw new Error('缺少有效的 WX_APPID，请在环境变量中配置真实小程序 AppID。')
  }

  const requiredFiles = ['app.json', 'app.js', 'project.config.json', 'build-info.json']
  if (!requiredFiles.every(file => statSync(path.join(dist, file), { throwIfNoEntry: false })?.isFile())) {
    throw new Error('dist/ 构建产物不完整，请在 miniprogram/ 执行 npm run build:weapp。')
  }
  const config = JSON.parse(readFileSync(path.join(dist, 'project.config.json'), 'utf8'))
  if (config.appid !== appid) throw new Error('构建产物的 AppID 与 WX_APPID 不一致，请重新构建。')
  if (command === 'upload') {
    const address = process.env.TARO_APP_API_BASE_URL?.trim().replace(/\/+$/, '')
    if (!address?.startsWith('https://') || /^(localhost|127\..*|0\.0\.0\.0|\[::1\])$/i.test(new URL(address).hostname)) {
      throw new Error('上传前请设置可供真机访问的 HTTPS 后端地址并重新构建。')
    }
    const { apiBaseUrl } = JSON.parse(readFileSync(path.join(dist, 'build-info.json'), 'utf8'))
    if (apiBaseUrl !== address) {
      throw new Error('构建产物中的后端地址与当前配置不一致，请重新构建。')
    }
  }

  const privateKeyPath = path.resolve(root, process.env.WX_PRIVATE_KEY_PATH || `private.${appid}.key`)
  if (!statSync(privateKeyPath, { throwIfNoEntry: false })?.isFile()) {
    throw new Error('代码上传私钥文件不存在，请从微信公众平台下载上传密钥，并配置 WX_PRIVATE_KEY_PATH。')
  }

  const robot = Number(process.env.WX_ROBOT ?? '1')
  if (!Number.isInteger(robot) || robot < 1 || robot > 30) {
    throw new Error('WX_ROBOT 必须是 1 至 30 之间的整数。')
  }

  const version = values.version?.trim() || (command === 'preview' ? '0.1.0' : '')
  if (!version) throw new Error('上传时请通过 --version 指定版本号。')

  const { default: ci } = await import('miniprogram-ci')
  const project = new ci.Project({
    appid,
    type: 'miniProgram',
    projectPath: dist,
    privateKeyPath,
    ignores: ['node_modules/**/*', '**/*.key', 'build-info.json'],
  })

  const options = {
    project,
    version,
    desc: values.desc ?? (command === 'preview' ? '联调预览' : 'Baby Feed 小程序'),
    robot,
    setting: { useProjectConfig: true },
    onProgressUpdate: task => console.log(typeof task === 'string' ? task : task.message),
  }

  if (command === 'preview') {
    const qrcodeOutputDest = path.join(root, 'preview.png')
    await ci.preview({ ...options, qrcodeFormat: 'image', qrcodeOutputDest })
    console.log(`预览二维码已保存到 ${qrcodeOutputDest}`)
  } else {
    await ci.upload(options)
    console.log(`版本 ${version} 上传成功。`)
  }
}

main().catch(error => {
  console.error(`微信 CI 执行失败：${error.message || String(error)}`)
  process.exitCode = 1
})
