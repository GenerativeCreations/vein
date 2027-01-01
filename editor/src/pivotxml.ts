/** Pivot tables in Excel files: read into the form pivot.ts works with, and written so that Excel takes them for its own. */
import { NS, att, deep, kid, kids, type Package } from './ooxml'
import { ALONG, dayOf, groups, itemsOf, keyOf, layOut, placeId, placeName, serial, PARTS, type As, type Column, type DatePart, type How, type Key, type Limit, type LimitKind, type Pivot, type Place, type Val } from './pivot'

const WB = 'xl/workbook.xml', X14 = 'http://schemas.microsoft.com/office/spreadsheetml/2009/9/main', VALUES = 4294967294
const DATE: Record<DatePart, string> = { years: 'years', quarters: 'quarters', months: 'months', days: 'days', hours: 'hours' }
const SHOW14: Partial<Record<As, string>> = { parentRow: 'percentOfParentRow', parentCol: 'percentOfParentCol', percentRun: 'percentOfRunningTotal', rankUp: 'rankAscending', rankDown: 'rankDescending' }
const NAMES: Partial<Record<LimitKind, [string, string, (t: string) => string]>> = { is: ['captionEqual', '', (t) => t], not: ['captionNotEqual', 'notEqual', (t) => t], begins: ['captionBeginsWith', '', (t) => t + '*'], ends: ['captionEndsWith', '', (t) => '*' + t], contains: ['captionContains', '', (t) => `*${t}*`], lacks: ['captionNotContains', 'notEqual', (t) => `*${t}*`] }
const WORTH: Partial<Record<LimitKind, [string, string]>> = { '=': ['valueEqual', ''], '<>': ['valueNotEqual', 'notEqual'], '>': ['valueGreaterThan', 'greaterThan'], '>=': ['valueGreaterThanOrEqual', 'greaterThanOrEqual'], '<': ['valueLessThan', 'lessThan'], '<=': ['valueLessThanOrEqual', 'lessThanOrEqual'] }
const no = (e: Element | null, a: string) => /^(0|false)$/.test(att(e, a) ?? ''), yes = (e: Element | null, a: string) => /^(1|true)$/.test(att(e, a) ?? '')

/** What is known of the workbook around a pivot table. */
export interface Around {
  pack: Package; wb: XMLDocument; sheets: { id: string; name: string; path: string }[]
  /** `sheetId!$A$1:$D$9` of a table or a named range. */
  named(n: string): string | null
  pattern(id: string | null): string | undefined
  formatId(pattern: string): number
}
interface CField { name: string; items: Key[]; base?: string; part?: DatePart; formula?: string }

export function readPivots(a: Around): Pivot[] {
  const out: Pivot[] = []
  for (const s of a.sheets) for (const r of a.pack.rels(s.path).values()) {
    if (r.type !== 'pivotTable' || !a.pack.has(r.target)) continue
    try { const p = read(a, s.id, r.target); if (p) out.push(p) } catch { /* It stays in the file as it is. */ }
  }
  return out
}
const cacheOf = (pack: Package, part: string) => [...pack.rels(part).values()].find((r) => r.type === 'pivotCacheDefinition')?.target ?? ''

