/**
 * 当前页面所属发布的版本信息，由 vite define 在构建期注入。
 * dev 环境（未注入）走兜底值，报告仍可生成但版本标记为本地开发。
 */
declare const __RELEASE_VERSION__: string
declare const __RELEASE_BUILD_ID__: string

export const RELEASE_VERSION: string =
  typeof __RELEASE_VERSION__ === 'string' ? __RELEASE_VERSION__ : '0.0.0-local'

export const RELEASE_BUILD_ID: string =
  typeof __RELEASE_BUILD_ID__ === 'string' ? __RELEASE_BUILD_ID__ : 'local-dev'

export function releaseMeta(): { version: string; buildId: string } {
  return { version: RELEASE_VERSION, buildId: RELEASE_BUILD_ID }
}
