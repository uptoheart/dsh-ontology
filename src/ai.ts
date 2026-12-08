import { join, dirname } from 'node:path'
import { fileURLToPath } from 'node:url'
import { appendFileSync } from 'node:fs'
import { homedir } from 'node:os'
import * as yaml from 'js-yaml'
import { uploadSuiteDatasource, loadSuite, type UploadSuiteResult } from './datastore.js'

const __dirname = dirname(fileURLToPath(import.meta.url))
const LOG_FILE = join(homedir(), '.dsh', 'dsh-ontology.log')

/** 诊断日志：记录模型服务解析过程，便于排查“未配置默认模型” */
export function aiLog(...parts: unknown[]): void {
  const msg = parts.map(p => typeof p === 'string' ? p : JSON.stringify(p)).join(' ')
  try { appendFileSync(LOG_FILE, `[${new Date().toISOString()}] [ai] ${msg}\n`) } catch { /* ignore */ }
}

// ─────────────── DSH 上下文（由 index.ts 注入） ───────────────

let dshCtx: any = null

export function setAiCtx(ctx: Record<string, unknown>): void {
  dshCtx = ctx
  aiLog('ctx injected; llm=', typeof readService('llm'), 'agentDefaultModel=', typeof readService('agentDefaultModel'))
}

/** 读取服务：优先走 reflect.get（不要求 inject 声明），再退回属性访问 */
function readService(name: string): any {
  try {
    const viaReflect = dshCtx?.reflect?.get?.(name)
    if (viaReflect) return viaReflect
  } catch { /* ignore */ }
  try { return dshCtx?.[name] } catch { return undefined }
}

/** 系统默认模型路由（DSH 设置里选定的 provider/model） */
function currentRoute(): { provider: string; model: string; reasoningEffort?: string } | null {
  try {
    const sel = readService('agentDefaultModel')?.currentSelection?.()
    if (sel && typeof sel.provider === 'string' && typeof sel.model === 'string') {
      return { provider: sel.provider, model: sel.model, reasoningEffort: sel.reasoningEffort }
    }
  } catch (err) { aiLog('currentSelection error:', String(err)) }
  return null
}

/** listProviders() 返回的是 provider 描述对象，路由 id 在 `id` 字段（不是 provider/name） */
function providerId(p: any): string {
  if (typeof p === 'string') return p
  return String(p?.id ?? p?.provider ?? '')
}

function normalizeProviders(raw: any): Array<{ provider: string; models: any[] }> {
  const arr = Array.isArray(raw) ? raw : []
  return arr.map((p: any) => ({
    provider: providerId(p),
    models: p?.models ?? p?.catalog?.models ?? [],
  })).filter(p => p.provider)
}

/** 没有默认选择时，退回提供方目录里的第一个模型（兼容异步 listProviders） */
async function firstCatalogRoute(): Promise<{ provider: string; model: string } | null> {
  try {
    const llm = readService('llm')
    if (!llm) return null
    let raw = llm.listProviders?.() ?? []
    if (raw && typeof raw.then === 'function') raw = await raw
    for (const p of normalizeProviders(raw)) {
      const first = p.models?.[0]
      const inlineId = typeof first === 'string' ? first : first?.id ?? first?.model ?? first?.name
      if (inlineId) return { provider: p.provider, model: inlineId }
      try {
        const list = await llm.listModels?.(p.provider)
        const id = Array.isArray(list) ? list[0]?.id ?? list[0]?.model : undefined
        if (id) return { provider: p.provider, model: String(id) }
      } catch { /* 该提供方无目录 */ }
    }
  } catch (err) { aiLog('listProviders error:', String(err)) }
  return null
}

export interface LlmStatus {
  available: boolean
  provider: string
  model: string
  source: 'default' | 'catalog' | 'none'
  providers: string[]
}

export interface LlmModelOption { provider: string; id: string; name: string }
export interface LlmCatalogEntry { provider: string; displayName: string; models: LlmModelOption[] }

