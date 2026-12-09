/**
 * 发布登记本的文件系统适配层。
 * 纯逻辑在 src/release/registry.ts，这里只负责 releases/ 目录与 registry.json 的落盘，
 * 保证发布中断后进程重启仍能读回 building 状态与历史报告。
 */
import { mkdirSync, readFileSync, writeFileSync, renameSync } from 'node:fs'
import { dirname, resolve } from 'node:path'

import {
  emptyRegistry,
  ingestReport,
  markReleaseFailed,
  markReleaseReady,
  planRecovery,
  registerRelease,
  rollbackTo,
} from '@/release/registry'
import type {
  BrowserErrorReport,
  PackageInfo,
  ReleaseRecord,
  ReleaseRegistry,
} from '@/release/types'

export type ReleaseHome = {
  root: string
  registryFile: string
  reportsDir: string
  stageDir: (version: string, buildId: string) => string
  publicDir: (version: string, buildId: string) => string
  internalDir: (version: string, buildId: string) => string
}

export function releaseHome(root?: string): ReleaseHome {
  const base = resolve(root ?? process.env.RELEASE_HOME ?? 'releases')
  const versionDir = (record: Pick<ReleaseRecord, 'version' | 'buildId'>) =>
    resolve(base, `${record.version}+${record.buildId}`)
  return {
    root: base,
    registryFile: resolve(base, 'registry.json'),
    reportsDir: resolve(base, 'reports'),
    stageDir: (version, buildId) => resolve(versionDir({ version, buildId }), 'stage'),
    publicDir: (version, buildId) => resolve(versionDir({ version, buildId }), 'public'),
    internalDir: (version, buildId) => resolve(versionDir({ version, buildId }), 'internal'),
  }
}

export function loadRegistry(home: ReleaseHome): ReleaseRegistry {
  try {
    const raw = readFileSync(home.registryFile, 'utf8')
    const parsed = JSON.parse(raw) as ReleaseRegistry
    return {
      releases: Array.isArray(parsed.releases) ? parsed.releases : [],
      currentVersion: parsed.currentVersion ?? null,
      reports: Array.isArray(parsed.reports) ? parsed.reports : [],
    }
  } catch {
    return emptyRegistry()
  }
}

/** 先写临时文件再 rename 原子替换，中断时不会留下半截 registry.json。 */
export function saveRegistry(home: ReleaseHome, registry: ReleaseRegistry): void {
  mkdirSync(dirname(home.registryFile), { recursive: true })
  const tmp = `${home.registryFile}.tmp`
  writeFileSync(tmp, JSON.stringify(registry, null, 2), 'utf8')
  renameSync(tmp, home.registryFile)
}

export function beginRelease(
  home: ReleaseHome,
  input: { version: string; buildId: string; now: number },
): { registry: ReleaseRegistry; record: ReleaseRecord; reused: boolean } {
  const registry = loadRegistry(home)
  const result = registerRelease(registry, input)
  saveRegistry(home, result.registry)
  return result
}

export function completeRelease(
  home: ReleaseHome,
  input: {
    version: string
    now: number
    publicPackage: PackageInfo
    internalPackage: PackageInfo
  },
): ReleaseRegistry {
  const registry = loadRegistry(home)
  const next = markReleaseReady(registry, input)
  saveRegistry(home, next)
  return next
}

export function failRelease(
  home: ReleaseHome,
  version: string,
  reason: string,
  now: number,
): ReleaseRegistry {
  const next = markReleaseFailed(loadRegistry(home), version, reason, now)
  saveRegistry(home, next)
  return next
}

export function recoverPlan(
  home: ReleaseHome,
  version: string,
): ReturnType<typeof planRecovery> {
  return planRecovery(loadRegistry(home), version)
}

export function rollback(home: ReleaseHome, targetVersion: string): ReleaseRegistry {
  const next = rollbackTo(loadRegistry(home), targetVersion)
  saveRegistry(home, next)
  return next
}

/** 接收浏览器报告：登记本幂等入册，同时把原始 JSON 留档，中断后仍可核对。 */
export function acceptReport(
  home: ReleaseHome,
  report: BrowserErrorReport,
): { registry: ReleaseRegistry; duplicated: boolean } {
  const before = loadRegistry(home)
  const duplicated = before.reports.some((item) => item.reportId === report.reportId)
  const next = ingestReport(before, report)
  saveRegistry(home, next)
  mkdirSync(home.reportsDir, { recursive: true })
  writeFileSync(
    resolve(home.reportsDir, `${report.reportId}.json`),
    JSON.stringify(report, null, 2),
    'utf8',
  )
  return { registry: next, duplicated }
}
