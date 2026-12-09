/**
 * source-map-js 适配：实现领域层的 SourceLocator 接口。
 * 只读取指定版本 internal/ 目录里的 .map，天然无法跨版本定位。
 */
import { readFileSync, existsSync } from 'node:fs'
import { basename, join, dirname } from 'node:path'

import { SourceMapConsumer } from 'source-map-js'
import type { SourceLocator } from '@/release/diagnosis'
import { walkFiles } from './packaging'

type MapEntry = {
  mapFile: string
  /** map 对应的压缩产物文件名，如 app-abc123.js。 */
  generatedFile: string
  consumer: SourceMapConsumer
}

export class FileSystemSourceLocator implements SourceLocator {
  private readonly mapsByVersion = new Map<string, MapEntry[]>()

  constructor(private readonly internalDirFor: (version: string) => string | null) {}

  locate(
    version: string,
    frame: { source?: string; line?: number; column?: number },
  ):
    | { source: string; line: number; column: number; name?: string; mapFile: string }
    | null {
    if (typeof frame.line !== 'number' || typeof frame.column !== 'number') return null
    const entries = this.load(version)
    if (entries.length === 0) return null

    // 报告里的 source 是压缩产物文件名；优先精确匹配，匹配不到再退化为任一 map。
    const wanted = frame.source ? basename(frame.source) : undefined
    const candidates = wanted
      ? [
          ...entries.filter((entry) => entry.generatedFile === wanted),
          ...entries.filter((entry) => entry.generatedFile !== wanted),
        ]
      : entries

    for (const entry of candidates) {
      const original = entry.consumer.originalPositionFor({
        line: frame.line,
        column: frame.column,
      })
      if (original && original.source != null && original.line != null) {
        return {
          source: original.source,
          line: original.line,
          column: original.column ?? 0,
          name: original.name ?? undefined,
          mapFile: entry.mapFile,
        }
      }
    }
    return null
  }

  private load(version: string): MapEntry[] {
    const cached = this.mapsByVersion.get(version)
    if (cached) return cached
    const dir = this.internalDirFor(version)
    const entries: MapEntry[] = []
    if (dir && existsSync(dir)) {
      // sourcemap 在 assets/ 等子目录里，必须递归遍历整个内部诊断包。
      for (const fullPath of walkFiles(dir)) {
        if (!fullPath.endsWith('.map')) continue
        const file = basename(fullPath)
        const payload = JSON.parse(readFileSync(fullPath, 'utf8')) as { file?: string }
        entries.push({
          mapFile: join(basename(dirname(fullPath)), file),
          // hidden sourcemap 的 file 字段可能与实际产物名不一致，
          // 以 map 文件名去掉 .map 作为匹配键。
          generatedFile: file.replace(/\.map$/, ''),
          consumer: new SourceMapConsumer(payload),
        })
      }
    }
    this.mapsByVersion.set(version, entries)
    return entries
  }
}
