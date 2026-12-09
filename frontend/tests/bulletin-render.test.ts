import { describe, expect, it } from 'vitest'

import { buildSanitizedNodes, renderSanitizedHtml } from '@/bulletin/render'

describe('现场简报净化渲染', () => {
  it('保留原有文字与加粗 strong、斜体 em、段落与换行', () => {
    const html = '<p>北岭步道 <strong>开放</strong> 通知</p><p>第二段<em>重点</em><br>换行</p>'
    const output = renderSanitizedHtml(buildSanitizedNodes(html))
    expect(output).toBe(
      '<p>北岭步道 <strong>开放</strong> 通知</p><p>第二段<em>重点</em><br>换行</p>',
    )
  })

  it('保存简报后重新渲染，加粗格式不丢失', () => {
    const saved = '<p>刊号 <strong>2026-12</strong> 已核对</p>'
    const first = renderSanitizedHtml(buildSanitizedNodes(saved))
    const second = renderSanitizedHtml(buildSanitizedNodes(first))
    expect(second).toBe('<p>刊号 <strong>2026-12</strong> 已核对</p>')
  })

  it('白名单外标签剥掉标签但保留文字，脚本内容不产出节点', () => {
    const html =
      '<p>正文<script>alert(1)</script><span style="color:red">红色文字</span><img src="x"></p>'
    const output = renderSanitizedHtml(buildSanitizedNodes(html))
    expect(output).toBe('<p>正文红色文字</p>')
  })

  it('注释与畸形标签不会让渲染抛错，文字仍然保留', () => {
    const html = '<p>头<!-- 注释 -->尾<strong>未闭合加粗'
    const output = renderSanitizedHtml(buildSanitizedNodes(html))
    expect(output).toContain('头尾')
    expect(output).toContain('<strong>未闭合加粗</strong>')
  })

  it('常见 HTML 实体被还原成可读文字，再序列化时保持合法转义', () => {
    const output = renderSanitizedHtml(buildSanitizedNodes('<p>a &amp; b &lt;c&gt;</p>'))
    expect(output).toBe('<p>a &amp; b &lt;c&gt;</p>')
    // 净化后的节点本身保留的是解码后的真实文字。
    expect(buildSanitizedNodes('<p>a &amp; b</p>')[0]).toMatchObject({
      kind: 'element',
      tag: 'p',
      children: [{ kind: 'text', text: 'a & b' }],
    })
  })
})
