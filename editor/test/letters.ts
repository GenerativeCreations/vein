/** What the tests of OpenDocument letters and of Rich Text share: what a person sees in a letter, and random edits in it. */
import { schema, setFmt, fmtOf, PLAIN } from '../src/schema'
import { EditorState } from 'prosemirror-state'
import { addRowAfter, deleteRow, addColumnAfter, deleteColumn, TableMap } from 'prosemirror-tables'
export const b64 = (u: Uint8Array) => { let s = ''; for (let i = 0; i < u.length; i += 30000) s += String.fromCharCode(...u.subarray(i, i + 30000)); return btoa(s) }
const r1 = (x: any) => (typeof x === 'number' ? Math.round(x * 2) / 2 : x ?? null)
/** What a person sees: words, looks and layout, whatever the styles are called. */
export function view(d: any, doc: any = d.doc): string[] {
  const out: string[] = [], counts: Record<string, number[]> = {}, style = (id: string) => d.styles.get(id || d.normal)
  const fmt = (n: any, st: any) => { const f = fmtOf(n) as any, o: any = {}; for (const k of Object.keys(PLAIN)) if (!/^(x|more)$/.test(k)) { let v = f[k] ?? st?.fmt?.[k] ?? d.base[k] ?? null; if ((k === 'u' || k === 'color') && n.marks.some((m: any) => m.type.name === 'link')) continue; if (v === false) v = null; if (k === 'color' && v === '#000000') v = null; if (v === null && k === 'font') v = 'Times New Roman'; if (v === null && k === 'size') v = 10; if (k === 'hl' && /^(transparent|none)$/.test(v ?? '')) v = null; if (v !== null) o[k] = v } if (f.more && !/^(font-size|line-height)[^;]*;?$/.test(f.more)) o.more = f.more.replace(/--\w+:[^;]*;/g, ''); return JSON.stringify(o) }
  const go = (n: any, path: string) => {
    if (n.type.name === 'paragraph') {
      const a = n.attrs, st = style(a.style), p: any = {}
      for (const k of ['align', 'left', 'first', 'right', 'before', 'after', 'line', 'brk']) { let v = r1(a[k] ?? st?.para?.[k] ?? d.basePara[k]); if (v === 'start' || v === 'left' || v === 0 || v === false || v === '1' || v === '') v = null; if (v !== null) p[k] = v }
      const list = a.list ?? st?.para?.list, lv = a.list ? a.level : st?.para?.level ?? 0
      if (list && list !== '0') { const L = d.nums.get(list)?.[lv]; const sg: any = { '\uf0b7': '•', '\uf0a7': '▪', '\uf0d8': '➢', '\uf0fc': '✓', '\uf076': '❖' }; p.list = (L ? [L.fmt, sg[L.text] ?? L.text, lv, r1(L.left), r1(L.hang)] : [String(list), lv]).join('|'); if (L && a.left === null && r1(L.left)) p.left ??= r1(L.left); if (L && a.first === null && r1(-L.hang)) p.first ??= r1(-L.hang); const c = (counts[list] ??= []); c[lv] = (c[lv] ?? 0) + 1; c.length = lv + 1; if (L && L.fmt !== 'bullet') p.no = c[lv] }
      if (a.pm) p.pm = a.pm.kind + a.pm.who; if (a.sect !== null) p.sect = 1
      const runs: [string, string][] = []; n.forEach((c: any) => { const t = c.type.name === 'bit' && !c.attrs.label && !c.attrs.foot ? '' : c.isText ? c.text : c.type.name === 'image' ? `[image ${Math.round(c.attrs.w)}x${Math.round(c.attrs.h)}]` : c.type.name === 'br' ? '\n' : c.type.name === 'newpage' ? '[page]' : `[${c.type.name} ${c.attrs.label || c.attrs.foot || ''}]`, k = (c.isText || c.type.name === 'br' ? fmt(c, st) : '') + c.marks.filter((m: any) => !/^(fmt|ctl|ptab)$/.test(m.type.name)).map((m: any) => ` ${m.type.name}${m.attrs.href ?? m.attrs.who ?? ''}`).join(''); if (!t) return; const l = runs.at(-1); if (l && l[1] === k) l[0] += t; else runs.push([t, k]) })
      let part: string[] = []; const say = (more = true) => { const { sect, pm, ...rest } = p; out.push(path + '¶' + JSON.stringify(Object.entries(more ? rest : p).sort()) + ' ' + part.join(' + ')); part = [] }
      runs.forEach(([t, k]) => { const ps = t.split('[page]'); ps.forEach((x, j) => { if (j) { const had = part.length; if (had) say(); p.brk = true; if (had) { delete p.first; delete p.before; delete p.list; } } if (x) part.push(JSON.stringify(x) + k) }) }); say()
    } else if (n.type.name === 'table') { out.push(path + 'table ' + TableMap.get(n).width + 'x' + TableMap.get(n).height); n.forEach((r: any) => r.forEach((c: any) => { out.push(`${path}cell ${c.attrs.colspan}x${c.attrs.rowspan} ${c.attrs.fill ?? ''}`); c.forEach((b: any) => go(b, path + '  ')) })) }
    else out.push(`${path}${n.type.name} ${n.attrs.label ?? ''} ${n.attrs.text ?? ''}`)
  }
  doc.forEach((n: any) => go(n, '')); return out
}
function rng(seed: number) { return () => { seed = (seed + 0x6d2b79f5) | 0; let t = Math.imul(seed ^ (seed >>> 15), 1 | seed); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296 } }
const PNG = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8DwHwAFBQIAX8jx0gAAAABJRU5ErkJggg=='
export function edit(d: any, seed: number, log: string[]) {
  const R = rng(seed), pick = <T,>(l: T[]): T => l[Math.floor(R() * l.length)]; let st = EditorState.create({ doc: d.doc })
  for (let k = 0, N = 1 + Math.floor(R() * 4); k < N; k++) {
    const ps: [any, number][] = []; st.doc.descendants((n: any, p: number) => { if (n.type.name === 'paragraph') ps.push([n, p]); return !n.isTextblock })
    const [n, p] = pick(ps), from = p + 1 + Math.floor(R() * (n.content.size + 1)), to = Math.min(p + 1 + n.content.size, from + 1 + Math.floor(R() * 12)), tr = st.tr, what = pick(['type', 'bold', 'color', 'size', 'font', 'plain', 'align', 'indent', 'space', 'style', 'list', 'nolist', 'level', 'split', 'join', 'cut', 'image', 'break', 'row', 'norow', 'col', 'nocol', 'ins', 'del', 'page', 'move', 'link', 'caps', 'sub', 'hl', 'line'])
    const marks = (f: any) => { if (to > from) st.doc.nodesBetween(from, to, (c: any, q: number) => { if (c.isText) { const a = Math.max(q, from), b = Math.min(q + c.nodeSize, to); tr.removeMark(a, b, schema.marks.fmt); const m = setFmt(c.marks, f).find((x: any) => x.type.name === 'fmt'); if (m) tr.addMark(a, b, m) } }) }, attr = (a: any) => tr.setNodeMarkup(p, null, { ...n.attrs, ...a })
    try {
      if (what === 'type') tr.insertText(pick(['new ', ' two  spaces ', 'a\tb', 'é<&>"']), from)
      else if (what === 'bold') marks({ b: !fmtOf(n.firstChild ?? n).b }); else if (what === 'color') marks({ color: pick(['#ff0000', '#1a5fd0']) }); else if (what === 'size') marks({ size: pick([8, 14, 20.5]) }); else if (what === 'font') marks({ font: pick(['Courier New', 'Georgia']) }); else if (what === 'caps') marks({ caps: true }); else if (what === 'sub') marks({ va: pick(['sub', 'super']) }); else if (what === 'hl') marks({ hl: '#ffff00' })
      else if (what === 'plain') marks({ ...PLAIN }); else if (what === 'align') attr({ align: pick(['center', 'right', 'justify', 'left']) }); else if (what === 'indent') attr({ left: pick([0, 36, 50]), first: pick([null, -18, 20]) }); else if (what === 'space') attr({ before: pick([0, 12]), after: pick([0, 6, 20]) }); else if (what === 'line') attr({ line: pick(['1.5', '2', '18pt']) })
      else if (what === 'style') attr({ style: pick(['', 'Heading1', 'Heading2', 'Quote', ...[...d.styles.values()].filter((s: any) => s.kind === 'paragraph').map((s: any) => s.id)]) })
      else if (what === 'list') attr({ list: pick(['bullet', 'number', ...ps.map(([q]) => q.attrs.list).filter(Boolean)]), level: pick([0, 0, 1, 2]), left: null, first: null }); else if (what === 'nolist') attr({ list: null, level: 0 }); else if (what === 'level') { if (n.attrs.list) attr({ level: Math.min(8, n.attrs.level + 1) }) }
      else if (what === 'split') tr.split(from, 1, [{ type: n.type, attrs: { ...n.attrs, sect: null } }]); else if (what === 'join') { if (st.doc.resolve(p).nodeBefore?.type.name === 'paragraph' && st.doc.resolve(p).nodeBefore!.attrs.sect === null) tr.join(p) } else if (what === 'cut') { if (R() < 0.5 || n.attrs.sect !== null) tr.delete(from, to); else if (st.doc.resolve(p).parent.childCount > 1) tr.delete(p, p + n.nodeSize) }
      else if (what === 'image') tr.insert(from, schema.nodes.image.create({ src: PNG, w: 60, h: 40, alt: 'dot' })); else if (what === 'break') tr.insert(from, schema.nodes.br.create()); else if (what === 'page') { if (st.doc.resolve(p).depth === 0) tr.insert(from, schema.nodes.newpage.create()) }
      else if (what === 'ins') tr.replaceWith(from, from, schema.text('added', [schema.marks.ins.create({ who: 'Zed', when: '2026-01-02T03:04:05Z' })])); else if (what === 'del') { if (to > from) tr.addMark(from, to, schema.marks.del.create({ who: 'Zed', when: '2026-01-02T03:04:05Z' })) }
      else if (what === 'link') { if (to > from) tr.addMark(from, to, schema.marks.link.create({ href: 'https://example.com/a?b=1&c=2' })) }
      else if (what === 'move') { const q = pick(ps)[1]; if (n.attrs.sect === null && st.doc.resolve(p).depth === 0) { const c = n; tr.delete(p, p + n.nodeSize); tr.insert(tr.mapping.map(q), c) } }
      else { const cells: number[] = []; st.doc.descendants((c: any, q: number) => { if (c.type.name === 'table_cell') cells.push(q + 2); return true }); if (!cells.length) continue; const q = pick(cells), s2 = st.apply(st.tr.setSelection((st.selection.constructor as any).near(st.doc.resolve(q)))); ({ row: addRowAfter, norow: deleteRow, col: addColumnAfter, nocol: deleteColumn } as any)[what](s2, (t: any) => { st = s2.apply(t) }); log.push(what); continue }
      st = st.apply(tr); log.push(`${what} @${p}`)
    } catch (e) { log.push(`(${what} no: ${(e as Error).message.slice(0, 60)})`) }
  }
  return st.doc
}
/** Where two lists of lines differ, both ways. */
export function differ(want: string[], got: string[]): string[] { let i = 0, j = 0; while (i < want.length && i < got.length && want[i] === got[i]) i++; while (j < want.length - i && j < got.length - i && want[want.length - 1 - j] === got[got.length - 1 - j]) j++; const a = want.slice(i, want.length - j), c = got.slice(i, got.length - j); return [...a.slice(0, 3).map((x) => '  want ' + x.slice(0, 420)), ...c.slice(0, 3).map((x) => '  got  ' + x.slice(0, 420))] }
