#!/usr/bin/env node
/**
 * 接收一份浏览器报错报告（JSON 文件或 stdin），写入登记本并留档：
 *   vite-node scripts/cli-report.ts <报告.json>
 *   cat report.json | vite-node scripts/cli-report.ts
 */
import { readFileSync } from 'node:fs'

import { acceptReport, releaseHome } from './release-store'
import type { BrowserErrorReport } from '@/release/types'

const file = process.argv[2]
const raw = file ? readFileSync(file, 'utf8') : readFileSync(0, 'utf8')
const report = JSON.parse(raw) as BrowserErrorReport

const { duplicated } = acceptReport(releaseHome(), report)
console.log(
  duplicated
    ? `报告 ${report.reportId} 已存在，幂等忽略`
    : `已接收报告 ${report.reportId}：发布 ${report.releaseVersion}，页面 ${report.page}`,
)
