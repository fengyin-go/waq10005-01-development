/**
 * 端到端：真实 vite 构建 + 双包交付 + source-map-js 定位 + 中断恢复 + 回退。
 * 构建较慢，单文件给 10 分钟超时；所有产物落在 os.tmpdir，不污染工作区。
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { existsSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { join, basename } from 'node:path'
import { tmpdir } from 'node:os'

import { SourceMapConsumer } from 'source-map-js'

import { createRelease, recoverRelease } from '../scripts/release'
import { acceptReport, loadRegistry, releaseHome, rollback } from '../scripts/release-store'
import { FileSystemSourceLocator } from '../scripts/sourcemap-locator'
import { countSourceMaps, walkFiles } from '../scripts/packaging'
import { diagnoseAll } from '@/release/diagnosis'
import type { BrowserErrorReport, ReleaseHome } from '@/release/types'

const root = join(
  tmpdir(),
  `release-e2e-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`,
)
const home: ReleaseHome = releaseHome(root)

function locateMap(internalDir: string, generatedBasename: string): string {
  const map = walkFiles(internalDir).find(
    (file) => file.endsWith('.map') && file.includes(generatedBasename),
  )
  if (!map) throw new Error(`内部诊断包中找不到 ${generatedBasename} 对应的 map`)
  return map
}

/** 从内部包的 map 里取一个真实存在的生成帧，模拟浏览器压缩栈（1:0 往往没有映射）。 */
function realFrameFromMap(
  internalDir: string,
  generatedBasename: string,
): { source: string; line: number; column: number } {
  const mapFile = locateMap(internalDir, generatedBasename)
  const payload = JSON.parse(readFileSync(mapFile, 'utf8')) as {
    mappings: string
    sources: string[]
    file?: string
  }
  expect(payload.mappings.length).toBeGreaterThan(0)
  const consumer = new SourceMapConsumer(payload)
  let frame: { generatedLine: number; generatedColumn: number } | null = null
  consumer.eachMapping((mapping) => {
    if (!frame && mapping.source) {
      frame = { generatedLine: mapping.generatedLine, generatedColumn: mapping.generatedColumn }
    }
  })
  if (!frame) throw new Error(`${mapFile} 中没有可定位的映射帧`)
  return {
    source: basename(payload.file ?? generatedBasename),
    line: frame.generatedLine,
    column: frame.generatedColumn,
  }
}

function makeReport(
  version: string,
  frame: { source: string; line: number; column: number },
  page: BrowserErrorReport['page'],
  id: string,
): BrowserErrorReport {
  return {
    releaseVersion: version,
    page,
    message: page === 'bulletin-save' ? '保存简报失败' : '运营概览渲染失败',
    source: frame.source,
    line: frame.line,
    column: frame.column,
    occurredAt: Date.now(),
    reportId: id,
  }
}

afterAll(() => {
  rmSync(root, { recursive: true, force: true })
})

