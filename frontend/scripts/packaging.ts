/**
 * 构建产物拆包：把同一次 vite 构建的暂存目录拆成两个独立交付包。
 * - public/：删除全部 .map，且校验一个 map 都不剩（公开包 0 sourcemap）。
 * - internal/：完整暂存副本，保留 .map（hidden sourcemap 不在 JS 里暴露引用，
 *   只有拿到内部包的值班人员才能用它定位）。
 */
import { cpSync, existsSync, mkdirSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { resolve } from 'node:path'

import type { PackageInfo } from '@/release/types'

export function walkFiles(dir: string): string[] {
  if (!existsSync(dir)) return []
  const results: string[] = []
  for (const entry of readdirSync(dir)) {
    const full = resolve(dir, entry)
    if (statSync(full).isDirectory()) {
      results.push(...walkFiles(full))
    } else {
      results.push(full)
    }
  }
  return results
}

export function countSourceMaps(dir: string): number {
  return walkFiles(dir).filter((file) => file.endsWith('.map')).length
}

export function listEntries(dir: string): string[] {
  return readdirSync(dir).filter((file) => file.endsWith('.html'))
}

/** 复制暂存目录到目标；目标已存在先清空，保证拆包结果可重复。 */
function copyStage(stageDir: string, targetDir: string): void {
  rmSync(targetDir, { recursive: true, force: true })
  mkdirSync(targetDir, { recursive: true })
  cpSync(stageDir, targetDir, { recursive: true })
}

export function splitPackages(input: {
  stageDir: string
  publicDir: string
  internalDir: string
}): { publicPackage: PackageInfo; internalPackage: PackageInfo } {
  if (!existsSync(input.stageDir)) {
    throw new Error(`构建暂存目录不存在：${input.stageDir}`)
  }

  // 内部诊断包：同次构建的完整副本，保留 sourcemap。
  copyStage(input.stageDir, input.internalDir)
  const internalMaps = countSourceMaps(input.internalDir)
  if (internalMaps === 0) {
    throw new Error('内部诊断包中没有 sourcemap，无法支撑值班定位')
  }

  // 公开发布包：副本基础上物理删除所有 .map。
  copyStage(input.stageDir, input.publicDir)
  for (const file of walkFiles(input.publicDir)) {
    if (file.endsWith('.map')) rmSync(file, { force: true })
  }
  const publicMaps = countSourceMaps(input.publicDir)
  if (publicMaps !== 0) {
    throw new Error(`公开发布包仍残留 ${publicMaps} 个 sourcemap`)
  }

  const entries = listEntries(input.publicDir)
  for (const required of ['index.html', 'desk.html']) {
    if (!entries.includes(required)) {
      throw new Error(`公开发布包缺少入口 ${required}`)
    }
  }

  return {
    publicPackage: {
      status: 'ready',
      sourcemapCount: 0,
      entries: [...entries],
    },
    internalPackage: {
      status: 'ready',
      sourcemapCount: internalMaps,
      entries: listEntries(input.internalDir),
    },
  }
}

/** 校验公开包 JS 中没有 sourceMappingURL 引用（hidden sourcemap 的基本要求）。 */
export function assertNoMappingReference(publicDir: string): void {
  const leaked = walkFiles(publicDir)
    .filter((file) => /\.(js|css)$/.test(file))
    .filter((file) => readFileQuiet(file).includes('sourceMappingURL'))
  if (leaked.length > 0) {
    throw new Error(`公开发布包产物中存在 sourceMappingURL 引用：${leaked.join(', ')}`)
  }
}

function readFileQuiet(file: string): string {
  try {
    return readFileSync(file, 'utf8')
  } catch {
    return ''
  }
}

export function packageManifest(input: {
  version: string
  buildId: string
  publicDir: string
  internalDir: string
}) {
  return {
    version: input.version,
    buildId: input.buildId,
    public: {
      dir: input.publicDir,
      sourcemaps: countSourceMaps(input.publicDir),
      entries: listEntries(input.publicDir),
      files: walkFiles(input.publicDir).length,
    },
    internal: {
      dir: input.internalDir,
      sourcemaps: countSourceMaps(input.internalDir),
      entries: listEntries(input.internalDir),
    },
  }
}

/** 每个版本目录写一份交付清单，值班核对同次发布时直接看这个文件。 */
export function writeManifest(
  targetFile: string,
  manifest: ReturnType<typeof packageManifest>,
): void {
  writeFileSync(targetFile, JSON.stringify(manifest, null, 2), 'utf8')
}
