/** Markdown. A block that did not change is written back exactly as it was typed, blank lines and all. */
import MarkdownIt from 'markdown-it'
import { schema, setFmt, fmtOf, type Node, type Mark, type Fmt } from './schema'
import { readPlain, writePlain, type Bytes, type Plain } from './kit'

type Token = ReturnType<InstanceType<typeof MarkdownIt>['parse']>[number]
interface Piece { node: Node; from: number; to: number }

export class Markdown {
  plain: Plain
  doc: Node
  private lines: string[]
  private was: Piece[] = []
  private how = { dot: '-', num: '.', deep: 2 }
  constructor(b: Bytes) {
    this.plain = readPlain(b)
    this.lines = this.plain.text.split('\n')
    let skip = 0
    if (this.lines[0] === '---') { const e = this.lines.findIndex((l, i) => i > 0 && (l === '---' || l === '...')); if (e > 0) { skip = e + 1; this.keep(0, skip, 'Properties at the top of the file') } }
    const md = new MarkdownIt({ html: true, linkify: false })
    const text = Array(skip).fill('').concat(this.lines.slice(skip)).join('\n')
    // New items use the marks the file already uses.
    this.how.dot = /^ {0,3}([-*+]) /m.exec(this.plain.text)?.[1] ?? '-'
    this.how.num = /^ {0,3}\d+([.)]) /m.exec(this.plain.text)?.[1] ?? '.'
    this.how.deep = Math.max(2, Math.min(4, /^[-*+] .*\n( +)[-*+] /m.exec(this.plain.text)?.[1].length ?? 2))
    this.blocks(md.parse(text, {}))
    this.doc = schema.nodes.doc.create(null, this.was.length ? this.was.map((p) => p.node) : [schema.nodes.paragraph.create()])
  }
  private add(node: Node, from: number, to: number) {
    while (to > from + 1 && this.lines[to - 1].trim() === '') to--
    this.was.push({ node: node.type.create({ ...node.attrs, src: this.was.length }, node.content, node.marks), from, to })
  }
  private keep(from: number, to: number, label: string) {
    while (to > from + 1 && this.lines[to - 1].trim() === '') to--
    const md = this.lines.slice(from, to).join('\n')
    this.add(schema.nodes.kept.create({ label, md, text: md }), from, to)
  }
  private blocks(ts: Token[]) {
    for (let i = 0; i < ts.length; i++) {
      const t = ts[i], [a, b] = t.map ?? [0, 0]
      const end = () => { let d = 1, j = i + 1; for (; j < ts.length; j++) { d += ts[j].nesting; if (!d) break } return j }
      if (t.type === 'heading_open') { this.add(para({ style: 'Heading' + t.tag[1] }, inline(ts[i + 1])), a, b); i += 2 }
      else if (t.type === 'paragraph_open') { this.add(para({}, inline(ts[i + 1])), a, b); i += 2 }
      else if (t.type === 'fence' || t.type === 'code_block') { const s = t.content.replace(/\n$/, ''); this.add(schema.nodes.code.create({ lang: t.info.trim() }, s ? schema.text(s) : null), a, b) }
      else if (t.type === 'hr') this.add(schema.nodes.rule.create(), a, b)
      else if (/^(bullet|ordered)_list_open$/.test(t.type)) { const j = end(); if (!this.list(ts.slice(i, j + 1))) this.keep(a, b, 'A list with other things in it'); i = j }
      else if (t.type === 'table_open') { const j = end(); this.add(table(ts.slice(i, j + 1)), a, b); i = j }
      else if (t.type === 'blockquote_open') {
        const j = end(), in_ = ts.slice(i + 1, j)
        if (in_.length === 3 && in_[0].type === 'paragraph_open') this.add(para({ style: 'Quote' }, inline(in_[1])), a, b); else this.keep(a, b, 'A quote with other things in it')
        i = j
      } else if (t.type === 'html_block') this.keep(a, b, 'HTML')
    }
  }
  /** Items become paragraphs that know their depth. False when an item holds more than words and lists. */
  private list(ts: Token[]): boolean {
    const found: { node: Node; from: number; to: number }[] = []
    const kinds: string[] = []
    for (let i = 0; i < ts.length; i++) {
      const t = ts[i]
      if (/_list_open$/.test(t.type)) kinds.push(t.type[0] === 'b' ? 'bullet' : 'number' + (+(t.attrGet('start') ?? 1) === 1 ? '' : t.attrGet('start')))
      else if (/_list_close$/.test(t.type)) kinds.pop()
      else if (t.type === 'list_item_open') {
        if (ts[i + 1]?.type !== 'paragraph_open') return false
        const after = ts[i + 4]
        if (!after || !/^(list_item_close|bullet_list_open|ordered_list_open)$/.test(after.type)) return false
        const from = t.map![0], to = after.type === 'list_item_close' ? t.map![1] : after.map![0]
        let kids = inline(ts[i + 2]), list = kinds.at(-1)!, checked: boolean | null = null
        const m = /^\[([ xX])\] /.exec(kids[0]?.text ?? '')
        if (m && list === 'bullet') { list = 'check'; checked = m[1] !== ' '; const s = kids[0].text!.slice(4); kids = s ? [schema.text(s, kids[0].marks), ...kids.slice(1)] : kids.slice(1) }
        found.push({ node: para({ list, level: kinds.length - 1, checked, loose: !ts[i + 1].hidden }, kids), from, to })
        i += 3
      } else if (t.type !== 'list_item_close') return false
    }
    for (const f of found) this.add(f.node, f.from, f.to)
    return true
  }

  save(doc: Node): Bytes {
    let out = '', last = -2, prev: Node | null = null
    const count: { n: number; kind: string }[] = []
    doc.forEach((n, _, i) => {
      const src: number | null = n.attrs.src, was = src === null ? undefined : this.was[src], same = !!was?.node.eq(n)
      const level = n.attrs.list ? n.attrs.level : -1
      count.length = Math.min(count.length, level + 1)
      if (level >= 0) { const k = n.attrs.list as string, c = count[level]; if (c && c.kind === k) c.n++; else count[level] = { kind: k, n: +(/^number(\d+)$/.exec(k)?.[1] ?? 1) } }
      if (i) out += src !== null && src === last + 1 ? '\n' + this.lines.slice(this.was[last].to, was!.from).map((l) => l + '\n').join('') : n.attrs.list && prev?.attrs.list && !n.attrs.loose && (n.attrs.level > 0 || kind(prev) === kind(n)) ? '\n' : '\n\n'
      else if (src === 0) out += this.lines.slice(0, was!.from).map((l) => l + '\n').join('')
      out += same ? this.lines.slice(was!.from, was!.to).join('\n') : write(n, count, this.how)
      last = src ?? -2; prev = n
    })
    const tail = this.was.length && last === this.was.length - 1 ? this.lines.slice(this.was[last].to) : ['']
    if (tail.length) out += '\n' + tail.join('\n')
    return writePlain(this.plain, out)
  }
}

