import type { Context } from '@deepseek-ai/cordis'
import { startServer, setDshCtx } from './server.js'
import { setAiCtx } from './ai.js'
import { createOntologyService } from './service.js'
import { join } from 'node:path'
import { homedir } from 'node:os'
import { appendFileSync } from 'node:fs'

const LOG_FILE = join(homedir(), '.dsh', 'dsh-ontology.log')

function debugLog(...parts: unknown[]): void {
  const msg = parts.map(p => typeof p === 'string' ? p : String(p)).join(' ')
  try { appendFileSync(LOG_FILE, `[${new Date().toISOString()}] ${msg}\n`) } catch { console.log(msg) }
}

export const name = 'dsh-ontology'
export const inject: string[] = []

type CtxLike = Record<string, unknown> & {
  provide?: (name: string, value: unknown) => unknown
  reflect?: { provide?: (name: string, value: unknown) => unknown }
}

/** 向 cordis 提供 dshOntology 服务（派生插件 inject 该名称后即可使用） */
function provideOntologyService(ctx: Context): void {
  const ctxAny = ctx as unknown as CtxLike
  const api = createOntologyService()
  try {
    if (typeof ctxAny.provide === 'function') {
      ctxAny.provide('dshOntology', api)
      debugLog('service dshOntology provided via ctx.provide')
      return
    }
    if (typeof ctxAny.reflect?.provide === 'function') {
      ctxAny.reflect.provide('dshOntology', api)
      debugLog('service dshOntology provided via ctx.reflect.provide')
      return
    }
    debugLog('WARN: cordis context has no provide(); dependent plugins cannot inject dshOntology')
  } catch (err) {
    debugLog('ERROR providing dshOntology service:', err)
  }
}

export async function apply(ctx: Context) {
  setDshCtx(ctx as unknown as Record<string, unknown>)
  setAiCtx(ctx as unknown as Record<string, unknown>)

  // 先提供服务：依赖插件（fde/safety/jeesite-dev）在 inject 满足后才会 apply
  provideOntologyService(ctx)

  try {
    const { url } = await startServer()
    debugLog(`UI server started: ${url}`)
  } catch (err) {
    debugLog('ERROR starting UI server:', err)
  }
}