describe('值班发布端到端', () => {
  it('两次发布各自产出公开包（0 map）与内部诊断包（3 map），两个入口均可打开', async () => {
    const first = await createRelease({ version: '2026.12.1', home })
    const second = await createRelease({ version: '2026.12.2', home })

    const registry = loadRegistry(home)
    expect(registry.releases.map((r) => r.version)).toEqual(['2026.12.1', '2026.12.2'])
    expect(registry.currentVersion).toBe('2026.12.2')

    for (const result of [first, second]) {
      const record = registry.releases.find((r) => r.version === result.version)!
      const publicDir = home.publicDir(record.version, record.buildId)
      const internalDir = home.internalDir(record.version, record.buildId)

      expect(countSourceMaps(publicDir)).toBe(0)
      expect(countSourceMaps(internalDir)).toBe(3)
      expect(existsSync(join(publicDir, 'index.html'))).toBe(true)
      expect(existsSync(join(publicDir, 'desk.html'))).toBe(true)
      // 入口 HTML 引用的 JS 资源在公开包内真实存在。
      for (const html of ['index.html', 'desk.html']) {
        const content = readFileSync(join(publicDir, html), 'utf8')
        const refs = [...content.matchAll(/(?:src|href)="(\/assets\/[^"]+)"/g)].map((m) => m[1])
        for (const ref of refs) {
          expect(existsSync(join(publicDir, ref.replace(/^\//, '')))).toBe(true)
        }
      }
      // 公开包不得泄露 sourceMappingURL。
      const leaked = walkFiles(publicDir)
        .filter((f) => /\.(js|css)$/.test(f))
        .filter((f) => readFileSync(f, 'utf8').includes('sourceMappingURL'))
      expect(leaked).toEqual([])
    }
  }, 600000)

  it('公开包构建注入了发布版本，两个入口页面都带版本戳', async () => {
    const registry = loadRegistry(home)
    const record = registry.releases.find((r) => r.version === '2026.12.2')!
    const publicDir = home.publicDir(record.version, record.buildId)
    // 版本常量可能被拆到任意 chunk（如 error-reporter 块），扫描全部公开 JS。
    const bundledWithVersion = walkFiles(publicDir)
      .filter((f) => f.endsWith('.js'))
      .some((f) => readFileSync(f, 'utf8').includes('2026.12.2'))
    expect(bundledWithVersion).toBe(true)
    expect(readFileSync(join(publicDir, 'index.html'), 'utf8')).toContain('release-version')
    expect(readFileSync(join(publicDir, 'desk.html'), 'utf8')).toContain('release-version')
  })

  it('迟到的旧版报错按原发布定位，新版诊断包生成中时报待诊断，恢复后仍可定位', async () => {
    const registry = loadRegistry(home)
    const v1 = registry.releases.find((r) => r.version === '2026.12.1')!
    const v2 = registry.releases.find((r) => r.version === '2026.12.2')!

    // 用两个版本内部包的真实 map 各取一帧，模拟两批浏览器报告。
    const deskFrameV1 = realFrameFromMap(
      home.internalDir(v1.version, v1.buildId),
      walkFiles(home.internalDir(v1.version, v1.buildId)).find((f) => /desk-.*\.js$/.test(f))!
        .split('/')
        .pop()!,
    )
    const appFrameV2 = realFrameFromMap(
      home.internalDir(v2.version, v2.buildId),
      walkFiles(home.internalDir(v2.version, v2.buildId)).find((f) => /app-.*\.js$/.test(f))!
        .split('/')
        .pop()!,
    )

    acceptReport(home, makeReport(v1.version, deskFrameV1, 'bulletin-save', 'e2e-old-desk'))
    acceptReport(home, makeReport(v2.version, appFrameV2, 'overview', 'e2e-new-overview'))

    const locator = new FileSystemSourceLocator((version) => {
      const record = loadRegistry(home).releases.find((r) => r.version === version)
      return record ? home.internalDir(record.version, record.buildId) : null
    })
    const healthy = diagnoseAll(loadRegistry(home), locator)
    expect(healthy.map((r) => [r.reportId, r.status])).toEqual([
      ['e2e-old-desk', 'located'],
      ['e2e-new-overview', 'located'],
    ])
    // 定位结论必须指向各自的原发布。
    const oldOne = healthy.find((r) => r.reportId === 'e2e-old-desk')!
    expect(oldOne.releaseVersion).toBe('2026.12.1')
    expect(oldOne.location?.mapFile).toMatch(/\.map$/)

    // 新版本（2026.12.3）发布与迟到报告重叠：先用一条指向「尚未送达版本」的报告
    // 验证待诊断；随后该版本发布照常完成，证明待诊断不阻塞运营概览与简报发布。
    acceptReport(
      home,
      makeReport(
        '2026.12.9',
        { source: 'app-future.js', line: 10, column: 2 },
        'overview',
        'e2e-pending',
      ),
    )
    const withPending = diagnoseAll(loadRegistry(home), locator)
    const pendingOne = withPending.find((r) => r.reportId === 'e2e-pending')!
    expect(pendingOne.status).toBe('pending')
    expect(pendingOne.reason).toContain('待诊断')

    const building = await createRelease({ version: '2026.12.3', home })
    const after = loadRegistry(home)
    const v3 = after.releases.find((r) => r.version === building.version)!
    expect(v3.status).toBe('ready')
    expect(countSourceMaps(home.publicDir(v3.version, v3.buildId))).toBe(0)
    expect(countSourceMaps(home.internalDir(v3.version, v3.buildId))).toBe(3)
  }, 600000)

  it('中断恢复：building 记录经 recover 补齐双包，期间入册的报错不丢且可定位', async () => {
    // 手工造一条 building 记录（模拟进程被杀），并先入册一条该版本的浏览器报错。
    const version = '2026.12.4'
    const buildId = `brecover-${Date.now().toString(36)}`
    const registryPath = join(root, 'registry.json')
    const current = loadRegistry(home)
    current.releases.push({
      version,
      buildId,
      status: 'building',
      createdAt: Date.now(),
      publicPackage: { status: 'absent', sourcemapCount: 0, entries: [] },
      internalPackage: { status: 'absent', sourcemapCount: 0, entries: [] },
    })
    writeFileSync(registryPath, JSON.stringify(current, null, 2))

    acceptReport(
      home,
      makeReport(
        version,
        { source: 'desk-pending.js', line: 5, column: 5 },
        'bulletin-save',
        'e2e-interrupted',
      ),
    )

    const locatorBefore = new FileSystemSourceLocator(() => null)
    const before = diagnoseAll(
      loadRegistry(home),
      locatorBefore,
      loadRegistry(home).reports.filter((r) => r.reportId === 'e2e-interrupted'),
    )
    expect(before[0].status).toBe('pending')

    const recovery = await recoverRelease(version, home)
    expect(['rebuilt', 'resumed']).toContain(recovery.action)
    const restored = loadRegistry(home)
    const record = restored.releases.find((r) => r.version === version)!
    expect(record.status).toBe('ready')
    expect(record.publicPackage.sourcemapCount).toBe(0)
    expect(record.internalPackage.sourcemapCount).toBe(3)
    // 中断前的报告仍在登记本里。
    expect(restored.reports.some((r) => r.reportId === 'e2e-interrupted')).toBe(true)

    // 恢复后用同版本内部包真实 map 重新定位。
    const deskFile = walkFiles(home.internalDir(version, buildId))
      .find((f) => /desk-.*\.js$/.test(f))!
      .split('/')
      .pop()!
    const frame = realFrameFromMap(home.internalDir(version, buildId), deskFile)
    acceptReport(home, makeReport(version, frame, 'bulletin-save', 'e2e-recovered-located'))
    const locator = new FileSystemSourceLocator((v) => {
      const r = loadRegistry(home).releases.find((item) => item.version === v)
      return r ? home.internalDir(r.version, r.buildId) : null
    })
    const results = diagnoseAll(
      loadRegistry(home),
      locator,
      loadRegistry(home).reports.filter((r) => r.reportId === 'e2e-recovered-located'),
    )
    expect(results[0].status).toBe('located')
    expect(results[0].releaseVersion).toBe(version)
  }, 600000)

  it('回退后旧报错仍按原发布诊断，不被回退下来的新版包误判', () => {
    const rolled = rollback(home, '2026.12.1')
    expect(rolled.currentVersion).toBe('2026.12.1')

    const locator = new FileSystemSourceLocator((version) => {
      const record = loadRegistry(home).releases.find((r) => r.version === version)
      return record ? home.internalDir(record.version, record.buildId) : null
    })
    const results = diagnoseAll(
      loadRegistry(home),
      locator,
      loadRegistry(home).reports.filter((r) =>
        ['e2e-old-desk', 'e2e-new-overview'].includes(r.reportId),
      ),
    )
    const oldOne = results.find((r) => r.reportId === 'e2e-old-desk')!
    const newOne = results.find((r) => r.reportId === 'e2e-new-overview')!
    // 线上指针已回退到 12.1，但 12.2 的报告仍按 12.2 的内部包定位。
    expect(oldOne.status).toBe('located')
    expect(oldOne.releaseVersion).toBe('2026.12.1')
    expect(newOne.status).toBe('located')
    expect(newOne.releaseVersion).toBe('2026.12.2')
  })
}, 600000)