export function markdownOf(doc: Node): string {
  let out = '', prev: Node | null = null
  const count: { n: number; kind: string }[] = []
  doc.forEach((n) => { const l = n.attrs.list ? n.attrs.level : -1; count.length = Math.min(count.length, l + 1); if (l >= 0) { const c = count[l]; if (c?.kind === n.attrs.list) c.n++; else count[l] = { kind: n.attrs.list, n: 1 } } if (prev) out += n.attrs.list && prev.attrs.list ? '\n' : '\n\n'; out += write(n, count); prev = n })
  return out + '\n'
}

const para = (a: Record<string, unknown>, k: Node[]) => schema.nodes.paragraph.create(a, k)
function inline(t: Token): Node[] {
  const out: Node[] = [], open: { f?: Partial<Fmt>; m?: Mark }[] = []
  const marks = (extra: Partial<Fmt> = {}): readonly Mark[] => { let m: readonly Mark[] = [], f: Partial<Fmt> = { ...extra }; for (const o of open) { if (o.m) m = o.m.addToSet(m); Object.assign(f, o.f) } return Object.keys(f).length ? setFmt(m, f) : m }
  for (const c of t.children ?? []) {
    if (c.type === 'text') { if (c.content) out.push(schema.text(c.content, marks())) }
    else if (c.type === 'softbreak') out.push(schema.nodes.br.create({ soft: true }, null, marks()))
    else if (c.type === 'hardbreak') out.push(schema.nodes.br.create(null, null, marks()))
    else if (c.type === 'code_inline') out.push(schema.text(c.content, marks({ code: true })))
    else if (c.type === 'strong_open') open.push({ f: { b: true } })
    else if (c.type === 'em_open') open.push({ f: { i: true } })
    else if (c.type === 's_open') open.push({ f: { s: true } })
    else if (c.type === 'link_open') open.push({ m: schema.marks.link.create({ href: c.attrGet('href') ?? '' }) })
    else if (/_close$/.test(c.type)) open.pop()
    else if (c.type === 'image') { const src = String(c.attrGet('src') ?? ''); out.push(/^data:image/.test(src) ? schema.nodes.image.create({ src, alt: c.content, path: src }, null, marks()) : schema.nodes.bit.create({ label: 'Picture: ' + (c.content || src), md: `![${c.content}](${src}${c.attrGet('title') ? ` "${c.attrGet('title')}"` : ''})` }, null, marks())) }
    else if (c.type === 'html_inline') out.push(schema.nodes.bit.create({ label: c.content, md: c.content }, null, marks()))
  }
  return out
}
function table(ts: Token[]): Node {
  const rows: Node[] = []
  let cells: Node[] = []
  for (let i = 0; i < ts.length; i++) {
    const t = ts[i]
    if (t.type === 'tr_open') cells = []
    else if (t.type === 'tr_close') rows.push(schema.nodes.table_row.create(null, cells))
    else if (t.type === 'th_open' || t.type === 'td_open') { const align = /text-align:(\w+)/.exec(String(t.attrGet('style') ?? ''))?.[1] ?? null; cells.push(schema.nodes[t.type === 'th_open' ? 'table_header' : 'table_cell'].create({ align }, para({}, inline(ts[i + 1])))) }
  }
  return schema.nodes.table.create(null, rows)
}