/** 列出所有提供方及其模型，供前端模型下拉使用 */
export async function listModelCatalog(): Promise<{ providers: LlmCatalogEntry[]; current: { provider: string; model: string } | null }> {
  const llm = readService('llm')
  const entries: LlmCatalogEntry[] = []
  if (llm) {
    try {
      let raw = llm.listProviders?.() ?? []
      if (raw && typeof raw.then === 'function') raw = await raw
      for (const p of Array.isArray(raw) ? raw : []) {
        const provider = providerId(p)
        if (!provider) continue
        let models: LlmModelOption[] = []
        try {
          const list = await llm.listModels?.(provider)
          models = (Array.isArray(list) ? list : []).map((m: any) => ({
            provider,
            id: String(m?.id ?? m?.model ?? ''),
            name: String(m?.name ?? m?.displayName ?? m?.id ?? ''),
          })).filter(m => m.id)
        } catch (err) { aiLog('listModels failed for', provider, String(err)) }
        entries.push({
          provider,
          displayName: String((typeof p === 'object' && (p.displayName || p.name)) || provider),
          models,
        })
      }
    } catch (err) { aiLog('listModelCatalog error:', String(err)) }
  }
  const sel = currentRoute()
  return { providers: entries, current: sel ? { provider: sel.provider, model: sel.model } : null }
}

/** 供前端展示当前将使用哪个系统模型 */
export async function getLlmStatus(): Promise<LlmStatus> {
  const llm = readService('llm')
  const adm = readService('agentDefaultModel')
  let providers: string[] = []
  try {
    let raw = llm?.listProviders?.() ?? []
    if (raw && typeof raw.then === 'function') raw = await raw
    providers = normalizeProviders(raw).map(p => p.provider)
  } catch (err) { aiLog('status listProviders error:', String(err)) }

  const sel = (() => { try { return adm?.currentSelection?.() } catch { return undefined } })()
  aiLog('status: llm=', !!llm, 'adm=', !!adm,
    'selection=', sel ? `${sel.provider}/${sel.model}` : 'none', 'providers=', providers.join(','))

  const route = currentRoute()
  if (route) return { available: true, provider: route.provider, model: route.model, source: 'default', providers }
  const cat = await firstCatalogRoute()
  if (cat) return { available: true, provider: cat.provider, model: cat.model, source: 'catalog', providers }
  return { available: false, provider: '', model: '', source: 'none', providers }
}

// ─────────────── 通过 DSH 模型服务流式调用 ───────────────

interface RequestMsg { role: 'user' | 'assistant'; content: Array<{ type: 'text'; text: string }> }

async function callSystemLlm(system: string, messages: RequestMsg[], override?: { provider?: string; model?: string }): Promise<string> {
  const llm = readService('llm')
  if (!llm || typeof llm.stream !== 'function') {
    throw new Error('DSH 模型服务不可用：插件未挂载 @deepseek-ai/dsh-llm，请在 DSH 设置中启用模型后重启')
  }
  const route = (override?.provider && override?.model
    ? { provider: override.provider, model: override.model }
    : null) ?? currentRoute() ?? await firstCatalogRoute()
  if (!route) {
    throw new Error('DSH 尚未配置默认模型：请在 DSH 设置 → 模型中选择默认 provider 与模型')
  }
  aiLog('generate via', route.provider, route.model)

  let text = ''
  let finishReason = ''
  const iterator = llm.stream({
    provider: route.provider,
    model: route.model,
    system,
    messages,
    temperature: 0.3,
    maxTokens: 8192,
  })
  for await (const chunk of iterator as AsyncIterable<any>) {
    if (!chunk || typeof chunk !== 'object') continue
    if (chunk.type === 'text-delta' && typeof chunk.text === 'string') text += chunk.text
    else if (chunk.type === 'finish') finishReason = String(chunk.reason || '')
  }
  if (!text.trim()) {
    throw new Error(`模型未返回内容${finishReason ? `（finish: ${finishReason}）` : ''}，请重试或换个更具体的主题`)
  }
  return text
}

export interface ModelMessage { role: 'user' | 'assistant'; content: string }

/**
 * 通用模型调用入口：供派生插件（fde / safety / jeesite-dev）复用底座已解析的
 * DSH 默认模型路由。system 为系统提示词，messages 为纯文本多轮消息。
 */
