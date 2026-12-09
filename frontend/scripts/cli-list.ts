#!/usr/bin/env node
/**
 * 查看发布登记本：
 *   vite-node scripts/cli-list.ts
 * 列出各版本发布状态、两个交付包的 sourcemap 数量、线上指针与待处理报告数。
 */
import { loadRegistry, releaseHome } from './release-store'

const home = releaseHome()
const registry = loadRegistry(home)

if (registry.releases.length === 0) {
  console.log('还没有发布记录')
} else {
  for (const record of registry.releases) {
    const current = registry.currentVersion === record.version ? ' ← 当前线上' : ''
    console.log(
      `发布 ${record.version}（构建 ${record.buildId}）状态=${record.status}${current} ` +
        `公开包sourcemap=${record.publicPackage.sourcemapCount} ` +
        `内部包sourcemap=${record.internalPackage.sourcemapCount}` +
        (record.failureReason ? ` 中断原因=${record.failureReason}` : ''),
    )
  }
}
console.log(
  `浏览器报错报告 ${registry.reports.length} 条，` +
    `其中待诊断将由 cli-diagnose.ts 按报告版本逐条判定`,
)
