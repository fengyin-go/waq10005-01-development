#!/usr/bin/env node
/**
 * 值班发布 CLI：
 *   vite-node scripts/cli-release.ts <版本号>
 * 例：vite-node scripts/cli-release.ts 2026.12.0
 */
import { createRelease } from './release'

const version = process.argv[2]
if (!version) {
  console.error('用法：vite-node scripts/cli-release.ts <发布版本号>')
  process.exit(1)
}

createRelease({ version })
  .then((result) => {
    console.log(
      `发布 ${result.version}（构建 ${result.buildId}）完成：` +
        '公开发布包 public/（0 sourcemap）与内部诊断包 internal/ 已分别交付',
    )
  })
  .catch((error: unknown) => {
    console.error('发布中断：', error instanceof Error ? error.message : String(error))
    console.error('登记本已保留 building/failed 状态，可用 npm run release:recover -- <版本号> 恢复')
    process.exit(1)
  })
