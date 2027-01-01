/** Pivot tables of OpenDocument spreadsheets, to and from the form pivot.ts works with. What that form has no word for makes the table one that only stands there. */
import { Package, att, kid, kids } from './ooxml'
import { PARTS, columnsNamed, dayOf, keyOf, layOut, placeId, placeName, valueName, type As, type Column, type DatePart, type How, type Key, type Pivot, type Place, type Val } from './pivot'
import { readPivots, writePivot, type Around } from './pivotxml'
import { placeIn, placeOut, type Called } from './odform'

type Attrs = Record<string, string | number | null | undefined>
const get = (e: Element | null | undefined, n: string) => e?.getAttribute(n) ?? ''
const HOW: Record<string, How> = { sum: 'sum', count: 'count', average: 'average', max: 'max', min: 'min', product: 'product', countnums: 'countNums', stdev: 'stdDev', stdevp: 'stdDevp', var: 'var', varp: 'varp', auto: 'sum' }
const SHOW: Record<string, As> = { 'member-difference': 'difference', 'member-percentage': 'percent', 'member-percentage-difference': 'percentDiff', 'running-total': 'runTotal', 'row-percentage': 'percentOfRow', 'column-percentage': 'percentOfCol', 'total-percentage': 'percentOfTotal', index: 'index' }
const LAYOUT = { 'tabular-layout': 'tabular', 'outline-subtotals-top': 'outline', 'outline-subtotals-bottom': 'outline' } as const
const MONTHS = 'Jan Feb Mar Apr May Jun Jul Aug Sep Oct Nov Dec'.split(' ')
const BUILT: Record<string, string> = { 1: '0', 2: '0.00', 3: '#,##0', 4: '#,##0.00', 9: '0%', 10: '0.00%', 14: 'm/d/yyyy', 15: 'd-mmm-yy', 16: 'd-mmm', 17: 'mmm-yy', 18: 'h:mm AM/PM', 19: 'h:mm:ss AM/PM', 20: 'h:mm', 21: 'h:mm:ss', 22: 'm/d/yyyy h:mm' }
const isDate = (p: string) => /[ymdhs]/i.test(p.replace(/"[^"]*"|\\.|\[[^\]]*\]/g, '').replace(/General/gi, ''))

/** The cells a table adds up, straight from the sheets of a workbook. */
class Cells {
  private at = new Map<string, Map<string, { v: Val; p: string }>>(); private ways: string[]; private words: string[]
  constructor(private pack: Package) {
    const st = pack.xml('xl/styles.xml')?.documentElement, own = new Map(kids(kid(st, 'numFmts')).map((e) => [att(e, 'numFmtId') ?? '', att(e, 'formatCode') ?? ''])); this.ways = kids(kid(st, 'cellXfs')).map((x) => { const i = att(x, 'numFmtId') ?? '0'; return own.get(i) ?? BUILT[i] ?? '' })
    this.words = kids(pack.xml('xl/sharedStrings.xml')?.documentElement).filter((e) => e.localName === 'si').map(words)
  }
  private sheet(path: string) {
    let m = this.at.get(path); if (m) return m; this.at.set(path, m = new Map())
    for (const row of kids(kid(this.pack.xml(path)?.documentElement, 'sheetData'))) for (const c of kids(row)) { const t = att(c, 't') ?? 'n', v = kid(c, 'v')?.textContent ?? '', is = kid(c, 'is'), x: Val = t === 'inlineStr' ? words(is) : t === 's' ? this.words[+v] ?? '' : t === 'b' ? v === '1' : t === 'str' || t === 'e' ? v : v === '' ? null : +v; if (x !== null && x !== '') m.set((att(c, 'r') ?? '').toUpperCase(), { v: x, p: this.ways[+(att(c, 's') ?? 0)] ?? '' }) }
    return m
  }
  /** How the numbers of a finished table are written: the cells at its end tell it for each value. */
  formats(path: string, p: Pivot) {
    const m = this.sheet(path), V = p.on.values, n = V.length; V.forEach((v, i) => { const back = n - 1 - i, r = p.row + p.rows - 1 - (p.valuesOnRows ? back : 0), c = p.col + p.cols - 1 - (p.valuesOnRows || n < 2 ? 0 : back), x = m.get(letter(c) + (r + 1)); if (x && typeof x.v === 'number' && x.p && x.p !== 'General') v.format = x.p })
  }
  columns(path: string, b: { r: number; c: number; r2: number; c2: number }): Column[] {
    const m = this.sheet(path), n = letter, cs = Array.from({ length: b.c2 - b.c + 1 }, (_, i) => b.c + i), heads = cs.map((c) => String(m.get(n(c) + (b.r + 1))?.v ?? '')); if (heads.some((h) => !h)) throw new Error('no name')
    return columnsNamed(heads).map((name, i) => { const v: Val[] = [], ps = new Map<string, number>(); let num = 0; for (let r = b.r + 1; r <= b.r2; r++) { const x = m.get(n(cs[i]) + (r + 1)); v.push(x?.v ?? null); if (typeof x?.v === 'number') { num++; ps.set(x.p, (ps.get(x.p) ?? 0) + 1) } } const p = [...ps].sort((a, q) => q[1] - a[1])[0]?.[0] ?? '', date = num > 0 && isDate(p); return { name, v, date, ...(p && { format: p }) } })
  }
}
const words = (e: Element | null) => (e ? [...e.getElementsByTagNameNS('*', 't')].filter((t) => t.parentElement?.localName !== 'rPh').map((t) => t.textContent ?? '').join('') : '')
const PLACE = /^(.*)!\$?([A-Z]+)\$?(\d+):\$?([A-Z]+)\$?(\d+)$/s, col = (s: string) => [...s].reduce((a, q) => a * 26 + q.charCodeAt(0) - 64, 0) - 1
const letter = (i: number) => { let s = ''; for (i++; i > 0; i = Math.floor((i - 1) / 26)) s = String.fromCharCode(65 + ((i - 1) % 26)) + s; return s }
const boxIn = (f: string | null) => { const m = PLACE.exec(f ?? ''); return m ? { sheet: m[1].replace(/^'(.*)'$/s, '$1').replace(/''/g, "'"), r: +m[3] - 1, c: col(m[2]), r2: +m[5] - 1, c2: col(m[4]) } : null }

/** The days of a column as the cells of the file show them. The file knows them by that. */
const shownAs = new WeakMap<Column, Map<Key, string>>()
/** What LibreOffice calls a thing in a field. */
function called(c: Column, q: { part?: DatePart }, show: (p: string, v: number) => string): (k: Key) => string {
  const t = new Map(c.v.map((v) => [keyOf(v), typeof v === 'number' ? (c.date ? shownAs.get(c)?.get(keyOf(v)) ?? show(c.format ?? 'yyyy-mm-dd', v) : String(v)) : typeof v === 'boolean' ? (v ? 'TRUE' : 'FALSE') : v ?? '']))
  return (k) => { if (!q.part) return t.get(k) ?? k.slice(2); const n = +k.slice(2); return q.part === 'months' ? MONTHS[n - 1] ?? '' : q.part === 'quarters' ? 'Q' + n : q.part === 'days' ? `${String(dayOf(36525 + n).getUTCDate()).padStart(2, '0')}. ${MONTHS[dayOf(36525 + n).getUTCMonth()]}` : q.part === 'hours' ? String(n).padStart(2, '0') : String(n) }
}
const plain = (_p: string, v: number) => dayOf(v).toISOString().slice(0, 10)

/** One table of the file, or null when it does something the editor cannot do. */
function read(e: Element, name: string, sheets: string[], names: Called, data: (b: NonNullable<ReturnType<typeof boxIn>>) => Column[]): { p: Pivot; data: Column[] } | null {
  const src = kids(e).find((k) => k.nodeName === 'table:source-cell-range'), from = boxIn(placeIn(get(src, 'table:cell-range-address'), names)), to = boxIn(placeIn(get(e, 'table:target-range-address'), names)); if (!src || !from || !to || kid(src, 'filter') || !sheets.includes(from.sheet) || !sheets.includes(to.sheet)) return null
  const cols = data(from), on: Pivot['on'] = { rows: [], cols: [], pages: [], values: [] }, steps: NonNullable<Pivot['steps']> = {}, shapes: string[] = [], fields = kids(e).filter((k) => k.nodeName === 'table:data-pilot-field'), later: (() => boolean)[] = []; let onRows = false, last = '', below = false, repeat = false
  for (const f of fields) {
    const n = get(f, 'table:source-field-name'), o = get(f, 'table:orientation'), lv = kid(f, 'data-pilot-level'), g = kid(f, 'data-pilot-groups'), up = get(g, 'table:source-field-name') || n, by = get(g, 'table:grouped-by'); if (o === 'hidden') continue
    if (get(f, 'table:is-data-layout-field') === 'true') { if (o === 'row') onRows = true; last = o; continue } if (o === last) return null
    const c = cols.find((x) => x.name === up) ?? cols.find((x) => x.name.toLowerCase() === up.toLowerCase()); if (!c) return null
    if (o === 'data') {
      const how = HOW[get(f, 'table:function') || 'sum'], r = kid(f, 'data-pilot-field-reference'), way = get(r, 'table:type'); if (!how || (r && way !== 'none' && !SHOW[way])) return null
      const v: Pivot['on']['values'][number] = { f: c.name, how, name: '' }; v.name = get(f, 'tableooo:display-name') || get(f, 'table:display-name') || valueName(on, v); on.values.push(v)
      if (r && way && way !== 'none') { v.as = SHOW[way]; const b = get(r, 'table:field-name'), type = get(r, 'table:member-type'), one = get(r, 'table:member-name'); if (/^(member|running)/.test(way)) later.push(() => { const q = [...on.rows, ...on.cols].find((x) => x.f === b || placeName(x) === b), cc = cols.find((x) => x.name === q?.f); if (!q || !cc) return false; v.base = placeId(q); if (way !== 'running-total') { if (type === 'named') { const w = called(cc, q, plain), k = keysOf(cc, q).find((x) => w(x) === one); if (!k) return false; v.item = k } else v.item = type === 'next' ? 'next' : 'previous' } return true }) } continue
    }
    const list = ({ row: on.rows, column: on.cols, page: on.pages } as Record<string, Place[]>)[o]; if (!list) return null
    const q: Place = { f: c.name }
    if (g) { if (by) { if (!(by in PARTS) || (by === 'days' && +(get(g, 'table:step') || 1) > 1) || [get(g, 'table:start'), get(g, 'table:end')].some((x) => x && x !== 'auto')) return null; q.part = by as DatePart } else if (kid(g, 'data-pilot-group')) return null; else if (get(g, 'table:step')) steps[c.name] = { by: +get(g, 'table:step') || 1, ...(get(g, 'table:start') !== 'auto' && { from: +get(g, 'table:start') }), ...(get(g, 'table:end') !== 'auto' && { to: +get(g, 'table:end') }) }; else return null }
    const title = get(f, 'tableooo:display-name') || get(f, 'table:display-name') || (q.part ? n : ''); if (title && title !== placeName(q)) q.name = title
    const subs = kid(lv, 'data-pilot-subtotals'), kinds = kids(subs).map((s) => get(s, 'table:function')); if (kinds.some((k) => k !== 'auto')) return null; if (subs ? !kinds.length : !!lv && o !== 'page') q.sub = false
    const mem = kids(kid(lv, 'data-pilot-members')), w = called(c, q, plain), at = new Map(keysOf(c, q).map((k) => [w(k).toLowerCase(), k])), key = (m: Element) => at.get(get(m, 'table:name').toLowerCase()), hide: Key[] = [], shut: Key[] = [], names2: Record<string, string> = {}
    for (const m of mem) { const k = key(m), off = get(m, 'table:display') === 'false', t = get(m, 'tableooo:display-name') || get(m, 'table:display-name'); if (k === undefined) { if (off && !steps[c.name] && !q.part) return null; continue } if (off) hide.push(k); if (get(m, 'table:show-details') === 'false') shut.push(k); if (t && t !== w(k)) names2[k] = t }
    if (hide.length) q.hide = hide; if (shut.length) q.shut = shut; if (Object.keys(names2).length) q.called = names2
    const so = kid(lv, 'data-pilot-sort-info'), mode = get(so, 'table:sort-mode'), dir = get(so, 'table:order') === 'descending' ? 'down' : 'up'
    if (mode === 'manual' && mem.length) { const l = mem.map(key).filter((k): k is Key => k !== undefined); if (l.length) { q.sort = 'own'; q.order = l } } else if (mode === 'name') q.sort = dir; else if (mode === 'data') { const df = get(so, 'table:data-field'); later.push(() => { const i = on.values.findIndex((v) => v.name === df || v.f === df); if (i < 0) return false; q.sort = dir; q.by = i; return true }) }
    const top = kid(lv, 'data-pilot-display-info'); if (top && get(top, 'table:enabled') === 'true') later.push(() => { const i = on.values.findIndex((v) => v.name === get(top, 'table:data-field') || v.f === get(top, 'table:data-field')); if (i < 0) return false; q.limit = { kind: get(top, 'table:display-member-mode') === 'from-bottom' ? 'bottom' : 'top', n: +get(top, 'table:member-count') || 10, by: i }; return true })
    const la = kid(lv, 'data-pilot-layout-info'), m = get(la, 'table:layout-mode'); if (get(la, 'table:add-empty-lines') === 'true') return null; if (o === 'row') { shapes.push(get(la, 'loext:layout-mode') === 'compact-layout' || m === 'compact-layout' ? 'compact' : LAYOUT[m as 'tabular-layout'] ?? 'tabular'); if (m === 'outline-subtotals-bottom') below = true; if (get(lv, 'calcext:repeat-item-labels') === 'true') repeat = true }
    const one = get(f, 'table:selected-page'); if (o === 'page' && one && get(f, 'loext:ignore-selected-page') !== 'true') { const k = at.get(one.toLowerCase()); if (k === undefined) return null; q.pick = k }
    list.push(q)
  }
  if (!on.values.length || later.some((f) => !f())) return null; const key = shapes.length > 1 ? shapes.slice(0, -1) : shapes; if (new Set(key).size > 1) return null
  const total = get(e, 'table:grand-total') || 'both', above = (on.pages.length ? on.pages.length + 1 : 0) + (get(e, 'table:show-filter-button') === 'false' ? 0 : 2), T = kid(e, 'data-pilot-grand-total')
  const p: Pivot = { id: name, name, sheet: to.sheet, row: to.r + above, col: to.c, rows: Math.max(1, to.r2 - to.r - above + 1), cols: to.c2 - to.c + 1, source: `${from.sheet}!$${letter(from.c)}$${from.r + 1}:$${letter(from.c2)}$${from.r2 + 1}`, on, ...(Object.keys(steps).length && { steps }), ...(onRows && on.values.length > 1 && { valuesOnRows: true }), layout: (key[0] ?? 'tabular') as Pivot['layout'], ...(below && { below: true }), ...(repeat && { repeat: true }), ...((total === 'none' || total === 'row') && { noTotalRow: true }), ...((total === 'none' || total === 'column') && { noTotalCol: true }), look: '', ...(T && get(T, 'table:display-name') && { words: { total: get(T, 'table:display-name') } }), at: 0 }
  return { p, data: cols }
}
function keysOf(c: Column, q: { part?: DatePart }): Key[] {
  if (!q.part) return [...new Set(c.v.map(keyOf))]; const l = (a: number, b: number) => Array.from({ length: b - a + 1 }, (_, i) => 'g:' + (a + i)); if (q.part === 'months') return l(1, 12); if (q.part === 'quarters') return l(1, 4); if (q.part === 'days') return l(1, 366); if (q.part === 'hours') return l(0, 23)
  return [...new Set(c.v.filter((v): v is number => typeof v === 'number').map((v) => 'g:' + dayOf(v).getUTCFullYear()))]
}

/** The number of a format in the styles, which gets one when it has none. */
const idOf = (pack: Package, p: string): number => {
  const built = Object.entries(BUILT).find(([, v]) => v === p); if (built) return +built[0]; if (!p || p === 'General') return 0; const d = pack.xml('xl/styles.xml'), root = d?.documentElement; if (!d || !root) return 0; let l = kid(root, 'numFmts'); const had = kids(l).find((e) => att(e, 'formatCode') === p); if (had) return +att(had, 'numFmtId')!
  if (!l) { l = d.createElementNS(root.namespaceURI, 'numFmts'); root.prepend(l) } const id = Math.max(163, ...kids(l).map((e) => +(att(e, 'numFmtId') ?? 0))) + 1, e = d.createElementNS(root.namespaceURI, 'numFmt'); e.setAttribute('numFmtId', String(id)); e.setAttribute('formatCode', p); l.append(e); l.setAttribute('count', String(l.childElementCount)); pack.put('xl/styles.xml', d); return id
}
const around = (pack: Package, wb: XMLDocument): Around => {
  const rels = pack.rels('xl/workbook.xml'), st = pack.xml('xl/styles.xml')?.documentElement
  return { pack, wb, sheets: kids(kid(wb.documentElement, 'sheets')).map((e) => ({ id: att(e, 'name') ?? '', name: att(e, 'name') ?? '', path: rels.get(att(e, 'id') ?? '')?.target ?? '' })), formatId: (p) => idOf(pack, p), pattern: (id) => (id === null ? undefined : BUILT[id] ?? att(kids(kid(st, 'numFmts')).find((e) => att(e, 'numFmtId') === id), 'formatCode') ?? undefined), named: (n) => named(pack, wb, n) }
}
function named(pack: Package, wb: XMLDocument, n: string): string | null {
  for (const s of around0(pack, wb)) for (const r of pack.rels(s.path).values()) if (r.type === 'table') { const t = pack.xml(r.target)?.documentElement; if ((att(t, 'displayName') ?? att(t, 'name'))?.toLowerCase() === n.toLowerCase()) { const b = boxIn(`${s.id}!${att(t, 'ref')}`); if (b) return `${s.id}!$${letter(b.c)}$${b.r + 1}:$${letter(b.c2)}$${b.r2 + 1 - (/^(1|true)$/.test(att(t, 'totalsRowCount') ?? '') ? 1 : 0)}` } }
  const f = boxIn(kids(kid(wb.documentElement, 'definedNames')).find((e) => att(e, 'name')?.toLowerCase() === n.toLowerCase())?.textContent ?? null), t = kids(kid(wb.documentElement, 'definedNames')).find((e) => att(e, 'name')?.toLowerCase() === n.toLowerCase())?.textContent ?? ''; return f ? `${f.sheet}!${t.split('!').pop()}` : null
}
const around0 = (pack: Package, wb: XMLDocument) => { const rels = pack.rels('xl/workbook.xml'); return kids(kid(wb.documentElement, 'sheets')).map((e) => ({ id: att(e, 'name') ?? '', path: rels.get(att(e, 'id') ?? '')?.target ?? '' })) }

/** Puts the pivot tables of the file into the workbook made of it, each with the number it has there. */
export function pivotsIn(pack: Package, list: Element[], names: Called, mark: (root: Element, n: number) => void, text: (sheet: string, r: number, c: number) => string): Package {
  if (!list.length) return pack; const cells = new Cells(pack)
  list.forEach((e, i) => {
    const next = pack.copy(), wb = next.xml('xl/workbook.xml')!, a = around(next, wb)
    try {
      const r = read(e, get(e, 'table:name'), a.sheets.map((s) => s.id), names, (b) => { const l = cells.columns(a.sheets.find((s) => s.id === b.sheet)!.path, b); l.forEach((c, i) => { if (c.date) shownAs.set(c, new Map(c.v.flatMap((v, j) => { const t = typeof v === 'number' ? text(b.sheet, b.r + 1 + j, b.c + i) : ''; return t ? [[keyOf(v), t] as const] : [] }))) }); return l }); if (!r) return
      const sheet = a.sheets.find((s) => s.id === r.p.sheet)!.path, had = new Set(next.order), { rows, cols, row, col: c0 } = r.p; layOut(r.p, r.data); cells.formats(sheet, r.p)
      writePivot(a, r.p, sheet, r.data); const part = next.order.find((p) => !had.has(p) && /^xl\/pivotTables\/[^/]+\.xml$/.test(p)); if (!part) return
      const d = next.xml(part)!; kid(d.documentElement, 'location')!.setAttribute('ref', `${letter(c0)}${row + 1}:${letter(c0 + cols - 1)}${row + rows}`); mark(d.documentElement, i); next.put(part, d); next.put('xl/workbook.xml', wb); pack = next
    } catch (e) { if ((globalThis as { loud?: boolean }).loud) console.log(String((e as Error).stack)); /* It stays in the file as it is, and its cells are cells. */ }
  })
  return pack
}

/** Every pivot table of a workbook in the form of pivot.ts, and the number it came with. */
export function pivotsOf(pack: Package, mark: (root: Element) => string | null): { p: Pivot; n: number | null; sign: string; data(): Column[] }[] {
  if (!pack.order.some((p) => /^xl\/pivotTables\//.test(p))) return []; const wb = pack.xml('xl/workbook.xml')!, a = around(pack, wb); let cells: Cells | null = null
  return readPivots(a).map((p) => { const m = mark(pack.xml(p.from!)!.documentElement), { id: _i, from: _f, at: _a, ...rest } = p; return { p, n: m === null ? null : +m, sign: JSON.stringify(rest), data: () => { const b = boxIn(p.source)!; return (cells ??= new Cells(pack)).columns(a.sheets.find((s) => s.id === b.sheet)!.path, b) } } })
}

/** A table as OpenDocument has it. `lost` gets what it has no word for. */
export function pivotOut(p: Pivot, data: Column[], el: (n: string, a?: Attrs, ...k: Element[]) => Element, out: Called, show: (p: string, v: number) => string, lost?: Set<string>): Element {
  const where = (sheet: string, r: number, c: number, r2: number, c2: number) => placeOut(`'${sheet.replace(/'/g, "''")}'!${letter(c)}${r + 1}:${letter(c2)}${r2 + 1}`, out, true)?.replace(/(^|:)\$(?=[^.]*\.)/g, '$1') ?? ''
  const { rows: R, cols: C, pages: P, values: V } = p.on, b = boxIn(p.source)!, top = p.row - (P.length ? P.length + 1 : 0), all = [...R, ...C, ...P], fine = ['hours', 'days', 'months', 'quarters', 'years'], host = new Map<string, Place>(); for (const q of all.filter((x) => x.part).sort((x, y) => fine.indexOf(x.part!) - fine.indexOf(y.part!))) if (!host.has(q.f) && !all.some((w) => w.f === q.f && !w.part)) host.set(q.f, q)
  const fieldName = (q: Place) => (q.part && host.get(q.f) !== q ? q.name ?? placeName({ f: q.f, part: q.part }) : q.f), dataName = (i: number) => V[i]?.name ?? ''
  const field = (q: Place, o: string): Element => {
    const c = data.find((x) => x.name === q.f)!, w = called(c, q, show), sub = q.sub !== false, order = [...(q.order ?? [])], keys = keysOf(c, q), list = [...order.filter((k) => keys.includes(k)), ...keys.filter((k) => !order.includes(k))], step = p.steps?.[q.f], hide = new Set(q.hide ?? []), shut = new Set(q.shut ?? []), L = q.limit, own = q.part ? (host.get(q.f) === q && placeName(q) !== q.f ? placeName(q) : '') : q.name ?? ''
    if (L && L.kind !== 'top' && L.kind !== 'bottom') lost?.add('filters by value or name in pivot tables'); if (step && (hide.size || shut.size)) lost?.add('hidden groups of numbers in pivot tables')
    const mode = p.layout === 'tabular' ? 'tabular-layout' : p.below ? 'outline-subtotals-bottom' : p.layout === 'compact' ? 'tabular-layout' : 'outline-subtotals-top'
    return el('table:data-pilot-field', { 'table:source-field-name': fieldName(q), 'tableooo:display-name': own || undefined, 'table:orientation': o, 'table:used-hierarchy': '-1', 'table:function': 'auto', ...(o === 'page' && q.pick !== undefined && { 'table:selected-page': w(q.pick) }) },
      el('table:data-pilot-level', { 'table:show-empty': 'false', 'calcext:repeat-item-labels': String(!!p.repeat && o === 'row') }, el('table:data-pilot-subtotals', {}, ...(sub ? [el('table:data-pilot-subtotal', { 'table:function': 'auto' })] : [])),
        ...(step || list.length > 5000 ? [] : [el('table:data-pilot-members', {}, ...list.map((k) => el('table:data-pilot-member', { 'table:name': w(k), 'tableooo:display-name': q.called?.[k], 'table:display': String(!hide.has(k)), 'table:show-details': String(!shut.has(k)) })))]),
        ...(L && (L.kind === 'top' || L.kind === 'bottom') ? [el('table:data-pilot-display-info', { 'table:enabled': 'true', 'table:data-field': dataName(L.by ?? 0), 'table:member-count': L.n ?? 10, 'table:display-member-mode': L.kind === 'top' ? 'from-top' : 'from-bottom' })] : []),
        el('table:data-pilot-sort-info', { 'table:order': q.sort === 'down' ? 'descending' : 'ascending', ...(q.sort === 'own' ? { 'table:sort-mode': 'manual' } : q.by !== undefined ? { 'table:data-field': dataName(q.by), 'table:sort-mode': 'data' } : { 'table:sort-mode': 'name' }) }),
        el('table:data-pilot-layout-info', { 'table:add-empty-lines': 'false', 'table:layout-mode': mode, ...(p.layout === 'compact' && { 'loext:layout-mode': 'compact-layout' }) })),
      ...(q.part ? [el('table:data-pilot-groups', { ...(host.get(q.f) !== q && { 'table:source-field-name': q.f }), 'table:grouped-by': q.part, 'table:start': 'auto', 'table:end': 'auto', 'table:step': q.part === 'days' ? '1' : '0' })] : step ? [el('table:data-pilot-groups', { 'table:start': step.from ?? 'auto', 'table:end': step.to ?? 'auto', 'table:step': step.by })] : []))
  }
  if (p.calc?.length) lost?.add('calculated fields of pivot tables')
  const layoutField = el('table:data-pilot-field', { 'table:source-field-name': '', 'table:is-data-layout-field': 'true', 'table:orientation': p.valuesOnRows && V.length > 1 ? 'row' : 'column', 'table:used-hierarchy': '-1', 'table:function': 'auto' }, el('table:data-pilot-level', { 'calcext:repeat-item-labels': 'false' }))
  const values = V.filter((v) => data.some((c) => c.name === v.f)).map((v) => {
    const way = v.as ? Object.entries(SHOW).find(([, a]) => a === v.as)?.[0] : undefined, base = v.base ? [...R, ...C].find((q) => placeId(q) === v.base) : undefined; if (v.as && !way) lost?.add('some ways of showing the values of pivot tables')
    const c = base && data.find((x) => x.name === base.f), member = way && /^member/.test(way); return el('table:data-pilot-field', { 'table:source-field-name': v.f, 'tableooo:display-name': v.name, 'table:orientation': 'data', 'table:used-hierarchy': '-1', 'table:function': Object.entries(HOW).find(([, h]) => h === v.how)![0] },
      ...(way ? [el('table:data-pilot-field-reference', { 'table:field-name': base ? fieldName(base) : R[0] ? fieldName(R[0]) : '', ...(member && (v.item === 'previous' || v.item === 'next' || !v.item || !c ? { 'table:member-type': v.item === 'next' ? 'next' : 'previous' } : { 'table:member-type': 'named', 'table:member-name': called(c, base!, show)(v.item) })), 'table:type': way })] : []), el('table:data-pilot-level', { 'table:show-empty': 'false', 'calcext:repeat-item-labels': 'false' }))
  })
  const used = new Set([...all.map(fieldName), ...V.map((v) => v.f)]), rest = data.filter((c) => !used.has(c.name)).map((c) => el('table:data-pilot-field', { 'table:source-field-name': c.name, 'table:orientation': 'hidden', 'table:used-hierarchy': '-1', 'table:function': 'auto' }, el('table:data-pilot-level', { 'table:show-empty': 'false', 'calcext:repeat-item-labels': 'false' })))
  const head = p.row + Math.max(0, C.length + (V.length > 1 && !p.valuesOnRows ? 1 : 0) - (C.length ? 0 : 1)), wide = p.layout === 'compact' ? Math.min(1, R.length) : R.length, cell = (r: number, c: number) => where(p.sheet, r, c, r, c).split(':')[0], buttons = [...P.map((_, i) => cell(top + i, p.col)), ...Array.from({ length: wide }, (_, i) => cell(head, p.col + i)), ...(p.layout === 'compact' ? C.slice(0, 1) : C).map((_, i) => cell(p.row, p.col + Math.max(1, wide) + i))]
  return el('table:data-pilot-table', { 'table:name': p.name, 'table:application-data': '', 'table:target-range-address': where(p.sheet, top, p.col, p.row + p.rows - 1, Math.max(p.col + p.cols - 1, P.length ? p.col + 1 : 0)), 'table:buttons': buttons.join(' '), 'table:grand-total': p.noTotalRow ? (p.noTotalCol ? 'none' : 'row') : p.noTotalCol ? 'column' : undefined, 'table:show-filter-button': 'false' },
    ...(p.words?.total ? [el('table:data-pilot-grand-total', { 'table:display': 'true', 'table:orientation': 'both', 'tableooo:display-name': p.words.total })] : []),
    el('table:source-cell-range', { 'table:cell-range-address': where(b.sheet, b.r, b.c, b.r2, b.c2) }), ...R.map((q) => field(q, 'row')), ...(p.valuesOnRows ? [layoutField] : []), ...C.map((q) => field(q, 'column')), ...(p.valuesOnRows ? [] : V.length > 1 ? [layoutField] : []), ...P.map((q) => field(q, 'page')), ...rest, ...values)
}
