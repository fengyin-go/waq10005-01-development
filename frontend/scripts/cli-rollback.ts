#!/usr/bin/env node
/**
 * 回退到上一次完整的公开发布包：
 *   vite-node scripts/cli-rollback.ts <目标版本号>
 * 只移动登记本的 currentVersion 指针；历史发布与浏览器报告原样保留，
 * 旧报错仍按报告自带的原发布版本诊断，不会被刚回退下来的新版包误判。
 */
import { loadRegistry, releaseHome, rollback } from './release-store'

const target = process.argv[2]
if (!target) {
  console.error('用法：vite-node scripts/cli-rollback.ts <目标发布版本号>')
  process.exit(1)
}

const home = releaseHome()
const before = loadRegistry(home)
const next = rollback(home, target)
console.log(
  `线上公开发布已从 ${before.currentVersion ?? '（空）'} 回退到 ${next.currentVersion}；` +
    '历史报错的版本归属未改动',
)
