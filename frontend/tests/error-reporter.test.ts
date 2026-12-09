import { beforeEach, describe, expect, it } from 'vitest'

import { ErrorReporter, detectPage } from '@/release/error-reporter'
import { RELEASE_BUILD_ID, RELEASE_VERSION } from '@/release/release-meta'

class MemoryStorage {
  private data = new Map<string, string>()

  get length(): number {
    return this.data.size
  }

  getItem(key: string): string | null {
    return this.data.has(key) ? this.data.get(key)! : null
  }
  setItem(key: string, value: string): void {
    this.data.set(key, value)
  }
  removeItem(key: string): void {
    this.data.delete(key)
  }
  clear(): void {
    this.data.clear()
  }
  key(index: number): string | null {
    return [...this.data.keys()][index] ?? null
  }
}

function makeReporter(options: {
  storage?: Storage
  transport?: (url: string, body: string) => Promise<Response>
  now?: () => number
  autoFlush?: boolean
} = {}): ErrorReporter {
  return new ErrorReporter({
    storage: options.storage ?? (new MemoryStorage() as unknown as Storage),
    transport: options.transport,
    now: options.now,
    autoFlush: options.autoFlush ?? false,
    idFactory: (() => {
      let n = 0
      return () => `id-${++n}`
    })(),
  })
}

const okResponse = new Response(null, { status: 204 })

describe('浏览器报错采集', () => {
  beforeEach(() => {
    // 报告内的发布版本来自构建期注入常量。
    expect(RELEASE_VERSION).toBeTypeOf('string')
    expect(RELEASE_BUILD_ID).toBeTypeOf('string')
  })

  it('采集的报告携带发布版本、构建标识与页面信息', () => {
    const reporter = makeReporter()
    const report = reporter.capture({
      page: 'bulletin-save',
      message: '保存失败',
      source: 'desk-x.js',
      line: 3,
      column: 8,
    })
    expect(report.releaseVersion).toBe(RELEASE_VERSION)
    expect(report.buildId).toBe(RELEASE_BUILD_ID)
    expect(report.page).toBe('bulletin-save')
    expect(reporter.queuedReports()).toHaveLength(1)
  })

  it('投递中断时报告保留在本地队列，恢复 flush 后补送成功', async () => {
    const storage = new MemoryStorage() as unknown as Storage
    let online = false
    const transport = async (): Promise<Response> => {
      if (!online) throw new Error('network down')
      return okResponse
    }
    const reporter = makeReporter({ storage, transport })

    reporter.capture({ page: 'overview', message: '概览渲染异常' })
    await reporter.flush()
    expect(reporter.queuedReports()).toHaveLength(1) // 中断期间不丢

    // 模拟发布恢复：新实例从同一 localStorage 读回队列。
    online = true
    const recovered = makeReporter({ storage, transport })
    expect(recovered.queuedReports()).toHaveLength(1)
    const result = await recovered.flush()
    expect(result.sent).toBe(1)
    expect(recovered.queuedReports()).toHaveLength(0)
  })

  it('队列中前一条投递失败时，后续报告保留等待下次重放', async () => {
    const storage = new MemoryStorage() as unknown as Storage
    const calls: string[] = []
    const transport = async (_url: string, body: string): Promise<Response> => {
      calls.push(body)
      if (calls.length === 1) return new Response(null, { status: 503 })
      return okResponse
    }
    const reporter = makeReporter({ storage, transport })
    reporter.capture({ page: 'overview', message: '第一条' })
    reporter.capture({ page: 'bulletin-save', message: '第二条' })
    await reporter.flush()
    expect(reporter.queuedReports()).toHaveLength(2)

    const result = await reporter.flush()
    expect(result.sent).toBe(2)
    expect(reporter.queuedReports()).toHaveLength(0)
  })

  it('存储不可用时采集不抛错，业务页面不受影响', () => {
    const reporter = new ErrorReporter({
      storage: {
        getItem: () => {
          throw new Error('storage blocked')
        },
        setItem: () => {
          throw new Error('storage blocked')
        },
      } as unknown as Storage,
    })
    expect(() => reporter.capture({ page: 'unknown', message: 'x' })).not.toThrow()
    expect(reporter.queuedReports()).toEqual([])
  })

  it('页面识别覆盖两个入口', () => {
    expect(detectPage('https://example.com/desk.html')).toBe('bulletin-save')
    expect(detectPage('https://example.com/')).toBe('overview')
    expect(detectPage('https://example.com/article')).toBe('unknown')
  })
})
