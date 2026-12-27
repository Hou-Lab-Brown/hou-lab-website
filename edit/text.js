// Turns edited text on the page back into the Markdown that is stored in content/.
const tidy = (s) => s.replace(/\u00a0/g, ' ').replace(/[\u200b\ufeff]/g, '')
const escape = (s) => s.replace(/([\\`*[\]])/g, '\\$1').replace(/(^|[\s(])_|_(?=$|[\s.,;:!?)])/g, (m) => m.replace('_', '\\_')).replace(/<(?=[a-z/!?])/gi, '\\<').replace(/&(?=#?\w+;)/g, '\\&')
const wrap = (mark, s) => {
  const [, a, core, b] = s.match(/^(\s*)([\s\S]*?)(\s*)$/)
  return core ? a + mark + core + mark + b : s
}
const isBold = (n) => /^(B|STRONG)$/.test(n.nodeName) || /^(bold|[6-9]00)$/.test(n.style?.fontWeight ?? '')
const isItalic = (n) => /^(I|EM)$/.test(n.nodeName) || n.style?.fontStyle === 'italic'
const BLOCK = /^(P|DIV|UL|OL|LI|H[1-6]|BLOCKQUOTE)$/

function inlineOf(node, on = {}) {
  let out = ''
  for (const n of node.childNodes) {
    if (n.nodeType === 3) out += escape(tidy(n.data).replace(/\s+/g, ' '))
    else if (n.nodeName === 'BR') out += '\n'
    else if (n.nodeType === 1) {
      const b = !on.b && isBold(n), i = !on.i && isItalic(n)
      let s = inlineOf(n, { b: on.b || b, i: on.i || i })
      if (n.nodeName === 'A' && n.getAttribute('href') && s.trim()) s = `[${s.trim()}](${n.getAttribute('href').replace(/[()\s]/g, encodeURIComponent)})`
      if (i) s = wrap('*', s)
      if (b) s = wrap('**', s)
      out += s
    }
  }
  return out
}
const para = (s) => s.split('\n').map((l) => l.trim().replace(/^(#{1,6}\s|>|[-+]\s)/, '\\$1').replace(/^(\d+)([.)]\s)/, '$1\\$2')).filter(Boolean).join('\n\n')

function blocksOf(root) {
  const out = []
  let loose = null
  const flush = () => { if (loose) { const s = para(inlineOf(loose)); if (s) out.push(s); loose = null } }
  for (const n of [...root.childNodes]) {
    if (n.nodeType === 1 && BLOCK.test(n.nodeName)) {
      flush()
      if (/^(UL|OL)$/.test(n.nodeName)) {
        let k = Number(n.getAttribute('start') ?? 1)
        const rows = [...n.children].map((li) => { const m = n.nodeName === 'OL' ? `${k++}. ` : '- '; const s = blocksOf(li).join('\n\n'); return s && m + s.replace(/\n(?=.)/g, `\n${' '.repeat(m.length)}`) }).filter(Boolean)
        if (rows.length) out.push(rows.join('\n'))
      } else if (/^H/.test(n.nodeName)) { const s = inlineOf(n).replace(/\n/g, ' ').trim(); if (s) out.push(`${'#'.repeat(n.nodeName[1])} ${s}`) }
      else if (n.nodeName === 'BLOCKQUOTE') { const s = blocksOf(n).join('\n\n'); if (s) out.push(s.replace(/^/gm, '> ')) }
      else if ([...n.children].some((c) => BLOCK.test(c.nodeName))) out.push(...blocksOf(n))
      else { const s = para(inlineOf(n)); if (s) out.push(s) }
    } else { loose ??= root.ownerDocument.createElement('div'); loose.append(n.cloneNode(true)) }
  }
  flush()
  return out
}
export const toMarkdown = (el) => blocksOf(el).join('\n\n')
export const toInline = (el) => inlineOf(el).replace(/\s+/g, ' ').trim()
