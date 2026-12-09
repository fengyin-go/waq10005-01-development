/**
 * 值班发布编排：一次发布产出两个独立交付包。
 *
 * 流程：
 *   登记 building → vite 构建（hidden sourcemap）到暂存目录
 *   → 拆成 public/（0 sourcemap）与 internal/（含 sourcemap）→ 置 ready 并更新线上指针。
 *
 * 中断保证：building 状态与已收报告都在 registry.json 里；进程被杀后
 * `release:recover` 能读回状态，重建暂存并完成拆包，已入册的浏览器报错不丢。
 */
import { rmSync, existsSync } from 'node:fs'
import { resolve } from 'node:path'
import { build } from 'vite'

import {
  beginRelease,
  completeRelease,
  failRelease,
  loadRegistry,
  releaseHome,
  type ReleaseHome,
} from './release-store'
import {
  assertNoMappingReference,
  splitPackages,
  writeManifest,
  packageManifest,
} from './packaging'

export type ReleaseInput = {
  version: string
  home?: ReleaseHome
  now?: number
}

async function runViteBuild(version: string, buildId: string, stageDir: string): Promise<void> {
  const previous = {
    version: process.env.RELEASE_VERSION,
    buildId: process.env.RELEASE_BUILD_ID,
    outDir: process.env.RELEASE_OUT_DIR,
    sourcemap: process.env.RELEASE_SOURCEMAP,
  }
  process.env.RELEASE_VERSION = version
  process.env.RELEASE_BUILD_ID = buildId
  process.env.RELEASE_OUT_DIR = stageDir
  process.env.RELEASE_SOURCEMAP = '1'
  try {
    // vite.config.ts 读取这组环境变量：sourcemap=hidden、outDir=暂存目录、define 注入版本。
    await build({ configFile: resolve(process.cwd(), 'vite.config.ts') })
  } finally {
    restoreEnv('RELEASE_VERSION', previous.version)
    restoreEnv('RELEASE_BUILD_ID', previous.buildId)
    restoreEnv('RELEASE_OUT_DIR', previous.outDir)
    restoreEnv('RELEASE_SOURCEMAP', previous.sourcemap)
  }
}

function restoreEnv(key: string, value: string | undefined): void {
  if (value === undefined) delete process.env[key]
  else process.env[key] = value
}

export async function createRelease(input: ReleaseInput): Promise<{
  version: string
  buildId: string
  home: ReleaseHome
  reused: boolean
}> {
  const home = input.home ?? releaseHome()
  const now = input.now ?? Date.now()
  // 同秒内两次发布也要各自独立：时间戳之外再附随机段，避免 buildId/目录碰撞。
  const buildId = `b${now.toString(36)}${Math.random().toString(36).slice(2, 8)}`
  const { record, reused } = beginRelease(home, {
    version: input.version,
    buildId,
    now,
  })

  const stageDir = home.stageDir(record.version, record.buildId)
  const publicDir = home.publicDir(record.version, record.buildId)
  const internalDir = home.internalDir(record.version, record.buildId)

  try {
    await runViteBuild(record.version, record.buildId, stageDir)
    const { publicPackage, internalPackage } = splitPackages({
      stageDir,
      publicDir,
      internalDir,
    })
    assertNoMappingReference(publicDir)
    writeManifest(
      resolve(home.root, `${record.version}+${record.buildId}`, 'release-manifest.json'),
      packageManifest({ version: record.version, buildId: record.buildId, publicDir, internalDir }),
    )
    // 暂存目录已完成使命，两个交付包各自独立；保留它只会让中断恢复误以为还要重建。
    rmSync(stageDir, { recursive: true, force: true })
    completeRelease(home, {
      version: record.version,
      now: Date.now(),
      publicPackage,
      internalPackage,
    })
  } catch (error) {
    failRelease(home, record.version, error instanceof Error ? error.message : String(error), Date.now())
    throw error
  }

  return { version: record.version, buildId: record.buildId, home, reused }
}

/**
 * 中断恢复：
 * - building 记录 + 暂存缺失 → 重新构建并拆包（已入册报错原样保留）。
 * - building 记录 + 暂存还在 → 直接续做拆包。
 * - 已结束记录 → 幂等返回，不动历史发布。
 */
export async function recoverRelease(version: string, home: ReleaseHome = releaseHome()): Promise<{
  version: string
  action: 'rebuilt' | 'resumed' | 'noop'
}> {
  const registry = loadRegistry(home)
  const record = registry.releases.find((item) => item.version === version)
  if (!record) throw new Error(`登记本里找不到发布版本 ${version}，无法恢复`)
  if (record.status !== 'building') {
    return { version, action: 'noop' }
  }

  const stageDir = home.stageDir(record.version, record.buildId)
  const publicDir = home.publicDir(record.version, record.buildId)
  const internalDir = home.internalDir(record.version, record.buildId)

  // 暂存还在就续做拆包；暂存缺失说明构建没走完，整体重建。
  const action: 'rebuilt' | 'resumed' = existsSync(stageDir) ? 'resumed' : 'rebuilt'
  if (action === 'rebuilt') {
    await runViteBuild(record.version, record.buildId, stageDir)
  }
  const { publicPackage, internalPackage } = splitPackages({ stageDir, publicDir, internalDir })
  assertNoMappingReference(publicDir)
  writeManifest(
    resolve(home.root, `${record.version}+${record.buildId}`, 'release-manifest.json'),
    packageManifest({ version: record.version, buildId: record.buildId, publicDir, internalDir }),
  )
  rmSync(stageDir, { recursive: true, force: true })
  completeRelease(home, {
    version,
    now: Date.now(),
    publicPackage,
    internalPackage,
  })
  return { version, action }
}
