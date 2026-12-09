/// <reference types="vite/client" />

interface ImportMetaEnv {
  readonly VITE_API_BASE?: string
  readonly VITE_APP_NAME?: string
}

// vite.config.ts 的 define 在构建期注入；本地 dev 下给兜底值，类型上声明为全局常量。
declare const __RELEASE_VERSION__: string
declare const __RELEASE_BUILD_ID__: string

interface ImportMeta {
  readonly env: ImportMetaEnv
}
