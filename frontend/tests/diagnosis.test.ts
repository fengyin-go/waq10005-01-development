import { describe, expect, it } from 'vitest'

import { diagnoseAll, diagnoseReport, type SourceLocator } from '@/release/diagnosis'
import {
  emptyRegistry,
  ingestReport,
  markReleaseFailed,
  markReleaseReady,
  registerRelease,
  rollbackTo,
} from '@/release/registry'
import type { BrowserErrorReport, PackageInfo, ReleaseRegistry } from '@/release/types'

const PUBLIC: PackageInfo = {
  status: 'ready',
  sourcemapCount: 0,
  entries: ['index.html', 'desk.html'],
}
const INTERNAL: PackageInfo = {
  status: 'ready',
  sourcemapCount: 3,
  entries: ['index.html', 'desk.html'],
}

/** 假定位器：只为「命中版本」返回源码位置，可模拟同版本 map 缺失。 */
class FakeLocator implements SourceLocator {
  constructor(
    private readonly located: Map<
      string,
      { source: string; line: number; column: number; name?: string; mapFile: string }
    >,
  ) {}

  locate(version: string) {
    return this.located.get(version) ?? null
  }
}

function ready(version: string, registry: ReleaseRegistry = emptyRegistry()): ReleaseRegistry {
  const registered = registerRelease(registry, {
    version,
    buildId: `build-${version}`,
    createdAt: 1,
  }).registry
  return markReleaseReady(registered, {
    version,
    at: 2,
    publicPackage: PUBLIC,
    internalPackage: INTERNAL,
  })
}

function report(overrides: Partial<BrowserErrorReport> = {}): BrowserErrorReport {
  return {
    releaseVersion: '1.0.0',
    buildId: 'build-1.0.0',
    page: 'bulletin-save',
    message: '保存简报时报错',
    source: 'desk-abc.js',
    line: 7,
    column: 12,
    occurredAt: 100,
    reportId: `r-${Math.random()}`,
    ...overrides,
  }
}

function locatorFor(version: string): FakeLocator {
  return new FakeLocator(
    new Map([
      [
        version,
        {
          source: '../src/desk.ts',
          line: 18,
          column: 4,
          name: 'saveHandler',
          mapFile: 'desk-abc.js.map',
        },
      ],
    ]),
  )
}

