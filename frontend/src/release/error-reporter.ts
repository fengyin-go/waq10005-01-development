/**
 * 浏览器报错采集。
 *
 * 设计要点：
 * - 每条报告钉住构建期注入的发布版本与构建标识，迟到报告也能按原发布定位。
 * - 报告先落 localStorage 队列再投递：发布中断/网络中断后刷新页面，队列仍在，
 *   值班恢复后可手工或自动重放（replayQueuedReports），之前的浏览器报错不丢。
 * - 采集失败只吞自己的异常，绝不影响运营概览和简报发布等业务页面。
 */
import { RELEASE_BUILD_ID, RELEASE_VERSION } from './release-meta'
import type { BrowserErrorReport, ErrorPage } from './types'

const QUEUE_KEY = 'bulletin-desk:error-reports'
const DEFAULT_ENDPOINT = '/api/duty/error-reports'

type ReporterOptions = {
  endpoint?: string
  storage?: Storage
  /** 便于测试注入时间与编号。 */
  now?: () => number
  idFactory?: () => string
  /** 注入 fetch；默认用全局 fetch，测试可替换为假实现模拟中断。 */
  transport?: (url: string, body: string) => Promise<Response>
  /** capture 后是否自动后台投递，默认开启；测试可关掉改为手工 flush。 */
  autoFlush?: boolean
}

function defaultTransport(url: string, body: string): Promise<Response> {
  return fetch(url, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body,
    keepalive: true,
  })
}

export class ErrorReporter {
  private readonly endpoint: string
  private readonly storage: Storage | null
  private readonly now: () => number
  private readonly idFactory: () => string
  private readonly transport: (url: string, body: string) => Promise<Response>
  private readonly autoFlush: boolean
  private installed = false
  // 投递串行化：capture 触发的后台 flush 与手工 flush 共用同一条链，避免并发重放同一队列。
  private flushChain: Promise<{ sent: number; retained: number }> | null = null

  constructor(options: ReporterOptions = {}) {
    this.endpoint = options.endpoint ?? DEFAULT_ENDPOINT
    this.storage = options.storage ?? (typeof localStorage === 'undefined' ? null : localStorage)
    this.now = options.now ?? (() => Date.now())
    this.idFactory = options.idFactory ?? (() => createReportId(this.now()))
    this.transport = options.transport ?? defaultTransport
    this.autoFlush = options.autoFlush ?? true
  }

  /** 注册全局 error / unhandledrejection 监听；重复安装无副作用。 */
  install(): void {
    if (this.installed || typeof window === 'undefined') return
    this.installed = true
    window.addEventListener('error', (event) => {
      const frame = pickFrame(event.error)
      this.capture({
        page: detectPage(),
        message: event.message || '未捕获错误',
        source: frame?.source,
        line: frame?.line,
        column: frame?.column,
      })
    })
    window.addEventListener('unhandledrejection', (event) => {
      const reason = event.reason
      const frame = pickFrame(reason)
      this.capture({
        page: detectPage(),
        message: reason instanceof Error ? reason.message : String(reason),
        source: frame?.source,
        line: frame?.line,
        column: frame?.column,
      })
    })
  }

  /** 业务代码也可主动上报（例如保存简报的 catch 分支）。 */
  capture(input: {
    page: ErrorPage
    message: string
    source?: string
    line?: number
    column?: number
  }): BrowserErrorReport {
    const report: BrowserErrorReport = {
      releaseVersion: RELEASE_VERSION,
      buildId: RELEASE_BUILD_ID,
      page: input.page,
      message: input.message,
      source: input.source,
      line: input.line,
      column: input.column,
      occurredAt: this.now(),
      reportId: this.idFactory(),
    }
    this.enqueue(report)
    // 后台尝试投递；失败就留在队列里，等恢复后重放，不 await 阻塞业务。
    if (this.autoFlush) void this.flush()
    return report
  }
  /** 读取本地未投递的报告（发布中断恢复后值班人员可核对的就是这批）。 */
  queuedReports(): BrowserErrorReport[] {
    if (!this.storage) return []
    try {
      const raw = this.storage.getItem(QUEUE_KEY)
      const parsed: unknown = raw ? JSON.parse(raw) : []
      return Array.isArray(parsed) ? (parsed as BrowserErrorReport[]) : []
    } catch {
      return []
    }
  }

  /**
   * 重放队列：成功投递的报告出队，失败的保留。
   * 恢复发布后调用即可把中断前积压的浏览器报错补送到值班端。
   * 多次调用串行执行，返回的是最后一次重放的结果。
   */
  async flush(): Promise<{ sent: number; retained: number }> {
    // 正在投递时直接复用同一条链，杜绝两个 flush 并发操作同一队列。
    if (this.flushChain) return this.flushChain
    this.flushChain = this.runFlush()
    try {
      return await this.flushChain
    } finally {
      this.flushChain = null
    }
  }

  private async runFlush(): Promise<{ sent: number; retained: number }> {
    const queue = this.queuedReports()
    let sent = 0
    for (const report of queue) {
      try {
        const response = await this.transport(this.endpoint, JSON.stringify(report))
        if (!response.ok) break
        this.removeFromQueue(report.reportId)
        sent += 1
      } catch {
        // 投递通道还没恢复：剩余报告原样保留，等下一次 flush。
        break
      }
    }
    return { sent, retained: this.queuedReports().length }
  }

  private enqueue(report: BrowserErrorReport): void {
    if (!this.storage) return
    try {
      const queue = this.queuedReports()
      queue.push(report)
      this.storage.setItem(QUEUE_KEY, JSON.stringify(queue))
    } catch {
      // 存储不可用不应影响业务页面本身。
    }
  }

  private removeFromQueue(reportId: string): void {
    if (!this.storage) return
    const remaining = this.queuedReports().filter((item) => item.reportId !== reportId)
    this.storage.setItem(QUEUE_KEY, JSON.stringify(remaining))
  }
}

/** 根据当前 URL 判断报错页面；两个入口各自可识别。 */
export function detectPage(href: string = typeof location === 'undefined' ? '' : location.href): ErrorPage {
  if (href.includes('desk.html') || href.endsWith('/desk')) return 'bulletin-save'
  if (href === '' || href.endsWith('/') || href.includes('/overview') || href.includes('index.html')) {
    return 'overview'
  }
  return 'unknown'
}

function pickFrame(error: unknown): { source: string; line: number; column: number } | undefined {
  if (!(error instanceof Error) || !error.stack) return undefined
  const frame = error.stack.split('\n').find((line) => /:\d+:\d+/.test(line))
  if (!frame) return undefined
  const match = frame.match(/(?:at\s+)?(?:.*?\()?([^()\s]+):(\d+):(\d+)/)
  if (!match) return undefined
  return {
    source: match[1].split('/').pop() ?? match[1],
    line: Number(match[2]),
    column: Number(match[3]),
  }
}

let counter = 0
function createReportId(now: number): string {
  counter += 1
  return `err-${now}-${counter}-${Math.random().toString(36).slice(2, 8)}`
}

/** 全局单例，两个入口共用。 */
export const errorReporter = new ErrorReporter()
