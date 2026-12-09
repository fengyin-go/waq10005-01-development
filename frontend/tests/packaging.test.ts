import { afterEach, describe, expect, it } from 'vitest'
import { mkdirSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'

import {
  assertNoMappingReference,
  countSourceMaps,
  listEntries,
  splitPackages,
  walkFiles,
} from '../scripts/packaging'

const roots: string[] = []

function makeStage(): string {
  const dir = join(tmpdir(), `packaging-${Date.now()}-${Math.random().toString(36).slice(2)}`)
  roots.push(dir)
  mkdirSync(join(dir, 'stage', 'assets'), { recursive: true })
  writeFileSync(join(dir, 'stage', 'index.html'), '<html></html>')
  writeFileSync(join(dir, 'stage', 'desk.html'), '<html></html>')
  writeFileSync(join(dir, 'stage', 'assets', 'app.js'), 'console.log(1)')
  writeFileSync(join(dir, 'stage', 'assets', 'app.js.map'), '{"version":3}')
  writeFileSync(join(dir, 'stage', 'assets', 'desk.js'), 'console.log(2)')
  writeFileSync(join(dir, 'stage', 'assets', 'desk.js.map'), '{"version":3}')
  writeFileSync(join(dir, 'stage', 'assets', 'poly.js'), 'console.log(3)')
  writeFileSync(join(dir, 'stage', 'assets', 'poly.js.map'), '{"version":3}')
  return dir
}

afterEach(() => {
  for (const dir of roots) rmSync(dir, { recursive: true, force: true })
  roots.length = 0
})

describe('双包拆分', () => {
  it('公开发布包 0 个 sourcemap 且保留两个入口，内部诊断包保留全部 3 个 map', () => {
    const root = makeStage()
    const { publicPackage, internalPackage } = splitPackages({
      stageDir: join(root, 'stage'),
      publicDir: join(root, 'public'),
      internalDir: join(root, 'internal'),
    })

    expect(publicPackage.status).toBe('ready')
    expect(publicPackage.sourcemapCount).toBe(0)
    expect(countSourceMaps(join(root, 'public'))).toBe(0)
    expect(listEntries(join(root, 'public'))).toEqual(expect.arrayContaining(['index.html', 'desk.html']))

    expect(internalPackage.sourcemapCount).toBe(3)
    expect(countSourceMaps(join(root, 'internal'))).toBe(3)
    // 公开包的 JS/CSS 仍在，只是 map 被物理移除。
    expect(walkFiles(join(root, 'public')).map((f) => f.split('/').pop())).toEqual(
      expect.arrayContaining(['app.js', 'desk.js', 'poly.js', 'index.html', 'desk.html']),
    )
  })

  it('公开包产物里出现 sourceMappingURL 引用时校验失败', () => {
    const root = makeStage()
    writeFileSync(join(root, 'stage', 'assets', 'app.js'), '//# sourceMappingURL=app.js.map')
    splitPackages({
      stageDir: join(root, 'stage'),
      publicDir: join(root, 'public'),
      internalDir: join(root, 'internal'),
    })
    expect(() => assertNoMappingReference(join(root, 'public'))).toThrow(/sourceMappingURL/)
  })

  it('暂存目录没有任何 sourcemap 时拒绝产出内部诊断包', () => {
    const root = makeStage()
    for (const file of walkFiles(join(root, 'stage')).filter((f) => f.endsWith('.map'))) {
      rmSync(file)
    }
    expect(() =>
      splitPackages({
        stageDir: join(root, 'stage'),
        publicDir: join(root, 'public'),
        internalDir: join(root, 'internal'),
      }),
    ).toThrow(/没有 sourcemap/)
  })

  it('缺少入口 HTML 时拒绝公开发布包', () => {
    const root = makeStage()
    rmSync(join(root, 'stage', 'desk.html'))
    expect(() =>
      splitPackages({
        stageDir: join(root, 'stage'),
        publicDir: join(root, 'public'),
        internalDir: join(root, 'internal'),
      }),
    ).toThrow(/desk.html/)
  })
})
