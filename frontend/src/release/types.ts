/**
 * 值班发布与内部诊断的领域类型。
 * 这一层不碰文件系统与浏览器 API，便于在 node 环境下做纯逻辑单测。
 */

/** 发布生命周期：building 生成中 → ready 完整发布 / failed 中断失败。 */
export type ReleaseStatus = 'building' | 'ready' | 'failed'

/** 单个交付包的状态；internal 包还在生成时为 absent。 */
export type PackageStatus = 'ready' | 'absent'

/** 报错来自哪个入口页面。 */
export type ErrorPage = 'bulletin-save' | 'overview' | 'unknown'

/** 诊断结论状态。 */
export type DiagnosisStatus =
  | 'located' // 已用同版本内部诊断包定位到源码位置
  | 'pending' // 同版本诊断包尚不可用，等待诊断（绝不跨版本误判）
  | 'unresolvable' // 报告本身没有可用的版本/位置信息

/** 浏览器上报的一条错误报告。 */
export interface BrowserErrorReport {
  /** 产生错误的那次发布版本，由构建期注入的 __RELEASE_VERSION__ 带上。 */
  releaseVersion: string
  /** 构建标识，用于核对同一次构建。 */
  buildId?: string
  /** 出错页面：简报保存 / 运营概览。 */
  page: ErrorPage
  message: string
  /** 报错栈里最靠近业务代码的那一帧（压缩产物文件名、行列）。 */
  source?: string
  line?: number
  column?: number
  /** 浏览器采集时间（毫秒时间戳），迟到报告也保留原始时间。 */
  occurredAt: number
  /** 采集侧生成的报告编号，便于值班核对。 */
  reportId: string
}

export interface PackageInfo {
  status: PackageStatus
  /** 包内 sourcemap 数量；公开包恒为 0，内部包 > 0。 */
  sourcemapCount: number
  /** 包内入口 HTML（index.html / desk.html）。 */
  entries: string[]
}

/** 一次发布在登记本里的记录。 */
export interface ReleaseRecord {
  version: string
  buildId: string
  status: ReleaseStatus
  createdAt: number
  finishedAt?: number
  publicPackage: PackageInfo
  internalPackage: PackageInfo
  /** 发布中断时留下的原因，恢复后仍可追溯。 */
  failureReason?: string
}

export interface ReleaseRegistry {
  /** 全部版本，按登记顺序保存；诊断只按报告自带版本精确命中，与顺序无关。 */
  releases: ReleaseRecord[]
  /** 当前线上指向的公开发布版本；回退只改这个指针，旧报告仍按原发布诊断。 */
  currentVersion: string | null
  /** 已接收的浏览器报错报告，持久化保存，发布中断也不丢。 */
  reports: BrowserErrorReport[]
}

/** 诊断输出。 */
export interface DiagnosisResult {
  reportId: string
  releaseVersion: string
  page: ErrorPage
  status: DiagnosisStatus
  /** status=located 时，内部诊断包给出的源码位置。 */
  location?: {
    source: string
    line: number
    column: number
    name?: string
    /** 来源 sourcemap 的包内路径，证明用的是同版本诊断包。 */
    mapFile: string
  }
  /** 人类可读说明，值班人员直接看这条。 */
  reason: string
}
