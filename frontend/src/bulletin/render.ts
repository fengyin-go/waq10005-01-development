/**
 * 现场简报渲染：只保留白名单标签，其余标签剥掉只留文字。
 *
 * 为了让「保存简报后原有文字和加粗格式仍在」这条验收在 node 单测里可验证，
 * 把结构净化抽成不依赖 DOM 的纯函数 buildSanitizedNodes；DOM 侧 renderBulletin
 * 只负责把结构挂到页面上，行为与历史实现完全一致。
 */

export type SanitizedNode =
  | { kind: 'text'; text: string }
  | { kind: 'element'; tag: string; children: SanitizedNode[] }

const ALLOWED_TAGS = new Set(['P', 'EM', 'STRONG', 'BR'])

/**
 * 极简 HTML 分词 + 白名单净化。
 * - 允许 p/em/strong/br，其余标签整体降级为其子节点（文字保留、标签丢弃）。
 * - 注释、脚本样式等非文本内容不产出节点。
 * - 不依赖任何 DOM 实现，node 测试可直接断言。
 */
export function buildSanitizedNodes(html: string): SanitizedNode[] {
  const root: SanitizedNode = { kind: 'element', tag: '#root', children: [] }
  const stack: SanitizedNode[] = [root]
  const tokenPattern = /<!--[\s\S]*?-->|<!\w+[^>]*>|<\/?[a-zA-Z][^>]*>|[^<]+/g
  const tokens = html.match(tokenPattern) ?? []
  // 非白名单且内容不应当文字渲染的元素（script/style 里是代码，不是简报正文）。
  const rawTextTags = new Set(['SCRIPT', 'STYLE'])
  let rawTextTag: string | null = null

  for (const token of tokens) {
    // 进入 script/style 后，一路吞到对应闭合标签为止。
    if (rawTextTag) {
      const close = new RegExp(`</\\s*${rawTextTag}\\s*>`, 'i').exec(token)
      if (close && token.startsWith('</')) rawTextTag = null
      continue
    }
    if (token.startsWith('<!--') || /^<!/.test(token)) continue
    if (token.startsWith('<')) {
      const closing = token.startsWith('</')
      const tagMatch = token.match(/^<\/?\s*([a-zA-Z][a-zA-Z0-9]*)/)
      const tagName = tagMatch?.[1]?.toUpperCase()
      if (!tagName) continue
      const selfClosing = /\/>\s*$/.test(token) || tagName === 'BR'
      if (closing) {
        // 只弹出与自身匹配的层级；畸形输入也不会抛错。
        for (let depth = stack.length - 1; depth > 0; depth -= 1) {
          const node = stack[depth]
          if (node.kind === 'element' && node.tag === tagName.toLowerCase()) {
            stack.length = depth
            break
          }
        }
        continue
      }
      if (rawTextTags.has(tagName)) {
        rawTextTag = tagName
        continue
      }
      const parent = stack[stack.length - 1]
      if (ALLOWED_TAGS.has(tagName) && parent.kind === 'element') {
        const element: SanitizedNode = { kind: 'element', tag: tagName.toLowerCase(), children: [] }
        parent.children.push(element)
        if (!selfClosing) stack.push(element)
      }
      // 非白名单标签不入栈，其内部文本继续挂到当前白名单父节点上。
      continue
    }
    const parent = stack[stack.length - 1]
    if (parent.kind === 'element') {
      parent.children.push({ kind: 'text', text: decodeEntities(token) })
    }
  }
  return root.children
}

function decodeEntities(text: string): string {
  // 先把 & 编码成占位，避免原文里的 &amp; 等实体被二次解码。
  return text
    .replace(/&(?!(lt|gt|quot|#39|amp);)/g, '\u0000')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&amp;/g, '&')
    .replace(/\u0000/g, '&')
}

/** 把净化后的结构渲染回 HTML 字符串，供非 DOM 场景与测试断言。 */
export function renderSanitizedHtml(nodes: SanitizedNode[]): string {
  return nodes
    .map((node) => {
      if (node.kind === 'text') return escapeText(node.text)
      if (node.tag === 'br') return '<br>'
      const inner = renderSanitizedHtml(node.children)
      return `<${node.tag}>${inner}</${node.tag}>`
    })
    .join('')
}

function escapeText(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
}

/** 页面侧入口：与历史 bulletin.js 行为一致，挂到给定 article 元素。 */
export function renderBulletin(article: Element, text: string): void {
  const nodes = buildSanitizedNodes(text)
  const fragment = document.createDocumentFragment()
  const appendNodes = (target: Node, tree: SanitizedNode[]): void => {
    for (const node of tree) {
      if (node.kind === 'text') {
        target.appendChild(document.createTextNode(node.text))
      } else if (node.tag === 'br') {
        target.appendChild(document.createElement('br'))
      } else {
        const element = document.createElement(node.tag)
        appendNodes(element, node.children)
        target.appendChild(element)
      }
    }
  }
  appendNodes(fragment, nodes)
  article.replaceChildren(fragment)
}