function read(a: Around, sheet: string, part: string): Pivot | null {
  const x = a.pack.xml(part)!.documentElement, cache = cacheOf(a.pack, part), c = a.pack.xml(cache)?.documentElement, loc = kid(x, 'location'), m = /^([A-Z]+)(\d+)(?::([A-Z]+)(\d+))?$/.exec(att(loc, 'ref') ?? '')
  if (!m || !c) return null
  const n = (t: string) => [...t].reduce((v, ch) => v * 26 + ch.charCodeAt(0) - 64, 0) - 1, row = +m[2] - 1, col = n(m[1])
  let fixed = ''
  const src = kid(c, 'cacheSource'), ws = kid(src, 'worksheetSource'), named = att(ws, 'name') ?? undefined
  let source = ''
  if (att(src, 'type') !== 'worksheet' || !ws || att(ws, 'id')) fixed ||= 'its numbers come from outside this file'
  else if (named) source = a.named(named) ?? ''
  else { const w = a.sheets.find((q) => q.name === att(ws, 'sheet')), g = /^\$?([A-Z]+)\$?(\d+):\$?([A-Z]+)\$?(\d+)$/.exec(att(ws, 'ref') ?? ''); if (w && g) source = `${w.id}!$${g[1]}$${g[2]}:$${g[3]}$${g[4]}` }
  if (!source) fixed ||= 'the cells its numbers come from are not in this file'
  if (kid(c, 'calculatedItems')) fixed ||= 'it has calculated items'
  if (a.pack.order.some((p) => /^xl\/(slicerCaches|timelineCaches)\//.test(p) && deep(a.pack.xml(p)?.documentElement, 'pivotTable').some((e) => att(e, 'name') === att(x, 'name')))) fixed ||= 'slicers are connected to it'

  const steps: Pivot['steps'] = {}, calc: NonNullable<Pivot['calc']> = [], cf = kids(kid(c, 'cacheFields')), plain = cf.map((f) => att(f, 'name') ?? '')
  const fields: CField[] = cf.map((f, i) => {
    const g = kid(f, 'fieldGroup'), rp = kid(g, 'rangePr'), by = att(rp, 'groupBy') ?? 'range', name = plain[i], formula = att(f, 'formula')
    if (formula !== null && no(f, 'databaseField')) { calc.push({ name, formula }); return { name, items: [], formula } }
    const own = kids(kid(g, 'groupItems'))
    if (kid(g, 'discretePr') || (own.length && !rp)) fixed ||= 'it has groups put together by hand'
    if (rp && own.length) {
      const base = no(f, 'databaseField') ? plain[+(att(g, 'base') ?? i)] : name
      if (by === 'range') { steps[name] = { by: +(att(rp, 'groupInterval') ?? 1), ...(no(rp, 'autoStart') && { from: +(att(rp, 'startNum') ?? 0) }), ...(no(rp, 'autoEnd') && { to: +(att(rp, 'endNum') ?? 0) }) }; return { name, items: own.map((_, k) => 'g:' + (k === 0 ? -1 : k === own.length - 1 ? 99999 : k - 1)) } }
      if (!(by in PARTS) || (by === 'days' && +(att(rp, 'groupInterval') ?? 1) !== 1)) { fixed ||= 'it groups times in a way Vein does not know'; return { name, items: [] } }
      return { name, base, part: by as DatePart, items: own.map((e, k) => 'g:' + (k === 0 ? -1 : k === own.length - 1 ? 99999 : by === 'years' ? +(att(e, 'v') ?? 0) : by === 'hours' ? k - 1 : k)) }
    }
    return { name, items: kids(kid(f, 'sharedItems')).map((e) => { const v = att(e, 'v') ?? ''; return e.localName === 'm' ? 'z' : keyOf(e.localName === 'n' ? +v : e.localName === 'd' ? serial(new Date(v + (/Z$/.test(v) ? '' : 'Z'))) : e.localName === 'b' ? v === '1' || v === 'true' : v) }) }
  })
  const pf = kids(kid(x, 'pivotFields')), used = (i: number): string => { const f = fields[i]; return f?.base ? placeId({ f: f.base, part: f.part }) : f?.name ?? '' }
  const listed = (i: number) => kids(kid(pf[i], 'items')).filter((e) => (att(e, 't') ?? 'data') === 'data').map((e) => ({ e, k: fields[i].items[+(att(e, 'x') ?? 0)] ?? 'z' }))
  const place = (i: number): Place => {
    const f = fields[i], e = pf[i]
    if (!f || !e) throw new Error('no such field')
    const all = listed(i), hide = all.filter((q) => yes(q.e, 'h')).map((q) => q.k), shut = all.filter((q) => no(q.e, 'sd')).map((q) => q.k), called = all.filter((q) => att(q.e, 'n') !== null).map((q) => [q.k, att(q.e, 'n')!]), sort = att(e, 'sortType'), scope = deep(kid(e, 'autoSortScope'), 'reference').find((q) => +(att(q, 'field') ?? 0) === VALUES)
    if ([...e.attributes].some((q) => /^(sum|countA|avg|max|min|product|count|stdDev|stdDevP|var|varP)Subtotal$/.test(q.localName) && /^(1|true)$/.test(q.value))) fixed ||= 'it has subtotals of its own kinds'
    if (yes(e, 'insertBlankRow')) fixed ||= 'it has blank lines between its groups'
    const own = f.part ? att(e, 'name') ?? f.name : att(e, 'name') ?? undefined
    return { f: f.base ?? f.name, ...(f.part && { part: f.part }), ...(own && own !== placeName({ f: f.base ?? f.name, part: f.part }) && { name: own }), ...(sort === 'ascending' ? { sort: 'up' as const } : sort === 'descending' ? { sort: 'down' as const } : all.length ? { sort: 'own' as const, order: all.map((q) => q.k) } : {}), ...(scope && { by: +(att(kid(scope, 'x'), 'v') ?? 0) }), ...(hide.length && { hide }), ...(shut.length && { shut }), ...(called.length && { called: Object.fromEntries(called) }), ...(no(e, 'defaultSubtotal') && { sub: false }) }
  }
  const axis = (tag: string) => { const l = kids(kid(x, tag)).map((e) => +(att(e, 'x') ?? 0)), v = l.indexOf(-2); if (v >= 0 && v !== l.length - 1) fixed ||= 'its values stand between other fields'; return l }
  const ri = axis('rowFields'), ci = axis('colFields'), rows = ri.filter((i) => i >= 0).map(place), cols = ci.filter((i) => i >= 0).map(place)
  const pages = kids(kid(x, 'pageFields')).map((e) => { const i = +(att(e, 'fld') ?? 0), q = place(i), one = att(e, 'item'); if (att(e, 'hier') && +att(e, 'hier')! >= 0) fixed ||= 'its numbers come from outside this file'; return one === null ? q : { ...q, pick: listed(i)[+one]?.k ?? 'z' } })
  const values = kids(kid(x, 'dataFields')).map((e) => {
    const i = +(att(e, 'fld') ?? 0), more = deep(e, 'dataField').map((q) => att(q, 'pivotShowAs')).find(Boolean), way = att(e, 'showDataAs'), as = (more ? (Object.entries(SHOW14).find(([, v]) => v === more)?.[0] ?? '?') : !way || way === 'normal' ? '' : way) as As | '?', bi = +(att(e, 'baseItem') ?? 0), bf = +(att(e, 'baseField') ?? 0)
    if (as === '?') fixed ||= 'it shows values in a way Vein does not know'
    if (fields[i]?.base && fields[i].base !== fields[i].name) fixed ||= 'it adds up a group'
    const along = as !== '?' && ALONG.includes(as)
    return { f: fields[i]?.name ?? '', how: (att(e, 'subtotal') ?? 'sum') as How, name: att(e, 'name') ?? '', ...(a.pattern(att(e, 'numFmtId')) && { format: a.pattern(att(e, 'numFmtId')) }), ...(as && as !== '?' && { as }), ...(along && { base: used(bf), item: bi === 1048828 ? ('previous' as const) : bi === 1048829 ? ('next' as const) : bi < 1048576 ? listed(bf)[bi]?.k : ('previous' as const) }) }
  })
  for (const e of kids(kid(x, 'filters'))) {
    const at = [...rows, ...cols].find((p) => placeId(p) === used(+(att(e, 'fld') ?? 0))), t = att(e, 'type') ?? '', by = +(att(e, 'iMeasureFld') ?? 0), t10 = deep(e, 'top10')[0], v = deep(e, 'customFilter').map((q) => +(att(q, 'val') ?? 0)), text = att(e, 'stringValue1') ?? ''
    const w = Object.entries(WORTH).find(([, q]) => q![0] === t)?.[0], q = Object.entries(NAMES).find(([, z]) => z![0] === t)?.[0]
    const limit: Limit | null = t === 'count' && t10 && !yes(t10, 'percent') ? { kind: no(t10, 'top') ? 'bottom' : 'top', n: +(att(t10, 'val') ?? 10), by } : t === 'valueBetween' ? { kind: 'between', n: v[0], to: v[1], by } : w ? { kind: w as LimitKind, n: v[0] ?? +(att(e, 'stringValue1') ?? 0), by } : q ? { kind: q as LimitKind, text } : null
    if (!at || !limit) fixed ||= 'it has a filter Vein does not know'; else at.limit = limit
  }
  const shapes = ri.filter((i) => i >= 0).map((i) => (no(pf[i], 'outline') ? 'tabular' : no(pf[i], 'compact') ? 'outline' : 'compact')), key = shapes.length > 1 ? shapes.slice(0, -1) : shapes
  if (new Set(key).size > 1) fixed ||= 'its fields are laid out in different ways'
  const layout = (key[0] ?? (no(x, 'compact') ? (yes(x, 'outline') ? 'outline' : 'tabular') : 'compact')) as Pivot['layout'], look = kid(x, 'pivotTableStyleInfo'), words = { rows: att(x, 'rowHeaderCaption'), cols: att(x, 'colHeaderCaption'), total: att(x, 'grandTotalCaption'), values: att(x, 'dataCaption') === 'Values' ? null : att(x, 'dataCaption') }
  return {
    id: part, name: att(x, 'name') ?? '', sheet, row, col, rows: m[4] ? +m[4] - row : 1, cols: m[3] ? n(m[3]) - col + 1 : 1, source, ...(named && { named }), on: { rows, cols, pages, values },
    ...(Object.keys(steps).length && { steps }), ...(calc.length && { calc }), ...(ri.includes(-2) && values.length > 1 && { valuesOnRows: true }), layout,
    ...(ri.some((i) => i >= 0 && no(pf[i], 'subtotalTop')) && { below: true }), ...(deep(x, 'pivotField').some((e) => yes(e, 'fillDownLabels')) && { repeat: true }), ...(no(x, 'colGrandTotals') && { noTotalRow: true }), ...(no(x, 'rowGrandTotals') && { noTotalCol: true }), ...(att(x, 'missingCaption') !== null && { empty: att(x, 'missingCaption')! }),
    look: att(look, 'name') ?? '', ...(yes(look, 'showRowStripes') && { bandRows: true }), ...(yes(look, 'showColStripes') && { bandCols: true }), ...(no(look, 'showRowHeaders') && { plainRows: true }), ...(no(look, 'showColHeaders') && { plainCols: true }),
    ...(Object.values(words).some((v) => v !== null) && { words: Object.fromEntries(Object.entries(words).filter(([, v]) => v !== null)) }), at: 0, from: part, ...(fixed && { fixed }),
  }
}

// ---- writing

const esc = (s: string) => s.replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\ufffe\uffff]/g, '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/\n/g, '&#10;')
const tag = (n: string, a: Record<string, string | number | undefined | false>, inner = '') => { const t = `<${n}${Object.entries(a).filter(([, v]) => v !== undefined && v !== false).map(([k, v]) => ` ${k}="${esc(String(v))}"`).join('')}`; return inner ? `${t}>${inner}</${n}>` : t + '/>' }
const many = (n: string, l: string[]) => (l.length ? tag(n, { count: l.length }, l.join('')) : '')
const iso = (n: number) => dayOf(n).toISOString().slice(0, 19)
const colName = (n: number) => { let s = ''; for (n++; n > 0; n = Math.floor((n - 1) / 26)) s = String.fromCharCode(65 + ((n - 1) % 26)) + s; return s }
export const spot = (r: number, c: number, r2: number, c2: number) => (r === r2 && c === c2 ? colName(c) + (r + 1) : `${colName(c)}${r + 1}:${colName(c2)}${r2 + 1}`)

/** Takes a pivot table out of the file, and its numbers too when no other table uses them. */
export function dropPivot(a: Around, sheet: string, part: string) {
  const { pack } = a, cache = cacheOf(pack, part)
  if (pack.has(sheet)) pack.unlink(sheet, [...pack.rels(sheet)].filter(([, r]) => r.target === part).map(([id]) => id))
  const rels = (p: string) => p.replace(/([^/]+)$/, '_rels/$1.rels')
  pack.drop(part); pack.drop(rels(part))
  if (!cache || pack.order.some((p) => /^xl\/pivotTables\/[^/]+\.xml$/.test(p) && cacheOf(pack, p) === cache)) return
  const ids = [...pack.rels(WB)].filter(([, r]) => r.target === cache).map(([id]) => id), box = kid(a.wb.documentElement, 'pivotCaches')
  for (const e of kids(box)) if (ids.includes(att(e, 'id') ?? '')) e.remove()
  if (box && !box.childElementCount) box.remove()
  const records = [...pack.rels(cache).values()].filter((r) => !r.outside).map((r) => r.target)
  pack.unlink(WB, ids)
  for (const r of records) pack.drop(r)
  pack.drop(cache); pack.drop(rels(cache))
}

export function writePivot(a: Around, p: Pivot, sheet: string, data: Column[]) {
  const { pack } = a, laid = layOut(p, data), { rows: R, cols: C, pages: P, values: V } = p.on, axes = [...R, ...C, ...P]
  const free = (dir: string, stem: string) => { let n = 1; while (pack.has(`xl/${dir}/${stem}${n}.xml`)) n++; return n }
  const n = free('pivotTables', 'pivotTable'), k = free('pivotCache', 'pivotCacheDefinition'), part = `xl/pivotTables/pivotTable${n}.xml`, cache = `xl/pivotCache/pivotCacheDefinition${k}.xml`, recs = `xl/pivotCache/pivotCacheRecords${k}.xml`
  // ---- the fields: the columns of the source, the groups made of their dates, and the calculated ones
  // A date that is only counted in groups carries the finest of them itself, as Excel has always written it. The others are fields of their own.
  const fine = ['hours', 'days', 'months', 'quarters', 'years'], byFine = axes.filter((q) => q.part).sort((x, y) => fine.indexOf(x.part!) - fine.indexOf(y.part!)), host = new Map<string, Place>()
  for (const q of byFine) if (!host.has(q.f) && !axes.some((w) => w.f === q.f && !w.part)) host.set(q.f, q)
  const parts = byFine.filter((q) => host.get(q.f) !== q), calc = p.calc ?? []
  const at = new Map<string, number>()
  data.forEach((c, i) => { at.set(c.name, i); if (host.has(c.name)) at.set(placeId(host.get(c.name)!), i) }); parts.forEach((q, i) => at.set(placeId(q), data.length + i)); calc.forEach((c, i) => at.set(c.name, data.length + parts.length + i))
  const shared = data.map((c) => (axes.some((q) => q.f === c.name) || p.steps?.[c.name] ? new Map<Key, number>() : null)), first: Val[][] = data.map(() => [])
  const one = (v: Val, date: boolean) => (v === null || v === '' ? '<m/>' : typeof v === 'number' ? (date ? tag('d', { v: iso(v) }) : tag('n', { v })) : typeof v === 'boolean' ? tag('b', { v: +v }) : tag(keyOf(v)[0] === 'e' ? 'e' : 's', { v }))
  const about = (c: Column) => {
    let num = 0, text = 0, blank = 0, other = 0, whole = true, lo = Infinity, hi = -Infinity, long = false
    for (const v of c.v) { if (v === null || v === '') blank++; else if (typeof v === 'number') { num++; whole &&= Number.isInteger(v); lo = Math.min(lo, v); hi = Math.max(hi, v) } else if (typeof v === 'string' && keyOf(v)[0] === 's') { text++; long ||= v.length > 255 } else other++ }
    const kinds = +!!num + +!!text + +!!other
    return { ...(kinds < 2 && num && !blank && { containsSemiMixedTypes: 0 }), ...(c.date && num && { ...(kinds < 2 && { containsNonDate: 0 }), containsDate: 1 }), ...(num && !text && !other && { containsString: 0 }), ...(blank && { containsBlank: 1 }), ...(kinds > 1 && { containsMixedTypes: 1 }), ...(num && !c.date && { containsNumber: 1, ...(whole && { containsInteger: 1 }), minValue: lo, maxValue: hi }), ...(num && c.date && { minDate: iso(lo), maxDate: iso(Math.max(hi, Math.floor(lo) + 1)) }), ...(long && { longText: 1 }) }
  }
  data.forEach((c, i) => { const m = shared[i]; if (m) for (const v of c.v) { const q = keyOf(v); if (!m.has(q)) { m.set(q, m.size); first[i].push(v) } } })
  const groupXml = (g: NonNullable<ReturnType<typeof groups>>, q: DatePart | undefined, extra: Record<string, number | undefined>, auto?: { from: boolean; to: boolean }) => tag('fieldGroup', extra, (q ? tag('rangePr', { groupBy: DATE[q], startDate: iso(g.from), endDate: iso(g.to) }) : tag('rangePr', { ...(auto?.from === false && { autoStart: 0 }), ...(auto?.to === false && { autoEnd: 0 }), startNum: g.from, endNum: g.to, groupInterval: g.by })) + many('groupItems', g.items.map((i) => tag('s', { v: i.t }))))
  const cacheFields = [
    ...data.map((c, i) => {
      const mine = parts.map((q, j) => (q.f === c.name ? data.length + j : -1)).filter((j) => j >= 0), step = p.steps?.[c.name], s = tag('sharedItems', { ...about(c), ...(shared[i] && { count: shared[i]!.size }) }, shared[i] ? first[i].map((v) => one(v, c.date)).join('') : '')
      const own = host.get(c.name)
      return tag('cacheField', { name: c.name, numFmtId: c.date ? 14 : 0 }, s + (step ? groupXml(groups(c, undefined, step)!, undefined, { base: i }, { from: step.from === undefined, to: step.to === undefined }) : own ? groupXml(groups(c, own.part)!, own.part, { par: mine[mine.length - 1], base: i }) : mine.length ? tag('fieldGroup', { par: mine[mine.length - 1] }) : ''))
    }),
    ...parts.map((q) => { const i = data.findIndex((c) => c.name === q.f); return tag('cacheField', { name: placeName({ f: q.f, part: q.part }), numFmtId: 0, databaseField: 0 }, groupXml(groups(data[i], q.part)!, q.part, { base: i })) }),
    ...calc.map((c) => tag('cacheField', { name: c.name, numFmtId: 0, formula: c.formula.replace(/^=/, ''), databaseField: 0 })),
  ]
  const count = data[0]?.v.length ?? 0, keep = count <= 200000, i0 = p.source.lastIndexOf('!'), from = a.sheets.find((s) => s.id === p.source.slice(0, i0))
  // Excel works the table out once more when it opens the file, so it never shows less than Excel would.
  pack.put(cache, `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n` + tag('pivotCacheDefinition', { xmlns: NS.s, 'xmlns:r': NS.r, 'r:id': keep ? 'rId1' : undefined, saveData: keep ? undefined : 0, refreshOnLoad: from || p.named ? 1 : undefined, refreshedBy: 'Vein', refreshedDate: Math.round(serial(new Date()) * 1e5) / 1e5, createdVersion: 6, refreshedVersion: 6, minRefreshableVersion: 3, recordCount: keep ? count : undefined },
    tag('cacheSource', { type: 'worksheet' }, p.named ? tag('worksheetSource', { name: p.named }) : tag('worksheetSource', { ref: p.source.slice(i0 + 1).replace(/\$/g, '') || 'A1:A2', sheet: from?.name ?? 'Deleted' })) + many('cacheFields', cacheFields)))
  pack.declare({ part: cache }, 'application/vnd.openxmlformats-officedocument.spreadsheetml.pivotCacheDefinition+xml')
  if (keep) {
    const rows: string[] = []
    for (let r = 0; r < count; r++) { let s = '<r>'; for (let c = 0; c < data.length; c++) { const v = data[c].v[r]; s += shared[c] ? `<x v="${shared[c]!.get(keyOf(v))}"/>` : one(v, data[c].date) } rows.push(s + '</r>') }
    pack.put(recs, `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n<pivotCacheRecords xmlns="${NS.s}" xmlns:r="${NS.r}" count="${count}">${rows.join('')}</pivotCacheRecords>`)
    pack.declare({ part: recs }, 'application/vnd.openxmlformats-officedocument.spreadsheetml.pivotCacheRecords+xml')
    pack.link(cache, 'pivotCacheRecords', `pivotCacheRecords${k}.xml`)
  }
  const caches = kid(a.wb.documentElement, 'pivotCaches') ?? a.wb.createElementNS(NS.s, 'pivotCaches'), used = [...kids(caches).map((e) => +(att(e, 'cacheId') ?? 0))], cacheId = Math.max(0, ...used) + 1, entry = a.wb.createElementNS(NS.s, 'pivotCache')
  entry.setAttribute('cacheId', String(cacheId)); entry.setAttributeNS(NS.r, 'r:id', pack.link(WB, 'pivotCacheDefinition', `pivotCache/pivotCacheDefinition${k}.xml`)); caches.append(entry)
  if (!caches.parentElement) { const next = kids(a.wb.documentElement).find((e) => /^(smartTagPr|smartTagTypes|webPublishing|fileRecoveryPr|webPublishObjects|extLst)$/.test(e.localName)); a.wb.documentElement.insertBefore(caches, next ?? null) }

  // ---- the table
  const order = new Map<string, Map<Key, number>>(), tab = p.layout === 'tabular', flat = p.layout === 'compact' ? {} : { compact: 0, outline: tab ? 0 : undefined }
  const itemsXml = (q: Place) => {
    const c = data.find((d) => d.name === q.f)!, g = groups(c, q.part, p.steps?.[c.name]), live = laid.items.get(placeId(q)) ?? itemsOf(p, c, q), seen = new Set(live.map((i) => i.k)), x = new Map<Key, number>(g ? g.items.map((i, j) => [i.k, j]) : [...shared[data.indexOf(c)]!])
    // Groups that hold nothing are listed too, each where it belongs.
    const all = g ? (live.some((i, j) => j && live[j - 1].n > i.n) ? [...live, ...g.items.filter((i) => !seen.has(i.k))] : [...g.items]) : live, l = all.filter((i) => x.has(i.k)), hide = new Set(q.hide ?? [])
    order.set(placeId(q), new Map(l.map((i, j) => [i.k, j])))
    return many('items', [...l.map((i) => tag('item', { n: q.called?.[i.k], h: hide.has(i.k) && q.pick === undefined && 1, sd: q.shut?.includes(i.k) && 0, x: x.get(i.k) })), ...(q.sub === false ? [] : [tag('item', { t: 'default' })])])
  }
  const sorted = (by: number) => tag('autoSortScope', {}, tag('pivotArea', { dataOnly: 0, outline: 0, fieldPosition: 0 }, tag('references', { count: 1 }, tag('reference', { field: VALUES, count: 1, selected: 0 }, tag('x', { v: by })))))
  const repeat = p.repeat ? tag('extLst', {}, tag('ext', { uri: '{2946ED86-A175-432a-8AC1-64E0C546D7DE}', 'xmlns:x14': X14 }, tag('x14:pivotField', { fillDownLabels: 1 }))) : ''
  const fieldXml = (id: string, plain: Record<string, string | number | undefined>) => {
    const q = host.get(id) ?? axes.find((w) => placeId(w) === id), dataField = V.some((v) => v.f === id) ? 1 : undefined
    if (!q) return tag('pivotField', { dataField, ...plain, ...flat, showAll: 0 })
    const c = data.find((d) => d.name === q.f)!, axis = R.includes(q) ? 'axisRow' : C.includes(q) ? 'axisCol' : 'axisPage', by = q.by !== undefined && (q.sort === 'up' || q.sort === 'down') && V[q.by] ? q.by : undefined
    return tag('pivotField', { name: q.name ?? (host.get(q.f) === q ? placeName(q) : undefined), axis, dataField, numFmtId: c.date && at.get(id) === data.indexOf(c) ? 14 : undefined, ...flat, subtotalTop: p.below && !tab ? 0 : undefined, multipleItemSelectionAllowed: axis === 'axisPage' && q.pick === undefined && q.hide?.length ? 1 : undefined, showAll: 0, measureFilter: q.limit && q.limit.text === undefined ? 1 : undefined, sortType: q.sort === 'own' ? undefined : q.sort === 'down' ? 'descending' : 'ascending', defaultSubtotal: q.sub === false ? 0 : undefined }, itemsXml(q) + (by !== undefined ? sorted(by) : '') + repeat)
  }
  const pivotFields = [...data.map((c) => fieldXml(c.name, {})), ...parts.map((q) => fieldXml(placeId(q), {})), ...calc.map((c) => fieldXml(c.name, { dragToRow: 0, dragToCol: 0, dragToPage: 0, defaultSubtotal: 0 }))]
  const lines = (l: typeof laid.lines, axis: Place[]) => {
    let was: number[] = []
    return l.map((q) => {
      const path = q.path.map((w, d) => order.get(placeId(axis[d]))!.get(w) ?? 0)
      if (q.value !== undefined && q.type === 'item') path.push(q.value)
      if (q.type === 'grand') { was = []; return tag('i', { t: 'grand', i: q.value || undefined }, '<x/>') }
      let r = 0
      while (r < path.length - 1 && r < was.length && was[r] === path[r]) r++
      was = path
      return tag('i', { t: q.type === 'sub' ? 'default' : undefined, r: r || undefined, i: q.value || undefined }, path.slice(r).map((v) => tag('x', { v: v || undefined })).join(''))
    })
  }
  const none = !R.length && !C.length && !V.length, body = none ? p.rows : laid.cells.length, wide = none ? p.cols : Math.max(1, laid.left + laid.columns.length), manyV = V.length > 1, vr = manyV && p.valuesOnRows
  const field = (q: Place) => tag('field', { x: at.get(placeId(q)) }), dataFields = V.map((v) => {
    const s14 = v.as && SHOW14[v.as], along = v.as && ALONG.includes(v.as) && v.base !== undefined, bo = along ? order.get(v.base!) : undefined
    return tag('dataField', { name: v.name, fld: at.get(v.f), subtotal: v.how === 'sum' ? undefined : v.how, showDataAs: v.as && !s14 ? v.as : undefined, baseField: along ? at.get(v.base!) : 0, baseItem: along && ['percent', 'difference', 'percentDiff'].includes(v.as!) ? (v.item === 'next' ? 1048829 : v.item === undefined || v.item === 'previous' ? 1048828 : bo?.get(v.item) ?? 0) : 0, numFmtId: v.format ? a.formatId(v.format) : v.as && /percent|parent/i.test(v.as) ? 10 : undefined },
      s14 ? tag('extLst', {}, tag('ext', { uri: '{E15A36E0-9728-4e99-A89B-3F7291B0FE68}', 'xmlns:x14': X14 }, tag('x14:dataField', { pivotShowAs: s14 }))) : '')
  })
  const limits = [...R, ...C].filter((q) => q.limit).map((q, i) => {
    const l = q.limit!, w = WORTH[l.kind], m = NAMES[l.kind], f = (inner: string) => tag('autoFilter', { ref: 'A1' }, tag('filterColumn', { colId: 0 }, inner)), base = { fld: at.get(placeId(q)), evalOrder: -1, id: i + 1 }, by = { iMeasureFld: Math.min(l.by ?? 0, Math.max(0, V.length - 1)) }, custom = (op: string, val: string | number) => tag('customFilter', { operator: op || undefined, val })
    if (l.kind === 'top' || l.kind === 'bottom') return tag('filter', { ...base, type: 'count', ...by }, f(tag('top10', { top: l.kind === 'bottom' ? 0 : undefined, val: l.n ?? 10, filterVal: l.n ?? 10 })))
    if (l.kind === 'between') return tag('filter', { ...base, type: 'valueBetween', ...by }, f(tag('customFilters', { and: 1 }, custom('greaterThanOrEqual', Math.min(l.n ?? 0, l.to ?? 0)) + custom('lessThanOrEqual', Math.max(l.n ?? 0, l.to ?? 0)))))
    if (w) return tag('filter', { ...base, type: w[0], ...by }, f(tag('customFilters', {}, custom(w[1], l.n ?? 0))))
    return tag('filter', { ...base, type: m![0], stringValue1: l.text ?? '' }, f(tag('customFilters', {}, custom(m![1], m![2](l.text ?? '')))))
  })
  // Writing the fields says where each item stands, which the rest goes by.
  const fieldsXml = many('pivotFields', pivotFields), pick = P.map((q) => tag('pageField', { fld: at.get(placeId(q)), item: q.pick !== undefined ? order.get(placeId(q))!.get(q.pick) : undefined, hier: -1 }))
  pack.put(part, `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n` + tag('pivotTableDefinition', {
    xmlns: NS.s, name: p.name, cacheId, dataOnRows: vr ? 1 : undefined, applyNumberFormats: 0, applyBorderFormats: 0, applyFontFormats: 0, applyPatternFormats: 0, applyAlignmentFormats: 0, applyWidthHeightFormats: 1, dataCaption: p.words?.values ?? 'Values', grandTotalCaption: p.words?.total, missingCaption: p.empty, updatedVersion: 6, minRefreshableVersion: 3, useAutoFormatting: 1, rowGrandTotals: p.noTotalCol ? 0 : undefined, colGrandTotals: p.noTotalRow ? 0 : undefined, itemPrintTitles: 1, createdVersion: 6, indent: 0,
    ...(p.layout === 'compact' ? { outline: 1, outlineData: 1 } : { compact: 0, compactData: 0, ...(p.layout === 'outline' && { outline: 1, outlineData: 1 }) }), multipleFieldFilters: [...R, ...C].some((q) => q.limit && q.hide?.length) ? undefined : 0, rowHeaderCaption: p.words?.rows, colHeaderCaption: p.words?.cols,
  }, tag('location', { ref: spot(p.row, p.col, p.row + body - 1, p.col + wide - 1), firstHeaderRow: C.length || !manyV || vr ? 1 : 0, firstDataRow: laid.head, firstDataCol: laid.left, rowPageCount: P.length || undefined, colPageCount: P.length ? 1 : undefined })
    + fieldsXml + many('rowFields', [...R.map(field), ...(vr ? [tag('field', { x: -2 })] : [])]) + many('rowItems', R.length || vr ? lines(laid.lines, R) : V.length ? ['<i/>'] : []) + many('colFields', [...C.map(field), ...(manyV && !vr ? [tag('field', { x: -2 })] : [])]) + many('colItems', C.length || (manyV && !vr) ? lines(laid.columns, C) : V.length ? ['<i/>'] : [])
    + many('pageFields', pick) + many('dataFields', dataFields) + tag('pivotTableStyleInfo', { name: p.look || undefined, showRowHeaders: p.plainRows ? 0 : 1, showColHeaders: p.plainCols ? 0 : 1, showRowStripes: p.bandRows ? 1 : 0, showColStripes: p.bandCols ? 1 : 0, showLastColumn: 1 }) + many('filters', limits)))
  pack.declare({ part }, 'application/vnd.openxmlformats-officedocument.spreadsheetml.pivotTable+xml')
  pack.link(part, 'pivotCacheDefinition', `../pivotCache/pivotCacheDefinition${k}.xml`)
  pack.link(sheet, 'pivotTable', `../pivotTables/pivotTable${n}.xml`)
}
