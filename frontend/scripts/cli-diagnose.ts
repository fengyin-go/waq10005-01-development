#!/usr/bin/env node
/**
 * 值班诊断：按浏览器报告自带版本，用同次发布的内部诊断包定位源码位置。
 *   vite-node scripts/cli-diagnose.ts            # 诊断登记本里全部报告
 *   vite-node scripts/cli-diagnose.ts <报告.json> # 只诊断指定报告（不入册）
 *
 * 输出每条报告的 located / pending / unresolvable 结论；
 * 找不到同版本诊断包时给出「待诊断」，绝不拿其他版本的包顶替。
 */
import { readFileSync } from 'node:fs'

import { diagnoseAll } from '@/release/diagnosis'
import type { BrowserErrorReport } from '@/release/types'
import { loadRegistry, releaseHome } from './release-store'
import { FileSystemSourceLocator } from './sourcemap-locator'

const home = releaseHome()
const registry = loadRegistry(home)
const locator = new FileSystemSourceLocator((version) => {
  const record = registry.releases.find((item) => item.version === version)
  if (!record) return null
  return home.internalDir(record.version, record.buildId)
})

const only = process.argv[2]
const reports: BrowserErrorReport[] = only
  ? [JSON.parse(readFileSync(only, 'utf8')) as BrowserErrorReport]
  : registry.reports

if (reports.length === 0) {
  console.log('登记本中暂无浏览器报错报告')
  process.exit(0)
}

const results = diagnoseAll(registry, locator, reports)
let pending = 0
for (const result of results) {
  console.log(`[${result.status}] ${result.reason}`)
  if (result.status === 'pending') pending += 1
}
// 有待诊断项时退出码 2，便于值班脚本感知；located/unresolvable 不算故障。
process.exit(pending > 0 ? 2 : 0)
