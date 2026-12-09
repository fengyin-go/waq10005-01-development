#!/usr/bin/env node
/**
 * 发布中断恢复：
 *   vite-node scripts/cli-recover.ts <版本号>
 * 重建/续做未完成发布；此前已入册的浏览器报错继续保留，恢复后可照常定位。
 */
import { recoverRelease } from './release'

const version = process.argv[2]
if (!version) {
  console.error('用法：vite-node scripts/cli-recover.ts <发布版本号>')
  process.exit(1)
}

recoverRelease(version)
  .then((result) => {
    console.log(`发布 ${result.version} 恢复完成，动作：${result.action}`)
  })
  .catch((error: unknown) => {
    console.error('恢复失败：', error instanceof Error ? error.message : String(error))
    process.exit(1)
  })
