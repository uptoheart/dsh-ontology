import { createServer, type IncomingMessage, type ServerResponse } from 'node:http'
import { readFileSync } from 'node:fs'

/**
 * DSH 插件通用 HTTP 服务工厂。
 *
 * 底座与派生插件（fde / safety / jeesite-dev）共用同一套路由匹配、CORS、
 * 端口顺延与 /api/identity 协议，避免每个插件各自实现一份。
 */

export type RouteHandler = (
  req: IncomingMessage,
  res: ServerResponse,
  params: Record<string, string>,
  query: Record<string, string>,
) => Promise<void> | void

export interface RouteDef {
  method: string
  pattern: RegExp
  handler: RouteHandler
}

export interface PluginServerOptions {
  /** 插件标识，用于 /api/identity 与日志前缀 */
  id: string
  /** 期望监听端口；被占用时依次 +1 顺延 */
  port: number
  /** 单页 HTML 的绝对路径；每次请求重新读取，便于改 UI 不重启 */
  htmlPath: string
  routes: RouteDef[]
  /** 端口顺延次数上限，缺省 10 */
  portTries?: number
  /** 监听成功后执行（数据初始化等） */
  onStart?: () => Promise<void> | void
  /** 是否输出 CORS 头，缺省 true */
  cors?: boolean
}

export function parseUrl(url: string): { path: string; query: Record<string, string> } {
  const [p, q] = url.split('?')
  const query: Record<string, string> = {}
  if (q) for (const [k, v] of new URLSearchParams(q)) query[k] = v
  return { path: p, query }
}

export function extractParamNames(src: string): string[] {
  const names: string[] = []
  let idx = 0
  for (const ch of src) if (ch === '(') names.push(`p${++idx}`)
  return names
}

export function matchRoute(
  routes: RouteDef[],
  method: string,
  path: string,
): { handler: RouteHandler; params: Record<string, string> } | null {
  for (const r of routes) {
    if (r.method !== method) continue
    const m = path.match(r.pattern)
    if (!m) continue
    const names = extractParamNames(r.pattern.source)
    const params: Record<string, string> = {}
    names.forEach((name, i) => { params[name] = m[i + 1] ?? '' })
    return { handler: r.handler, params }
  }
  return null
}

export function sendHtml(res: ServerResponse, html: string): void {
  res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' })
  res.end(html)
}

export function sendJson(res: ServerResponse, status: number, data: unknown): void {
  res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8' })
  res.end(JSON.stringify(data))
}

export function sendOptions(res: ServerResponse): void {
  res.writeHead(204)
  res.end()
}

export async function readJsonBody<T = unknown>(req: IncomingMessage): Promise<T> {
  const chunks: Buffer[] = []
  for await (const chunk of req) chunks.push(Buffer.from(chunk))
  const raw = Buffer.concat(chunks).toString('utf-8').trim()
  if (!raw) return {} as T
  return JSON.parse(raw) as T
}

export function serveHtmlFile(htmlPath: string): RouteHandler {
  let cache = ''
  return (_req, res) => {
    try { cache = readFileSync(htmlPath, 'utf-8') } catch { /* 保持上次缓存 */ }
    res.setHeader('Cache-Control', 'no-store, must-revalidate')
    sendHtml(res, cache)
  }
}

export async function createPluginServer(opts: PluginServerOptions): Promise<{ url: string; close: () => Promise<void> }> {
  const { id, port, htmlPath, routes, onStart, cors = true } = opts
  const tries = opts.portTries ?? 10

  const serveHtml = serveHtmlFile(htmlPath)
  const allRoutes: RouteDef[] = [
    { method: 'GET', pattern: /^\/$/, handler: serveHtml },
    { method: 'GET', pattern: /^\/index\.html$/, handler: serveHtml },
    {
      method: 'GET',
      pattern: /^\/api\/identity$/,
      handler: (_req, res) => sendJson(res, 200, {
        success: true,
        data: { name: id, apiVersion: 1, port: currentPort },
      }),
    },
    ...routes,
  ]

  if (onStart) await onStart()

  let currentPort = port

  const server = createServer(async (req, res) => {
    if (cors) {
      const origin = req.headers.origin ?? '*'
      res.setHeader('Access-Control-Allow-Origin', origin)
      res.setHeader('Vary', 'Origin')
      res.setHeader('Access-Control-Allow-Methods', 'GET, POST, PUT, DELETE, OPTIONS')
      res.setHeader('Access-Control-Allow-Headers', 'Content-Type')
      res.setHeader('Access-Control-Max-Age', '86400')
    }

    const { method = 'GET', url = '/' } = req
    if (method === 'OPTIONS') { sendOptions(res); return }

    const { path, query } = parseUrl(url)
    const matched = matchRoute(allRoutes, method, path)
    if (!matched) { sendJson(res, 404, { error: 'Not found', method, path }); return }

    try {
      await matched.handler(req, res, matched.params, query)
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err)
      console.error(`[${id}] handler error:`, message)
      sendJson(res, 500, { success: false, message })
    }
  })

  return new Promise((resolvePromise, reject) => {
    const tryListen = (candidate: number, remaining: number): void => {
      server.listen(candidate, '127.0.0.1', () => {
        const addr = server.address()
        if (!addr || typeof addr === 'string') { reject(new Error('Failed to start server')); return }
        currentPort = addr.port
        resolvePromise({
          url: `http://127.0.0.1:${addr.port}`,
          close: () => new Promise<void>(resClose => server.close(() => resClose())),
        })
      })
      server.once('error', (err: NodeJS.ErrnoException) => {
        if (err.code === 'EADDRINUSE' && remaining > 0) tryListen(candidate + 1, remaining - 1)
        else reject(err)
      })
    }
    tryListen(port, tries)
  })
}