export async function callModel(
  system: string,
  messages: ModelMessage[],
  override?: { provider?: string; model?: string },
): Promise<string> {
  const req: RequestMsg[] = messages.map(m => ({
    role: m.role,
    content: [{ type: 'text' as const, text: m.content }],
  }))
  return callSystemLlm(system, req, override)
}

function tryParseJson(text: string): any {
  const t = text.trim().replace(/^```(?:json)?/i, '').replace(/```$/, '').trim()
  try { return JSON.parse(t) } catch { /* 继续尝试截取 */ }
  const start = t.indexOf('{')
  const end = t.lastIndexOf('}')
  if (start >= 0 && end > start) {
    try { return JSON.parse(t.slice(start, end + 1)) } catch { /* ignore */ }
  }
  throw new Error('模型输出不是合法 JSON，请重试或调整主题描述')
}

// ─────────────── 生成提示词 ───────────────

const SYSTEM_PROMPT = `你是本体建模专家，按“七模型本体方法论”产出可直接解析的套件模型。
用户会给一个业务主题，你要输出该主题的领域本体（M1 对象模型 / M2 行为模型 / M3 规则模型）。

严格要求：
1. 只输出 JSON 对象，不要 Markdown、不要解释文字。
2. 全部使用简体中文命名；id 使用英文大写短横线风格（如 AGG-PERF-CYCLE、BEH-PERF-PLAN-SUBMIT、RULE-PERF-WEIGHT-SUM）。
3. 结构必须完全符合下面的 JSON 契约，字段名不得改动。

JSON 契约：
{
  "suiteId": "英文小写短横线，如 performance-management",
  "domain": "中文领域名，如 绩效管理",
  "summary": "150 字以内说明：领域定位、核心链路、建模取舍",
  "m1": {
    "aggregates": [
      {
        "id": "AGG-XXX",
        "name": "中文聚合根名",
        "alias": "英文别名，可选",
        "description": "职责说明",
        "tags": ["主数据"],            // 仅主数据实体才带此标签
        "entities": [{ "name": "子实体名", "description": "说明" }]
      }
    ],
    "data_dictionaries": [{ "id": "DICT-XXX", "name": "字典名", "description": "说明" }],
    "aggregate_associations": [{ "sourceAggregate": "AGG-A", "targetAggregate": "AGG-B", "associationType": "引用", "sourceRole": "关联角色" }]
  },
  "m2": {
    "behaviors": [
      { "id": "BEH-XXX", "name": "中文行为名", "description": "说明", "ownerEntity": "所属聚合根 id", "appliedRules": ["RULE-XXX"] }
    ]
  },
  "m3": {
    "rules": [
      { "id": "RULE-XXX", "name": "中文规则名", "ruleType": "VALIDATION", "description": "说明",
        "inputParams": [{ "name": "参数名", "type": "String", "sourceField": "聚合根.字段", "required": true }],
        "outputType": "Boolean", "expression": "布尔或赋值表达式", "reusedBy": ["BEH-XXX"] }
    ]
  }
}

建模约束：
- 3~6 个聚合根，其中 1~2 个标为“主数据”（如组织、人员、指标库）；每个聚合根 2~5 个子实体。
- 6~12 个行为，分布在主要聚合根上；行为必须能串成一条主业务链路（如 目标制定→过程跟踪→评估打分→结果应用）。
- 8~15 条规则，ruleType 取 VALIDATION / CALCULATION / ASSIGNMENT；规则通过 reusedBy 关联到行为。
- 所有 ownerEntity / reusedBy / sourceAggregate / targetAggregate 引用的 id 必须真实存在于本次输出中。
- expression 用简单表达式（AND / OR / == / >= / !），不要写自然语言。
- 数据结构里不要出现空数组以外的占位符。`

