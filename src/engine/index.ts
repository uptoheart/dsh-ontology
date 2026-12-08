/**
 * dsh-ontology 引擎 SDK。
 *
 * 派生插件（dsh-ontology-fde / dsh-ontology-safety / dsh-ontology-jeesite-dev）
 * 通过 `dsh-ontology/engine` 复用套件、流程、知识图谱与模型调用能力，
 * 不直接依赖 src 内部路径。
 */

// ─────────────── 数据层：套件 / 图谱 / 流程 / 访谈 ───────────────

export {
  resolveDatastorageRoot,
  getStorageRoot,
  listImportedSuites,
  loadSuite,
  saveSuite,
  saveAnnotations,
  setSuiteFramework,
  setSuiteFrameworks,
  createEmptySuite,
  uploadSuiteDatasource,
  importFromDatasource,
  assembleGraph,
  buildGlobalOntology,
  assembleGlobalGraph,
  computeCoverage,
  computeProcessCoverage,
  listFlowcharts,
  getFlowchart,
  saveFlowchart,
  listFlowchartsForSuite,
  deriveFlowRelations,
  loadSuiteWithDerived,
  deleteFlowchart,
  deleteSuite,
  deleteEntity,
  listInterviews,
  saveInterview,
  deleteInterview,
  deriveInterviewRelations,
  computeCrudMatrix,
  createEntitiesBatch,
  buildFlowDraftFromInterviews,
  listFrameworks,
  loadUserFrameworksIntoRegistry,
  saveUserFramework,
  buildExport,
  exportPackage,
  importPackage,
} from '../datastore.js'

export type {
  CreateSuiteInput,
  UploadedFile,
  UploadSuiteInput,
  UploadSuiteResult,
  ImportResult,
  BuildGlobalOptions,
  DeleteSuiteResult,
  BatchEntityInput,
  ExportKind,
  ExportPayload,
  PackageImportResult,
} from '../datastore.js'

// ─────────────── 框架与解析 ───────────────

export {
  getBuiltinFramework,
  listBuiltinFrameworks,
  deriveOntologyCode,
  deriveApqcCode,
  parseApqcCode,
  registerFramework,
  unregisterFramework,
  validateFrameworkDefinition,
  findNodeByCode,
  flattenNodes,
  collectLeafNodes,
  DEFAULT_NEW_SUITE_FW,
  LEGACY_DEFAULT_FW,
} from '../builtin-frameworks.js'

export {
  resolveDatasourceRoot,
  discoverSuites,
  parseSuite,
  classifyDomain,
} from '../ontology-parser.js'

// ─────────────── 领域对齐 ───────────────

export { getDomainDictionary } from '../domain/standard-domains.js'
export { reconcileSuite, applyDomainMappings } from '../domain/reconcile.js'

// ─────────────── 模型调用 ───────────────

export {
  getLlmStatus,
  listModelCatalog,
  generateSuite,
  callModel,
  aiLog,
} from '../ai.js'

export type {
  LlmStatus,
  LlmModelOption,
  LlmCatalogEntry,
  GenerateSuiteOptions,
  GenerateSuiteResult,
  ModelMessage,
} from '../ai.js'

// ─────────────── 应用包注册 ───────────────

export {
  registerAppPack,
  unregisterAppPack,
  getAppPack,
  listAppPacks,
  listAppSummaries,
  appIdOfSuite,
  DEFAULT_APP_ID,
} from '../kernel/app-registry.js'

export type { AppPack, AppSummary, KindMeta, RelationMeta, ViewDeclaration } from '../kernel/types.js'

// ─────────────── HTTP 服务与工具 ───────────────

export {
  createPluginServer,
  parseUrl,
  extractParamNames,
  matchRoute,
  serveHtmlFile,
  sendJson,
  sendHtml,
  sendOptions,
  readJsonBody,
} from '../server-factory.js'

export type { RouteDef, RouteHandler, PluginServerOptions } from '../server-factory.js'

// ─────────────── 共享类型（实体 / 关系 / 覆盖度 / 流程图 / 访谈） ───────────────

export * from '../shared-types.js'
