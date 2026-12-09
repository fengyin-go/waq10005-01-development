import { describe, expect, it } from 'vitest'

import {
  emptyRegistry,
  findRelease,
  ingestReport,
  markReleaseFailed,
  markReleaseReady,
  planRecovery,
  registerRelease,
  rollbackTo,
} from '@/release/registry'
import type { BrowserErrorReport, PackageInfo, ReleaseRegistry } from '@/release/types'

const READY_PUBLIC: PackageInfo = {
  status: 'ready',
  sourcemapCount: 0,
  entries: ['index.html', 'desk.html'],
}
const READY_INTERNAL: PackageInfo = {
  status: 'ready',
  sourcemapCount: 3,
  entries: ['index.html', 'desk.html'],
}

function readyPackage(version: string, at = 1000): ReleaseRegistry {
  const registered = registerRelease(emptyRegistry(), {
    version,
    buildId: `build-${version}`,
    createdAt: at,
  }).registry
  return markReleaseReady(registered, {
    version,
    at: at + 10,
    publicPackage: READY_PUBLIC,
    internalPackage: READY_INTERNAL,
  })
}

function report(overrides: Partial<BrowserErrorReport> = {}): BrowserErrorReport {
  return {
    releaseVersion: '1.0.0',
    buildId: 'build-1.0.0',
    page: 'bulletin-save',
    message: '保存简报失败',
    source: 'desk-abc.js',
    line: 7,
    column: 12,
    occurredAt: 2000,
    reportId: `r-${Math.random()}`,
    ...overrides,
  }
}

describe('发布登记本', () => {
  it('新发布先登记为 building，两个交付包都未成型', () => {
    const { record, reused } = registerRelease(emptyRegistry(), {
      version: '1.0.0',
      buildId: 'b1',
      createdAt: 1,
    })
    expect(reused).toBe(false)
    expect(record.status).toBe('building')
    expect(record.publicPackage.status).toBe('absent')
    expect(record.internalPackage.status).toBe('absent')
  })

  it('重叠的同版本发布请求复用 building 记录，不产生重复发布', () => {
    const first = registerRelease(emptyRegistry(), {
      version: '2.0.0',
      buildId: 'b2',
      createdAt: 1,
    })
    const second = registerRelease(first.registry, {
      version: '2.0.0',
      buildId: 'b2',
      createdAt: 2,
    })
    expect(second.reused).toBe(true)
    expect(second.registry.releases).toHaveLength(1)
  })

  it('已结束的同版本不能重复登记', () => {
    const registry = readyPackage('1.0.0')
    expect(() =>
      registerRelease(registry, { version: '1.0.0', buildId: 'x', createdAt: 1 }),
    ).toThrow(/不能重复登记/)
  })

  it('公开发布包必须 0 个 sourcemap，内部诊断包必须带 sourcemap', () => {
    const registered = registerRelease(emptyRegistry(), {
      version: '1.0.0',
      buildId: 'b1',
      createdAt: 1,
    }).registry
    expect(() =>
      markReleaseReady(registered, {
        version: '1.0.0',
        at: 2,
        publicPackage: { ...READY_PUBLIC, sourcemapCount: 1 },
        internalPackage: READY_INTERNAL,
      }),
    ).toThrow(/不含 sourcemap/)
    expect(() =>
      markReleaseReady(registered, {
        version: '1.0.0',
        at: 2,
        publicPackage: READY_PUBLIC,
        internalPackage: { ...READY_INTERNAL, sourcemapCount: 0 },
      }),
    ).toThrow(/包含 sourcemap/)
  })

  it('发布完成后线上指针指向新版本', () => {
    const registry = readyPackage('1.0.0')
    expect(registry.currentVersion).toBe('1.0.0')
    const two = markReleaseReady(
      registerRelease(registry, { version: '2.0.0', buildId: 'b2', createdAt: 1 }).registry,
      { version: '2.0.0', at: 2, publicPackage: READY_PUBLIC, internalPackage: READY_INTERNAL },
    )
    expect(two.currentVersion).toBe('2.0.0')
  })

  it('中断后 building 记录可恢复，缺失两个包时要求整体重建', () => {
    const registered = registerRelease(emptyRegistry(), {
      version: '1.0.0',
      buildId: 'b1',
      createdAt: 1,
    }).registry
    const plan = planRecovery(registered, '1.0.0')
    expect(plan.rebuild).toBe(true)
    expect(plan.missing).toEqual(['public', 'internal'])
  })

  it('已结束的发布不会被恢复流程重复处理', () => {
    const plan = planRecovery(readyPackage('1.0.0'), '1.0.0')
    expect(plan.rebuild).toBe(false)
    expect(plan.missing).toEqual([])
  })

  it('中断标记保留失败原因，恢复后仍可追溯', () => {
    const registered = registerRelease(emptyRegistry(), {
      version: '1.0.0',
      buildId: 'b1',
      createdAt: 1,
    }).registry
    const failed = markReleaseFailed(registered, '1.0.0', '构建进程被杀', 2)
    expect(findRelease(failed, '1.0.0')?.status).toBe('failed')
    expect(findRelease(failed, '1.0.0')?.failureReason).toBe('构建进程被杀')
  })

  it('回退只移动线上指针，历史发布与报错报告原样保留', () => {
    let registry = readyPackage('1.0.0', 100)
    registry = markReleaseReady(
      registerRelease(registry, { version: '2.0.0', buildId: 'b2', createdAt: 200 }).registry,
      { version: '2.0.0', at: 210, publicPackage: READY_PUBLIC, internalPackage: READY_INTERNAL },
    )
    registry = ingestReport(registry, report({ releaseVersion: '1.0.0', reportId: 'old-1' }))
    const rolled = rollbackTo(registry, '1.0.0')
    expect(rolled.currentVersion).toBe('1.0.0')
    expect(rolled.releases).toHaveLength(2)
    expect(rolled.reports).toHaveLength(1)
    expect(rolled.reports[0].releaseVersion).toBe('1.0.0')
  })

  it('不能回退到不完整的发布', () => {
    const registered = registerRelease(emptyRegistry(), {
      version: '9.9.9',
      buildId: 'b9',
      createdAt: 1,
    }).registry
    expect(() => rollbackTo(registered, '9.9.9')).toThrow(/不是完整/)
  })
})

describe('浏览器报错入册', () => {
  it('迟到、乱序报告按原始时间幂等入册', () => {
    let registry = readyPackage('1.0.0')
    registry = ingestReport(registry, report({ reportId: 'r1', occurredAt: 5000 }))
    registry = ingestReport(registry, report({ reportId: 'r2', occurredAt: 1000 }))
    expect(registry.reports.map((item) => item.reportId)).toEqual(['r1', 'r2'])
    const again = ingestReport(registry, report({ reportId: 'r1', occurredAt: 9 }))
    expect(again.reports).toHaveLength(2)
  })

  it('缺少发布版本的报告拒绝入册，避免归属不明的报错污染诊断', () => {
    expect(() =>
      ingestReport(readyPackage('1.0.0'), report({ releaseVersion: '', reportId: 'x' })),
    ).toThrow(/发布版本/)
  })

  it('无法识别的页面标识拒绝入册', () => {
    expect(() =>
      ingestReport(
        readyPackage('1.0.0'),
        report({ page: 'mystery-page' as BrowserErrorReport['page'], reportId: 'x' }),
      ),
    ).toThrow(/页面标识/)
  })
})
