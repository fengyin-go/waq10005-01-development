/**
 * 报错定位：严格按浏览器报告自带的发布版本匹配内部诊断包。
 *
 * 关键规则（值班场景）：
 * 1. 只看报告里的 releaseVersion，绝不使用登记本的 currentVersion ——
 *    回退到旧版公开包后，新版/旧版的迟到报告都各按各的原发布诊断。
 * 2. 同版本诊断包缺失（还在生成、发布中断、尚未送达）→ pending「待诊断」，
 *    不允许拿相邻版本的包凑数，避免误判。
 * 3. 待诊断不阻塞运营概览和简报发布：定位结论与发布登记解耦。
 */
import type {
  BrowserErrorReport,
  DiagnosisResult,
  ReleaseRegistry,
} from './types'

/** sourcemap 解析由 Node 侧（source-map-js）适配，领域层只依赖这个接口。 */
export interface SourceLocator {
  /**
   * 在指定版本的内部诊断包里，按压缩产物文件名与行列定位源码。
   * 找不到对应 map 或帧时返回 null。
   */
  locate(
    version: string,
    frame: { source?: string; line?: number; column?: number },
  ):
    | { source: string; line: number; column: number; name?: string; mapFile: string }
    | null
}

const PAGE_LABEL: Record<BrowserErrorReport['page'], string> = {
  'bulletin-save': '简报保存',
  overview: '运营概览',
  unknown: '未知页面',
}

function baseResult(report: BrowserErrorReport): DiagnosisResult {
  return {
    reportId: report.reportId,
    releaseVersion: report.releaseVersion,
    page: report.page,
    status: 'pending',
    reason: '',
  }
}

/** 诊断单条报告。 */
export function diagnoseReport(
  registry: ReleaseRegistry,
  report: BrowserErrorReport,
  locator: SourceLocator,
): DiagnosisResult {
  const result = baseResult(report)
  const pageLabel = PAGE_LABEL[report.page]

  if (!report.releaseVersion) {
    result.status = 'unresolvable'
    result.reason = '报告未携带发布版本，无法判断来自哪次发布'
    return result
  }
  if (typeof report.line !== 'number' || typeof report.column !== 'number') {
    result.status = 'unresolvable'
    result.reason = `报告缺少行列信息，无法在 ${report.releaseVersion} 的诊断包中定位（${pageLabel}）`
    return result
  }

  const record = registry.releases.find((item) => item.version === report.releaseVersion)
  if (!record) {
    result.reason =
      `待诊断：${pageLabel}的报错来自发布 ${report.releaseVersion}，` +
      '登记本中暂无该版本，内部诊断包尚未送达'
    return result
  }

  // 注意：这里刻意不读 registry.currentVersion，回退不影响旧报错的归属。
  if (record.internalPackage.status !== 'ready') {
    const building = record.status === 'building'
    result.reason =
      `待诊断：${pageLabel}的报错来自发布 ${report.releaseVersion}，` +
      (building ? '该版本内部诊断包仍在生成中' : '该版本内部诊断包缺失（发布可能中断）') +
      '，收到同版本诊断包后可重新定位'
    return result
  }

  const location = locator.locate(report.releaseVersion, {
    source: report.source,
    line: report.line,
    column: report.column,
  })
  if (!location) {
    // 同版本包在，但这一帧解析不出来：仍是待诊断，不能换包。
    result.reason =
      `待诊断：发布 ${report.releaseVersion} 的诊断包中找不到与报错帧匹配的 sourcemap` +
      `（${pageLabel}，${report.source ?? '未知文件'}:${report.line}:${report.column}）`
    return result
  }

  result.status = 'located'
  result.location = location
  result.reason =
    `已定位：${pageLabel}的报错来自发布 ${report.releaseVersion}，` +
    `源码位置 ${location.source}:${location.line}:${location.column}` +
    `（依据同版本内部诊断包 ${location.mapFile}）`
  return result
}

/** 批量诊断；任一报告待诊断都不影响其他报告，也不影响发布流程。 */
export function diagnoseAll(
  registry: ReleaseRegistry,
  locator: SourceLocator,
  reports: BrowserErrorReport[] = registry.reports,
): DiagnosisResult[] {
  return reports.map((report) => diagnoseReport(registry, report, locator))
}
