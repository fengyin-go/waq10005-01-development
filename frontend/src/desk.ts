import { renderBulletin } from '@/bulletin/render'
import { detectPage, errorReporter } from '@/release/error-reporter'
import { RELEASE_VERSION } from '@/release/release-meta'

// 现场简报编辑台入口（desk.html）。
// 接入值班报错采集：保存简报出错也会带发布版本入本地队列，中断恢复后可重放。
errorReporter.install()

const draft = document.querySelector<HTMLTextAreaElement>('#draft')
const article = document.querySelector<HTMLElement>('#published')
const saveButton = document.querySelector<HTMLButtonElement>('#save')
const versionTag = document.querySelector<HTMLElement>('#release-version')

if (versionTag) versionTag.textContent = `发布版本 ${RELEASE_VERSION}`
if (draft && article) {
  draft.value = localStorage.getItem('field-bulletin') ?? '<p>北岭步道开放</p>'
  renderBulletin(article, draft.value)
}

saveButton?.addEventListener('click', () => {
  if (!draft || !article) return
  try {
    localStorage.setItem('field-bulletin', draft.value)
    // 只经白名单净化后渲染：原有文字与 <strong> 加粗、<em> 等格式保留。
    renderBulletin(article, draft.value)
  } catch (error) {
    errorReporter.capture({
      page: detectPage(),
      message: error instanceof Error ? error.message : String(error),
    })
    throw error
  }
})