describe('按发布版本严格诊断', () => {
  it('同版本内部诊断包可用时，定位到产生错误的那次发布', () => {
    const registry = ready('1.0.0')
    const result = diagnoseReport(registry, report(), locatorFor('1.0.0'))
    expect(result.status).toBe('located')
    expect(result.releaseVersion).toBe('1.0.0')
    expect(result.location).toMatchObject({ source: '../src/desk.ts', line: 18, column: 4 })
    expect(result.location?.mapFile).toBe('desk-abc.js.map')
  })

  it('运营概览页面的报错同样按版本定位，并保留页面标识', () => {
    const registry = ready('3.1.0')
    const result = diagnoseReport(
      registry,
      report({ releaseVersion: '3.1.0', page: 'overview', source: 'app-x.js' }),
      locatorFor('3.1.0'),
    )
    expect(result.status).toBe('located')
    expect(result.page).toBe('overview')
    expect(result.reason).toContain('运营概览')
  })

  it('同版本诊断包还在生成时显示待诊断，且不阻塞发布流程', () => {
    // 1.0.0 已发布；2.0.0 的发布请求重叠，内部诊断包仍在 building。
    let registry = ready('1.0.0')
    registry = registerRelease(registry, { version: '2.0.0', buildId: 'b2', createdAt: 3 }).registry
    const lateReport = report({ releaseVersion: '2.0.0', reportId: 'late-1' })
    registry = ingestReport(registry, lateReport)

    const result = diagnoseReport(registry, lateReport, locatorFor('2.0.0'))
    expect(result.status).toBe('pending')
    expect(result.reason).toContain('待诊断')
    expect(result.reason).toContain('2.0.0')
    expect(result.reason).toContain('仍在生成中')

    // 待诊断不阻塞：运营概览和简报发布对应的新发布仍可继续登记/完成。
    const completed = markReleaseReady(
      registerRelease(registry, { version: '2.1.0', buildId: 'b21', createdAt: 4 }).registry,
      { version: '2.1.0', at: 5, publicPackage: PUBLIC, internalPackage: INTERNAL },
    )
    expect(completed.currentVersion).toBe('2.1.0')
    // 补到同版本诊断包后，同一条报告重新诊断即 located，结论指向 2.0.0 而非任何新版本。
    const reDiagnosed = diagnoseReport(completed, lateReport, locatorFor('2.0.0'))
    expect(reDiagnosed.status).toBe('pending') // 2.0.0 仍 building，包没补齐前保持待诊断
  })

  it('发布中断导致同版本诊断包缺失时显示待诊断，恢复补齐后可定位', () => {
    let registry = registerRelease(emptyRegistry(), {
      version: '4.0.0',
      buildId: 'b4',
      createdAt: 1,
    }).registry
    registry = markReleaseFailed(registry, '4.0.0', '构建中断', 2)
    const errorReport = report({ releaseVersion: '4.0.0', reportId: 'broken-1' })
    registry = ingestReport(registry, errorReport)

    const pending = diagnoseReport(registry, errorReport, locatorFor('4.0.0'))
    expect(pending.status).toBe('pending')
    expect(pending.reason).toContain('缺失（发布可能中断）')

    // 恢复：同一版本（buildId 不变即同次发布）补齐两个包后重新诊断，得到源码位置。
    const recovered = markReleaseReady(registry, {
      version: '4.0.0',
      at: 3,
      publicPackage: PUBLIC,
      internalPackage: INTERNAL,
    })
    expect(recovered.currentVersion).toBe('4.0.0')
    const located = diagnoseReport(recovered, errorReport, locatorFor('4.0.0'))
    expect(located.status).toBe('located')
    expect(located.location?.source).toBe('../src/desk.ts')
  })

  it('登记本里完全没有该版本时也是待诊断，绝不拿相邻版本顶替', () => {
    const registry = ready('1.0.0')
    const stray = report({ releaseVersion: '9.9.9', reportId: 'stray' })
    const result = diagnoseReport(registry, stray, locatorFor('1.0.0'))
    expect(result.status).toBe('pending')
    expect(result.reason).toContain('9.9.9')
    // 假定位器里其实有 1.0.0 的 map，但结论绝不能落在 1.0.0 上。
    expect(result.location).toBeUndefined()
  })

  it('同版本包在但 map 解析不出该帧时保持待诊断，不换版本包', () => {
    const registry = ready('5.0.0')
    const emptyLocator = new FakeLocator(new Map())
    const result = diagnoseReport(registry, report({ releaseVersion: '5.0.0' }), emptyLocator)
    expect(result.status).toBe('pending')
    expect(result.reason).toContain('找不到与报错帧匹配的 sourcemap')
  })

  it('回退后旧浏览器报错仍按原发布诊断，不被刚回退下来的新版包误判', () => {
    // 1.0.0、2.0.0 先后完整发布，线上指向 2.0.0；2.0.0 的迟到报错在回退后才到。
    let registry = ready('1.0.0')
    registry = ready('2.0.0', registry)
    expect(registry.currentVersion).toBe('2.0.0')
    registry = rollbackTo(registry, '1.0.0')
    expect(registry.currentVersion).toBe('1.0.0')

    const oldReport = report({ releaseVersion: '1.0.0', reportId: 'old' })
    const newReport = report({ releaseVersion: '2.0.0', reportId: 'new', page: 'overview' })
    const locator = new FakeLocator(
      new Map([
        ['1.0.0', { source: '../src/old.ts', line: 1, column: 1, mapFile: 'old.js.map' }],
        ['2.0.0', { source: '../src/new.ts', line: 9, column: 9, mapFile: 'new.js.map' }],
      ]),
    )

    const [oldResult, newResult] = diagnoseAll(registry, locator, [oldReport, newReport])
    expect(oldResult.status).toBe('located')
    expect(oldResult.location?.source).toBe('../src/old.ts')
    expect(newResult.status).toBe('located')
    expect(newResult.releaseVersion).toBe('2.0.0')
    expect(newResult.location?.source).toBe('../src/new.ts')
    // 两条结论都没有跟随 currentVersion 指针漂移：
    // 新版报告在指针回退后仍归属 2.0.0，旧版报告归属 1.0.0。
    expect(newResult.releaseVersion).not.toBe(registry.currentVersion)
    expect(oldResult.releaseVersion).toBe(registry.currentVersion)
  })

  it('缺少行列信息的报告判定为不可解析，而不是乱猜版本', () => {
    const registry = ready('1.0.0')
    const result = diagnoseReport(
      registry,
      report({ line: undefined, column: undefined }),
      locatorFor('1.0.0'),
    )
    expect(result.status).toBe('unresolvable')
  })

  it('批量诊断中一条待诊断不影响其他报告定位', () => {
    let registry = ready('1.0.0')
    registry = registerRelease(registry, { version: '2.0.0', buildId: 'b2', createdAt: 3 }).registry
    const results = diagnoseAll(
      registry,
      locatorFor('1.0.0'),
      [
        report({ releaseVersion: '1.0.0', reportId: 'a' }),
        report({ releaseVersion: '2.0.0', reportId: 'b' }),
      ],
    )
    expect(results.map((item) => item.status)).toEqual(['located', 'pending'])
  })
})