function suiteIdFrom(text: string): string {
  const s = String(text || '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 40)
  return s || 'generated-suite'
}

export interface GenerateSuiteOptions {
  topic: string
  /** 之前的对话（用于多轮细化） */
  history?: Array<{ role: 'user' | 'assistant'; content: string }>
  frameworkId?: string
  /** 用户在面板里显式选择的模型；缺省用 DSH 默认模型 */
  provider?: string
  model?: string
}

export interface GenerateSuiteResult {
  suiteId: string
  domain: string
  summary: string
  entityCount: number
  relationCount: number
  files: string[]
  imported: boolean
  fileErrors?: Array<{ file: string; error: string }>
  importError?: string
  notImportedReason?: string
}

/** 调用系统模型生成 M1/M2/M3 模型，写入 datasource 并立即解析导入 */
export async function generateSuite(opts: GenerateSuiteOptions): Promise<GenerateSuiteResult> {
  const topic = String(opts.topic || '').trim()
  if (!topic) throw new Error('请先输入要生成的套件主题')

  const history = (opts.history ?? []).slice(-6)
  const messages: RequestMsg[] = [
    ...history.map(h => ({ role: h.role, content: [{ type: 'text' as const, text: h.content.slice(0, 4000) }] })),
    { role: 'user', content: [{ type: 'text', text: `请为以下主题生成完整套件模型：${topic}` }] },
  ]

  const content = await callSystemLlm(SYSTEM_PROMPT, messages, { provider: opts.provider, model: opts.model })
  const data = tryParseJson(content)

  const domain = String(data?.domain || topic)
  const m1 = data?.m1 && typeof data.m1 === 'object' ? { model_type: 'OBJECT', version: '1.0', domain, ...data.m1 } : null
  const m2 = data?.m2 && typeof data.m2 === 'object' ? { model_type: 'BEHAVIOR', version: '1.0', domain, ...data.m2 } : null
  const m3 = data?.m3 && typeof data.m3 === 'object' ? { model_type: 'RULE', version: '1.0', domain, ...data.m3 } : null
  if (!m1 || !Array.isArray(m1.aggregates) || m1.aggregates.length === 0) {
    throw new Error('模型输出缺少 m1.aggregates（对象模型），请重试或把主题描述得更具体')
  }

  const files: Array<{ path: string; content: string }> = []
  const modelFiles: string[] = []
  if (m1) { files.push({ path: 'm1-object-model.yaml', content: yaml.dump(m1, { lineWidth: 140 }) }); modelFiles.push('m1-object-model.yaml') }
  if (m2) { files.push({ path: 'm2-behavior-model.yaml', content: yaml.dump(m2, { lineWidth: 140 }) }); modelFiles.push('m2-behavior-model.yaml') }
  if (m3) { files.push({ path: 'm3-rule-model.yaml', content: yaml.dump(m3, { lineWidth: 140 }) }); modelFiles.push('m3-rule-model.yaml') }

  const baseId = suiteIdFrom(data?.suiteId || domain)
  const manifest = {
    model_type: 'MANIFEST',
    version: '1.0',
    domain,
    project: baseId,
    generated: true,
    generatedAt: new Date().toISOString(),
    model_files: modelFiles,
  }
  files.unshift({ path: 'manifest.json', content: JSON.stringify(manifest, null, 2) })

  // 同名目录已存在时自动加后缀，避免覆盖用户已有套件
  let lastErr: unknown = null
  for (let i = 0; i < 20; i++) {
    const suiteId = i === 0 ? baseId : `${baseId}-${i + 1}`
    try {
      const res: UploadSuiteResult = await uploadSuiteDatasource({
        suiteId, files, frameworkId: opts.frameworkId,
      })
      const meta = res.imported ? await metaOf(suiteId) : { entityCount: 0, relationCount: 0 }
      return {
        suiteId,
        domain,
        summary: String(data?.summary || ''),
        entityCount: meta.entityCount,
        relationCount: meta.relationCount,
        files: modelFiles,
        imported: res.imported,
        fileErrors: res.fileErrors,
        importError: res.importError,
        notImportedReason: res.notImportedReason,
      }
    } catch (err: any) {
      lastErr = err
      if (/已存在同名目录/.test(String(err?.message || ''))) continue
      throw err
    }
  }
  throw new Error(`生成失败：${(lastErr as any)?.message || lastErr}`)
}

async function metaOf(suiteId: string): Promise<{ entityCount: number; relationCount: number }> {
  try {
    const s = await loadSuite(suiteId)
    return { entityCount: s?.meta.entityCount ?? 0, relationCount: s?.meta.relationCount ?? 0 }
  } catch { return { entityCount: 0, relationCount: 0 } }
}
