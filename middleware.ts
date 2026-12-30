import { withAuth } from 'next-auth/middleware'
import type { NextRequestWithAuth } from 'next-auth/middleware'
import { NextResponse, NextRequest, NextFetchEvent } from 'next/server'
import { noStoreHeaders } from './lib/api-helpers'

const useSecureCookies = process.env.NEXTAUTH_URL?.startsWith('https://') ?? false
const cookiePrefix = useSecureCookies ? '__Secure-' : ''

/**
 * 检查请求是否携带了 Authorization: Bearer 凭证（API Key 或小程序 Access Token）
 * 实际验证在 lib/auth.ts 的 auth() 函数中进行
 * 这里只做格式检查，让这类请求绕过 NextAuth 的 cookie 检查
 */
function hasBearerHeader(req: NextRequest): boolean {
  const authHeader = req.headers.get('authorization')
  return !!authHeader && /^Bearer\s+\S+$/i.test(authHeader)
}

const authMiddleware = withAuth(
  function middleware(req) {
    return NextResponse.next()
  },
  {
    callbacks: {
      authorized: ({ token, req }) => {
        const { pathname } = req.nextUrl
        
        // 允许访问登录页面、注册页面和离线页面
        if (pathname === '/login' || pathname === '/register' || pathname === '/offline') {
          return true
        }
        
        // 允许访问认证相关的 API 路由
        if (pathname.startsWith('/api/auth/')) {
          return true
        }
        
        // 允许访问公开的站点信息 API（精确匹配，避免未来新增路由被意外放行）
        if (pathname === '/api/site/registration-status') {
          return true
        }

        // RSS 阅读器没有登录 Cookie；此精确路径始终在处理器中验证专用订阅密钥。
        if (/^\/api\/rss\/feeding\/[a-zA-Z0-9_-]+$/.test(pathname)) {
          return true
        }

        // Cron 路由使用自己的 CRON_SECRET 认证，绕过 NextAuth
        // 精确匹配已知路径，避免未来新增 /api/cron/* 路由被意外放行
        if (pathname === '/api/cron/webhook-runner') {
          return true
        }
        
        // 允许访问 PWA 资源和静态文件（精确匹配常见静态资源后缀）
        if (
          pathname.startsWith('/_next') ||
          pathname.startsWith('/favicon') ||
          pathname.startsWith('/icons/') ||
          pathname === '/manifest.json' ||
          pathname === '/sw.js' ||
          /\.(ico|png|jpg|jpeg|gif|svg|webp|css|js|woff|woff2|ttf|eot|map)$/i.test(pathname)
        ) {
          return true
        }

        // 携带 API Key 的 API 请求：让其通过 middleware，
        // 实际的 API Key 验证在各路由的 auth() 函数中进行
        if (pathname.startsWith('/api/') && hasBearerHeader(req)) {
          return true
        }

        // CORS preflight 请求（OPTIONS）直接放行
        if (req.method === 'OPTIONS' && pathname.startsWith('/api/')) {
          return true
        }
        
        // 其他所有路由都需要登录（cookie/session）
        return !!token
      },
    },
    pages: {
      signIn: '/login',
    },
    // middleware 的 cookies 类型是 Omit<CookieOption, "options">，只接受 name 字段
    cookies: {
      sessionToken: {
        name: `${cookiePrefix}next-auth.session-token`,
      },
    },
  }
)

/**
 * withAuth 对未通过认证的请求一律重定向到 /login。页面浏览这样是对的，但
 * 小程序和脚本只想要一个可解析的错误码，拿到 307 和一段 HTML 反而会误判。
 * 业务路由本身都会再校验一次身份，这里只改写重定向的结果。
 */
export default async function middleware(req: NextRequest, event: NextFetchEvent) {
  const response = (await authMiddleware(req as NextRequestWithAuth, event)) ?? NextResponse.next()

  if (req.nextUrl.pathname.startsWith('/api/')) {
    const location = response.headers.get('location')
    if (location) {
      const target = new URL(location, req.nextUrl.origin)
      if (target.pathname === '/login') {
        return NextResponse.json({ error: '未授权' }, { status: 401, headers: noStoreHeaders })
      }
    }
  }

  return response
}

export const config = {
  matcher: [
    /*
     * 匹配所有路径除了:
     * - _next/static (静态文件)
     * - _next/image (图片优化文件)
     * - favicon.ico (网站图标)
     */
    '/((?!_next/static|_next/image|favicon.ico|icon.svg).*)',
  ],
}
