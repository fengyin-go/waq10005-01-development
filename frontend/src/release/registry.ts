/**
 * 发布登记本：纯函数状态机。
 * - 两次发布请求重叠时各自带版本号独立登记，互不覆盖。
 * - 中断恢复只推进 building 记录，不碰已完成的历史发布。
 * - 回退只移动 currentVersion 指针，历史发布与报告原样保留。
 */
import type {
  BrowserErrorReport,
  ErrorPage,
  PackageInfo,
  ReleaseRecord,
  ReleaseRegistry,
  ReleaseStatus,
} from './types'

const EMPTY_PACKAGE: PackageInfo = { status: 'absent', sourcemapCount: 0, entries: [] }

export function emptyRegistry(): ReleaseRegistry {
  return { releases: [], currentVersion: null, reports: [] }
}

function clone<T>(value: T): T {
  return JSON.parse(JSON.stringify(value)) as T
}

export function findRelease(registry: ReleaseRegistry, version: string): ReleaseRecord | undefined {
  return registry.releases.find((item) => item.version === version)
}

/**
 * 登记一次新发布。同版本重复登记且仍在 building 时返回原记录（重叠请求复用），
 * 已结束的同版本登记拒绝创建，避免覆盖历史发布。
 */
export function registerRelease(
  registry: ReleaseRegistry,
  input: { version: string; buildId: string; createdAt: number },
): { registry: ReleaseRegistry; record: ReleaseRecord; reused: boolean } {
  const existing = findRelease(registry, input.version)
  if (existing) {
    if (existing.status === 'building') {
      return { registry: clone(registry), record: clone(existing), reused: true }
    }
    throw new Error(`发布版本 ${input.version} 已存在且状态为 ${existing.status}，不能重复登记`)
  }
  const record: ReleaseRecord = {
    version: input.version,
    buildId: input.buildId,
    status: 'building',
    createdAt: input.createdAt,
    // 构建刚开始：两个包都还没成型。
    publicPackage: { ...EMPTY_PACKAGE },
    internalPackage: { ...EMPTY_PACKAGE },
  }
  const next: ReleaseRegistry = {
    ...clone(registry),
    releases: [...clone(registry.releases), record],
  }
  return { registry: next, record, reused: false }
}

/** 构建中断：把 building 记录标记为 failed 并附原因，已生成的部分包状态保留。 */
export function markReleaseFailed(
  registry: ReleaseRegistry,
  version: string,
  reason: string,
  at: number,
): ReleaseRegistry {
  return mapRecord(registry, version, (record) => ({
    ...record,
    status: 'failed',
    finishedAt: at,
    failureReason: reason,
  }))
}

/**
 * 发布完成：登记两个交付包的实际内容并置为 ready，同时更新线上版本指针。
 * 公开包必须没有 sourcemap，内部包必须带 sourcemap，违反则拒绝，防止错包出门。
 */
export function markReleaseReady(
  registry: ReleaseRegistry,
  input: {
    version: string
    at: number
    publicPackage: PackageInfo
    internalPackage: PackageInfo
  },
): ReleaseRegistry {
  if (input.publicPackage.status !== 'ready' || input.publicPackage.sourcemapCount !== 0) {
    throw new Error(`公开发布包 ${input.version} 必须完整且不含 sourcemap`)
  }
  if (input.internalPackage.status !== 'ready' || input.internalPackage.sourcemapCount === 0) {
    throw new Error(`内部诊断包 ${input.version} 必须完整且包含 sourcemap`)
  }
  const updated = mapRecord(registry, input.version, (record) => ({
    ...record,
    status: 'ready' satisfies ReleaseStatus,
    finishedAt: input.at,
    failureReason: undefined,
    publicPackage: clone(input.publicPackage),
    internalPackage: clone(input.internalPackage),
  }))
  return { ...updated, currentVersion: input.version }
}

/**
 * 中断恢复：只允许把 building 记录重新推进。
 * 返回需要补做的包；若记录已结束则原样返回，不重复处理历史发布。
 */
export function planRecovery(
  registry: ReleaseRegistry,
  version: string,
): {
  record: ReleaseRecord
  rebuild: boolean
  missing: Array<'public' | 'internal'>
} {
  const record = findRelease(registry, version)
  if (!record) {
    throw new Error(`登记本里找不到发布版本 ${version}，无法恢复`)
  }
  if (record.status !== 'building') {
    return { record: clone(record), rebuild: false, missing: [] }
  }
  const missing: Array<'public' | 'internal'> = []
  if (record.publicPackage.status !== 'ready') missing.push('public')
  if (record.internalPackage.status !== 'ready') missing.push('internal')
  // 包一个都没落地说明构建本身没走完，需要整体重建。
  return { record: clone(record), rebuild: missing.length === 2, missing }
}

/**
 * 回退到上一次完整的公开发布包：只移动 currentVersion 指针。
 * 旧浏览器报错仍按报告自带的原版本诊断，因此这里绝不改动任何历史记录与报告。
 */
export function rollbackTo(registry: ReleaseRegistry, targetVersion: string): ReleaseRegistry {
  const target = findRelease(registry, targetVersion)
  if (!target) {
    throw new Error(`回退目标版本 ${targetVersion} 不存在`)
  }
  if (target.status !== 'ready' || target.publicPackage.status !== 'ready') {
    throw new Error(`回退目标版本 ${targetVersion} 不是完整的公开发布包`)
  }
  return { ...clone(registry), currentVersion: targetVersion }
}

const PAGE_VALUES: readonly ErrorPage[] = ['bulletin-save', 'overview', 'unknown']

/**
 * 接收一条浏览器报错。报告必须带发布版本；迟到、乱序都可以，按 occurredAt 原样保存。
 * 校验失败抛错，由采集/CLI 层决定如何回执，不静默吞掉。
 */
export function ingestReport(
  registry: ReleaseRegistry,
  report: BrowserErrorReport,
): ReleaseRegistry {
  if (!report.releaseVersion || typeof report.releaseVersion !== 'string') {
    throw new Error('浏览器报错缺少发布版本，无法归属到具体发布')
  }
  if (!PAGE_VALUES.includes(report.page)) {
    throw new Error(`浏览器报错的页面标识无法识别：${String(report.page)}`)
  }
  if (!report.reportId) {
    throw new Error('浏览器报错缺少报告编号')
  }
  if (registry.reports.some((item) => item.reportId === report.reportId)) {
    // 重发的同一份报告幂等忽略，不重复入册。
    return clone(registry)
  }
  return { ...clone(registry), reports: [...clone(registry.reports), clone(report)] }
}

function mapRecord(
  registry: ReleaseRegistry,
  version: string,
  mapper: (record: ReleaseRecord) => ReleaseRecord,
): ReleaseRegistry {
  const index = registry.releases.findIndex((item) => item.version === version)
  if (index < 0) {
    throw new Error(`登记本里找不到发布版本 ${version}`)
  }
  const releases = clone(registry.releases)
  releases[index] = mapper(clone(releases[index]))
  return { ...clone(registry), releases }
}
