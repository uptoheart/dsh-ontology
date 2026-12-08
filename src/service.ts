import {
  listImportedSuites,
  loadSuite,
  saveSuite,
  deleteSuite,
  createEmptySuite,
  listFlowcharts,
  getFlowchart,
  saveFlowchart,
  listFlowchartsForSuite,
  listInterviews,
  saveInterview,
  assembleGraph,
  computeCoverage,
  computeProcessCoverage,
  exportPackage,
  importPackage,
  getStorageRoot,
  listFrameworks,
  getBuiltinFramework,
  registerAppPack,
  listAppSummaries,
  callModel,
} from './engine/index.js'
import type {
  SuiteData,
  OntologySuiteMeta,
  GraphData,
  CoverageMatrix,
  ProcessCoverageMatrix,
  FlowchartData,
  FlowchartMeta,
  InterviewRecord,
  FrameworkDefinition,
  AppPack,
  ModelMessage,
} from './engine/index.js'

/**
 * 底座对外服务契约（`ctx.dshOntology`）。
 *
 * 派生插件通过 cordis 的 inject: ['dshOntology'] 获取本对象，
 * 只依赖稳定的方法签名，不感知底座内部实现与文件布局。
 */
export interface OntologyServiceApi {
  /** 契约版本：不兼容变更时递增 */
  apiVersion: number

  // ── 套件 ──
  listSuites(appId?: string): Promise<OntologySuiteMeta[]>
  loadSuite(suiteId: string): Promise<SuiteData | null>
  saveSuite(suiteId: string, data: SuiteData): Promise<void>
  deleteSuite(suiteId: string, opts?: { deleteSource?: boolean }): Promise<unknown>
  createSuite(input: Parameters<typeof createEmptySuite>[0]): Promise<SuiteData>

  // ── 流程 ──
  listFlowcharts(): Promise<FlowchartMeta[]>
  getFlowchart(id: string): Promise<FlowchartData | null>
  saveFlowchart(input: Parameters<typeof saveFlowchart>[0]): Promise<FlowchartData>
  listFlowchartsForSuite(suiteId: string): Promise<FlowchartData[]>
  listFrameworks(): Promise<FrameworkDefinition[]>
  getFramework(id: string): FrameworkDefinition | null

  // ── 访谈 ──
  listInterviews(suiteId: string): Promise<InterviewRecord[]>
  saveInterview(suiteId: string, input: Parameters<typeof saveInterview>[1]): Promise<InterviewRecord>

  // ── 图谱与覆盖度 ──
  assembleGraph(suite: SuiteData): GraphData
  computeCoverage(suite: SuiteData, frameworkId: string): CoverageMatrix
  computeProcessCoverage(
    suite: SuiteData,
    flows: FlowchartData[],
    frameworkId: string,
    interviews?: InterviewRecord[],
  ): ProcessCoverageMatrix

  // ── 现场数据包 ──
  exportPackage(suiteId: string): Promise<{ filename: string; content: string } | null>
  importPackage(input: unknown): Promise<unknown>

  // ── 基础设施 ──
  getStorageRoot(): Promise<string>
  callModel(
    system: string,
    messages: ModelMessage[],
    override?: { provider?: string; model?: string },
  ): Promise<string>

  // ── 应用包 ──
  registerAppPack(pack: AppPack): void
  listApps(): ReturnType<typeof listAppSummaries>
}

/** 构造底座服务实例（幂等：只读委托，无内部状态） */
export function createOntologyService(): OntologyServiceApi {
  return {
    apiVersion: 1,

    listSuites: appId => listImportedSuites(appId),
    loadSuite,
    saveSuite,
    deleteSuite: (suiteId, opts) => deleteSuite(suiteId, opts),
    createSuite: input => createEmptySuite(input),

    listFlowcharts,
    getFlowchart,
    saveFlowchart,
    listFlowchartsForSuite,
    listFrameworks,
    getFramework: id => getBuiltinFramework(id),

    listInterviews,
    saveInterview,

    assembleGraph,
    computeCoverage,
    computeProcessCoverage,

    exportPackage,
    importPackage,

    getStorageRoot,
    callModel,

    registerAppPack,
    listApps: () => listAppSummaries(),
  }
}