const kind = (n: Node) => String(n.attrs.list).replace(/\d+$/, '')
function write(n: Node, count: { n: number; kind: string }[], how = { dot: '-', num: '.', deep: 2 }): string {
  const t = n.type.name, a = n.attrs
  if (t === 'kept') return a.md ?? ''
  if (t === 'rule') return '---'
  if (t === 'code') { const f = /```/.test(n.textContent) ? '````' : '```'; return `${f}${a.lang}\n${n.textContent}\n${f}` }
  if (t === 'table') {
    const rows: string[][] = [], al: string[] = []
    n.forEach((r, _, i) => { const row: string[] = []; r.forEach((c, _o, j) => { const w: string[] = []; c.forEach((p) => { w.push(words(p).replace(/\|/g, '\\|').replace(/\n/g, ' ')) }); row.push(w.join('<br>')); if (!i) al[j] = c.attrs.align }); rows.push(row) })
    const wide = rows[0].map((_, j) => Math.max(3, ...rows.map((r) => (r[j] ?? '').length)))
    const line = (r: string[]) => '| ' + wide.map((w, j) => (r[j] ?? '').padEnd(w)).join(' | ') + ' |'
    return [line(rows[0]), '| ' + wide.map((w, j) => (al[j] === 'center' ? ':' + '-'.repeat(w - 2) + ':' : al[j] === 'right' ? '-'.repeat(w - 1) + ':' : '-'.repeat(w))).join(' | ') + ' |', ...rows.slice(1).map(line)].join('\n')
  }
  const s = words(n)
  if (a.list) {
    let pad = ''
    for (let i = 0; i < a.level; i++) pad += ' '.repeat(count[i] && count[i].kind.startsWith('number') ? String(count[i].n).length + 2 : how.deep)
    const mark = a.list.startsWith('number') ? `${count[a.level]?.n ?? 1}${how.num} ` : a.list === 'check' ? `${how.dot} [${a.checked ? 'x' : ' '}] ` : how.dot + ' '
    return pad + mark + s.replace(/\n/g, '\n' + pad + ' '.repeat(a.list.startsWith('number') ? mark.length : 2))
  }
  const h = /^Heading([1-6])$/.exec(a.style)
  if (h) return '#'.repeat(+h[1]) + ' ' + s.replace(/\n/g, ' ')
  if (a.style === 'Quote') return s.split('\n').map((l) => '> ' + l).join('\n')
  return s.replace(/^(\s*)([-+*]|#{1,6}|>)(?=\s|$)/, '$1\\$2').replace(/^(\d+)([.)])(?=\s)/, '$1\\$2').replace(/^(---+|===+)$/, '\\$1')
}
function words(p: Node): string {
  // Runs of the same look, with spaces moved outside the marks, because "** a**" is not bold.
  let out = ''
  const list: { t: string; f: Fmt; link: string | null }[] = []
  p.forEach((c) => {
    const f = fmtOf(c), link = (c.marks.find((m) => m.type.name === 'link')?.attrs.href as string) ?? null
    const t = c.isText ? (f.code ? c.text! : escape(c.text!)) : c.type.name === 'br' ? (c.attrs.soft ? '\n' : '  \n') : c.type.name === 'image' ? `![${c.attrs.alt}](${c.attrs.path ?? c.attrs.src})` : c.attrs.md ?? (c.attrs.field ? c.attrs.label : '')
    const last = list.at(-1)
    if (last && last.link === link && (['b', 'i', 's', 'code', 'u', 'va'] as const).every((k) => last.f[k] === f[k])) last.t += t; else list.push({ t, f, link })
  })
  for (const { t, f, link } of list) {
    const [, a, body, z] = /^(\s*)([\s\S]*?)(\s*)$/.exec(t)!
    const mid = String(body)
    if (!mid) { out += t; continue }
    let s = mid
    if (f.code) { const q = s.includes('`') ? '``' : '`'; s = q + (s.startsWith('`') || s.endsWith('`') ? ` ${s} ` : s) + q }
    if (f.i) s = `*${s}*`
    if (f.b) s = `**${s}**`
    if (f.s) s = `~~${s}~~`
    if (f.u) s = `<u>${s}</u>`
    if (f.va) s = f.va === 'super' ? `<sup>${s}</sup>` : `<sub>${s}</sub>`
    if (link !== null) s = `[${s}](${/[\s()]/.test(link) ? `<${link}>` : link})`
    out += a + s + z
  }
  return out
}
const escape = (s: string) => s.replace(/([\\`*[\]])/g, '\\$1').replace(/(^|[^\w])_|_(?=[^\w]|$)/g, (m) => m.replace('_', '\\_')).replace(/<(?=[a-zA-Z/!?])/g, '\\<')
