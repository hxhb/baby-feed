import { defineConfig } from '@tarojs/cli'
import { config as loadEnv } from 'dotenv'
import path from 'node:path'
import type { Plugin } from 'vite'
import devConfig from './dev'
import prodConfig from './prod'

loadEnv({ path: path.resolve(__dirname, '../.env.local') })
if (process.env.WX_APPID?.trim()) process.env.TARO_APP_ID = process.env.WX_APPID.trim()

export default defineConfig<'vite'>((merge, { mode }) => {
  const apiBaseUrl = (process.env.TARO_APP_API_BASE_URL?.trim() || 'http://localhost:3000').replace(/\/+$/, '')
  const url = new URL(apiBaseUrl)
  if (!['http:', 'https:'].includes(url.protocol) || url.username || url.password || url.search || url.hash) {
    throw new Error('TARO_APP_API_BASE_URL 必须是无凭据、查询参数和片段的 HTTP(S) 地址')
  }

  const buildInfo: Plugin = {
    name: 'baby-feed-build-info',
    generateBundle() {
      this.emitFile({ type: 'asset', fileName: 'build-info.json', source: JSON.stringify({ apiBaseUrl }) })
    },
  }

  return merge({
    projectName: 'baby-feed-miniprogram',
    designWidth: 750,
    sourceRoot: 'src',
    outputRoot: 'dist',
    framework: 'react',
    compiler: { type: 'vite', vitePlugins: [buildInfo] },
    alias: {
      '@': path.resolve(__dirname, '../src'),
      '@shared': path.resolve(__dirname, '../../lib'),
    },
    defineConstants: {
      __API_BASE_URL__: JSON.stringify(apiBaseUrl),
    },
    mini: {
      postcss: {
        pxtransform: { enable: true },
        cssModules: { enable: false },
      },
    },
  }, mode === 'development' ? devConfig : prodConfig)
})
