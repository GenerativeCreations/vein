/** The same hands for a program: reading slides, picking things on them, and changing them. */
import type { Ask } from './kit'
import { att, deep, kid, kids, place } from './ooxml'
import { byId, nv, piece, plain, props, type Item } from './deck'
import { cellsOf, geomOf } from './slidedraw'
import { fillIn, dml, LN, solidXml, SP } from './dml'
import { fillCells, setLink, setText, type Desk } from './slides'
import { known } from './shapes'
import { effectName, EFFECTS, motions, newMotion, readChange, setMotions, writeChange, type Start } from './motion'
import { rowsOf, withRows, type Rows } from './deckchart'
import type { Chart, Kind } from './chart'
import { recast } from './slidepanel'

const r1 = (n: number) => Math.round(n * 10) / 10
export async function deckAgent(D: Desk, q: Ask): Promise<unknown> {
  const { deck } = D, all = () => deck.now.slides, words = (b: Element | null) => kids(b).filter((p) => p.localName === 'p').map(plain).join('\n').replace(/\v/g, '\n')
  D.stop()
  const tell = (it: Item): Record<string, unknown> => {
    const p = D.placeOf(it), t = it.kind === 'table' ? cellsOf(deep(it.el, 'tbl')[0]) : null, b = it.kind === 'chart' ? D.bookOf(it) : null
    return { id: it.id, kind: it.kind, name: it.name || undefined, placeholder: it.ph?.type, form: it.kind === 'shape' ? att(geomOf(it), 'prst') ?? undefined : undefined, text: it.kind === 'shape' ? words(kid(it.el, 'txBody')) || undefined : undefined, x: r1(p.cx - p.w / 2), y: r1(p.cy - p.h / 2), w: r1(p.w), h: r1(p.h), turned: r1(p.rot) || undefined, description: nv(it.el)?.getAttribute('descr') || undefined, cells: t?.rows.map((r) => kids(r).filter((e) => e.localName === 'tc').map((e) => words(kid(e, 'txBody')))), chart: b ? { kind: b.chart.kind, title: b.chart.title.replace('\u0001', '') || undefined, rows: b.rows } : undefined, inside: it.kids?.map(tell) }
  }
  const textOf = (path: string, l: Item[] = deck.items(path)): string => l.map((it) => (it.kids ? textOf(path, it.kids) : it.kind === 'table' ? cellsOf(deep(it.el, 'tbl')[0]).rows.map((r) => kids(r).filter((e) => e.localName === 'tc').map((e) => words(kid(e, 'txBody'))).join('\t')).join('\n') : words(kid(it.el, 'txBody')))).filter(Boolean).join('\n')
  const slideInfo = (path: string) => { const doc = deck.doc(path), c = readChange(doc), n = deck.notes(path), m = motions(doc); return { layout: deck.nameOf(deck.under(path)[0] ?? path), notes: n || undefined, hidden: deck.hidden(path) || undefined, transition: c.kind ? { kind: c.kind, seconds: c.ms / 1000, after: c.after === null ? undefined : c.after / 1000 } : undefined, animations: m.length ? m.map((x, i) => ({ n: i + 1, id: x.spid, effect: effectName(x), start: x.start, seconds: x.ms / 1000 })) : undefined } }
  if (q.page) { const s = all()[q.page - 1]; if (!s) throw new Error(`There are ${all().length} slides.`); if (s.path !== D.at) { D.masters = false; D.chosen.clear(); D.go(s.path) } }
  if (q.do === 'read') {
    const S = deck.size, base = { kind: 'slides', pages: all().length, page: D.index + 1, w: r1(S.w), h: r1(S.h) }
    if (q.page) return { ...base, ...slideInfo(D.at), things: deck.items(D.at).map(tell), text: textOf(D.at) }
    return { ...base, layouts: deck.masters.flatMap((m) => deck.layouts(m)).map((l) => deck.nameOf(l)), text: all().map((s, i) => `Slide ${i + 1}${deck.hidden(s.path) ? ' (hidden)' : ''}\n${textOf(s.path)}${deck.notes(s.path) ? '\nNotes: ' + deck.notes(s.path) : ''}`).join('\n\n') }
  }
  const everywhere = (l: Item[]): Item[] => l.flatMap((i) => [i, ...(i.kids ? everywhere(i.kids) : [])]), wanted = (): Item[] => {
    if (q.id !== undefined) { const it = D.item(String(q.id)); if (!it) throw new Error('Nothing on this slide has that id. Read the page again.'); return [it] }
    if (q.text !== undefined && q.do === 'pick') { const l = everywhere(deck.items(D.at)).filter((i) => i.name === q.text || textOf(D.at, [i]).includes(q.text!)).filter((i) => i.kind !== 'group'); return l.slice((q.nth ?? 1) - 1, q.nth ?? 1) }
    return q.all ? deck.items(D.at) : D.items
  }
  if (q.do === 'pick') {
    let l = wanted()
    if (!l.length && q.text && !q.page) for (const s of all()) if (textOf(s.path).includes(q.text)) { D.go(s.path); l = wanted(); break }
    const c = /^(\d+),(\d+)(?::(\d+),(\d+))?$/.exec(q.range ?? ''); D.pick(l.map((i) => i.id), c && l[0]?.kind === 'table' ? [+c[1] - 1, +c[2] - 1, +(c[3] ?? c[1]) - 1, +(c[4] ?? c[2]) - 1] : null)
    return { page: D.index + 1, picked: D.items.map(tell) }
  }
  const s = (q.set ?? {}) as Record<string, unknown>, num = (k: string) => (s[k] === undefined ? undefined : Number(s[k])), done = () => ({ page: D.index + 1, wrote: D.items.map(tell), ...(D.items.length ? {} : slideInfo(D.at)) })
  if (s.add !== undefined) {
    const kind = String(s.add), S = deck.size, x = q.x ?? num('x') ?? S.w * 0.3, y = q.y ?? num('y') ?? S.h * 0.3, w = q.w ?? num('w'), h1 = q.h ?? num('h')
    if (kind === 'slide') { const l = deck.masters.flatMap((m) => deck.layouts(m)), want = s.layout ? l.find((p) => deck.nameOf(p).toLowerCase() === String(s.layout).toLowerCase()) : undefined; if (s.layout && !want) throw new Error(`The layouts are: ${l.map((p) => deck.nameOf(p)).join(', ')}.`); D.newSlide(want); const put = (type: RegExp, t: unknown) => { const it = deck.items(D.at).find((i) => i.ph && type.test(i.ph.type)); if (it && t !== undefined) D.edit((_d, doc) => setText(D.bodyPr(byId(doc, it.id)!).parentElement!, String(t)), '', [it.id]) }; put(/^(title|ctrTitle)$/, s.title); put(/^(body|obj|subTitle)$/, q.text ?? s.text); if (s.notes !== undefined) { const at = D.at; D.edit((d) => d.note(at, String(s.notes))) } return { page: D.index + 1, ...slideInfo(D.at), things: deck.items(D.at).map(tell) } }
    if (kind === 'table') { const v = q.values ?? [['', ''], ['', '']]; D.table(v.length, Math.max(...v.map((r) => r.length)), v) } else if (kind === 'chart') D.chart(String(s.kind ?? 'column') as Kind, (q.values as Rows | undefined) ?? null)
    else { const name = kind === 'text' ? 'textbox' : kind; if (name !== 'textbox' && !/^(arrow|twoArrow)$/.test(name) && !known(name)) throw new Error('No shape has that name. Shapes have the names of the file format, such as rect, roundRect, ellipse, rightArrow or star5; text makes a text box.'); D.shape(name, { x, y, w: w ?? (name === 'textbox' ? 320 : 180), h: h1 ?? (name === 'textbox' ? 40 : /^(line|arrow|twoArrow)$/.test(name) ? 0 : 110), rot: 0, fx: false, fy: false }, q.text ?? '') }
    delete s.add; delete s.x; delete s.y; if (kind !== 'table' && kind !== 'chart') { delete s.w; delete s.h } delete s.kind; q = { ...q, id: undefined, text: undefined, values: undefined, x: undefined, y: undefined, w: undefined, h: undefined, all: false }
    if (!Object.keys(s).length) return done()
  } else if (q.id !== undefined) D.pick([wanted()[0].id])
  else if (q.all) D.pick(deck.items(D.at).map((i) => i.id))
  else if (q.page && !Object.keys(s).some((k) => /^(fill|line|x|y|w|h|rot|bold|size|color|font)$/.test(k))) D.pick([])
  const has = D.items.length > 0
  if (q.text !== undefined) {
    const it = D.one(); if (!it) throw new Error('Pick one thing first, or say its id.')
    const c = /^(\d+),(\d+)$/.exec(q.range ?? '')
    if (it.kind === 'table') { if (!c && !D.cells) throw new Error('Say which cell in range, such as "2,1" for the second row and the first column, or give values.'); D.edit((_d, doc) => fillCells(byId(doc, it.id)!, [[q.text]], c ? +c[1] - 1 : D.cells![0], c ? +c[2] - 1 : D.cells![1]), '', [it.id]) }
    else if (it.kind === 'shape') D.edit((_d, doc) => setText(D.bodyPr(byId(doc, it.id)!).parentElement!, q.text!), '', [it.id])
    else throw new Error('This has no words of its own.')
  }
  if (q.values) { const it = D.one(); if (it?.kind === 'chart') D.setChart(it, (c: Chart, w) => withRows(c, q.values as Rows, w.palette)); else if (it?.kind === 'table') { const c = /^(\d+),(\d+)/.exec(q.range ?? ''); D.edit((_d, doc) => fillCells(byId(doc, it.id)!, q.values!, c ? +c[1] - 1 : 0, c ? +c[2] - 1 : 0), '', [it.id]) } else throw new Error('Values go into a table or a chart.') }
  const geo = { x: q.x ?? num('x'), y: q.y ?? num('y'), w: q.w ?? num('w'), h: q.h ?? num('h'), rot: num('rot') }
  if (Object.values(geo).some((v) => v !== undefined)) { if (!has) throw new Error('Pick something first, or say its id.'); D.transform((p) => { const w = geo.w ?? p.w, h1 = geo.h ?? p.h, x = geo.x ?? p.cx - p.w / 2, y = geo.y ?? p.cy - p.h / 2; return { ...p, w, h: h1, cx: x + w / 2, cy: y + h1 / 2, rot: geo.rot ?? p.rot } }) }
  for (const [k, v] of Object.entries({ size: q.size, color: q.color, ...s } as Record<string, unknown>)) {
    if (v === undefined || /^(x|y|w|h|rot)$/.test(k)) continue
    const on = v === true || v === '1' || v === 1 ? '1' : v === false || v === '0' || v === 0 ? '0' : String(v)
    if (/^(bold|italic|underline|strike)$/.test(k)) D.words(k as 'bold', on); else if (/^(size|font|color|highlight)$/.test(k)) D.words(k as 'size', String(v))
    else if (k === 'align') D.paras('align', { left: 'l', center: 'ctr', right: 'r', justify: 'just' }[String(v)] ?? 'l'); else if (k === 'bullets') D.paras(on === '0' ? 'none' : 'bullet', '•'); else if (k === 'numbers') D.paras(on === '0' ? 'none' : 'number', 'arabicPeriod'); else if (k === 'level') D.paras('level', String(v)); else if (k === 'spacing') D.paras('line', String(v))
    else if (k === 'anchor') D.each((e) => { if (e.localName === 'sp') D.bodyPr(e).setAttribute('anchor', { top: 't', middle: 'ctr', bottom: 'b' }[String(v)] ?? 't') }, '', true)
    else if (k === 'fill') D.fillWith((_d, doc) => (v ? solidXml(doc, String(v)) : dml(doc, 'noFill'))); else if (k === 'line') D.lineColor(v ? String(v) : ''); else if (k === 'lineWidth') D.line((l, doc) => { l.setAttribute('w', String(Math.round(Number(v) * 12700))); if (!fillIn(l)) place(l, solidXml(doc, 'tx1'), LN) })
    else if (k === 'form') { if (!known(String(v))) throw new Error('No shape has that name.'); D.each((e) => { const p = props(e)!; kid(p, 'custGeom')?.remove(); kid(p, 'prstGeom')?.remove(); place(p, piece(e.ownerDocument, `<a:prstGeom prst="${v}"><a:avLst/></a:prstGeom>`), SP) }) }
    else if (k === 'name' || k === 'description') D.each((e) => nv(e)!.setAttribute(k === 'name' ? 'name' : 'descr', String(v))); else if (k === 'link') setLink(D, String(v ?? ''))
    else if (k === 'delete') { if (has) { const p = D.picked; D.remove(); if (D.picked.length && D.picked.every((i) => p.includes(i))) D.remove() } else D.removeSlides() } else if (k === 'group') D.group(); else if (k === 'ungroup') D.ungroup(); else if (k === 'order') D.order(({ front: 'front', back: 'back', forward: 'up', backward: 'down' } as const)[String(v) as 'front'] ?? 'front')
    else if (k === 'duplicate') D.duplicate(); else if (k === 'chart') { const it = D.one(); if (it?.kind !== 'chart') throw new Error('Pick a chart first.'); D.setChart(it, (c, w) => { const { kind, ...rest } = v as Partial<Chart>; return { ...(kind ? recast(c, kind, w.palette) : c), ...rest } }) }
    else if (k === 'notes') { const at = D.at; D.edit((d) => d.note(at, String(v))) } else if (k === 'hidden') { if (deck.hidden(D.at) !== (on === '1')) D.hide() } else if (k === 'background') D.background(v ? (_d, doc) => solidXml(doc, String(v)) : null)
    else if (k === 'layout') { const l = deck.masters.flatMap((m) => deck.layouts(m)), t = l.find((p) => deck.nameOf(p).toLowerCase() === String(v).toLowerCase()); if (!t) throw new Error(`The layouts are: ${l.map((p) => deck.nameOf(p)).join(', ')}.`); D.layout(t) }
    else if (k === 'move') { const sl = D.slide; if (sl) { const to = Number(v) - 1; D.moveSlides([sl], to > D.index ? to + 1 : to) } } else if (k === 'transition') { const o = (typeof v === 'object' && v ? v : { kind: v }) as { kind?: string; seconds?: number; after?: number | null; all?: boolean }; D.edit((d) => { for (const p of o.all ? all().map((x) => x.path) : [D.at]) { const doc = d.doc(p), c = readChange(doc); writeChange(doc, { ...c, kind: o.kind === undefined ? c.kind : o.kind === 'none' ? '' : o.kind, dir: '', ms: o.seconds !== undefined ? o.seconds * 1000 : c.ms, after: o.after === undefined ? c.after : o.after === null ? null : o.after * 1000 }) } }) }
    else if (k === 'animate') { const o = (typeof v === 'object' && v ? v : { effect: v }) as { effect?: string; start?: Start; seconds?: number }, e = EFFECTS.find(([, n]) => n.toLowerCase() === String(o.effect).toLowerCase()); if (!e) throw new Error(`The animations are: ${EFFECTS.map(([, n]) => n).join(', ')}.`); const ids = [...D.picked]; if (!ids.length) throw new Error('Pick something first.'); D.edit((_d, doc) => setMotions(doc, [...motions(doc), ...ids.map((i, n) => newMotion(doc, i, e[0], n ? 'with' : o.start ?? 'click', (o.seconds ?? 0.5) * 1000))])) }
    else if (k === 'still') D.edit((_d, doc) => setMotions(doc, motions(doc).filter((m) => D.picked.length && !D.picked.includes(m.spid)))); else throw new Error(`Slides know no "${k}".`)
  }
  return done()
}
