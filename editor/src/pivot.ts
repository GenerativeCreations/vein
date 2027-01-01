/** Pivot tables: what one is, and working out its cells. Nothing here knows the grid or the file format. */

export type Key = string
export type Val = string | number | boolean | null
/** One column of the source. */
export interface Column { name: string; v: Val[]; date: boolean; format?: string }
export const HOWS = { sum: 'Sum', count: 'Count', average: 'Average', max: 'Largest', min: 'Smallest', product: 'Product', countNums: 'Count of numbers', stdDev: 'Standard deviation (sample)', stdDevp: 'Standard deviation (all)', var: 'Variance (sample)', varp: 'Variance (all)' }
export type How = keyof typeof HOWS
export const NAMED: Record<How, string> = { sum: 'Sum', count: 'Count', average: 'Average', max: 'Max', min: 'Min', product: 'Product', countNums: 'Count', stdDev: 'StdDev', stdDevp: 'StdDevp', var: 'Var', varp: 'Varp' }
export const SHOWS = { '': 'As it is', percentOfTotal: 'Share of everything', percentOfRow: 'Share of its row', percentOfCol: 'Share of its column', parentRow: 'Share of the group its row is in', parentCol: 'Share of the group its column is in', percent: 'Share of another item', difference: 'Difference from another item', percentDiff: 'Difference in percent', runTotal: 'Running total', percentRun: 'Running total in percent', rankUp: 'Rank, smallest is 1', rankDown: 'Rank, largest is 1', index: 'Index' }
export type As = keyof typeof SHOWS
/** The ways of showing a value that need another field to count along, and those that need one item of it as well. */
export const ALONG: As[] = ['percent', 'difference', 'percentDiff', 'runTotal', 'percentRun', 'rankUp', 'rankDown'], AGAINST: As[] = ['percent', 'difference', 'percentDiff']
export const PARTS = { years: 'Years', quarters: 'Quarters', months: 'Months', days: 'Days', hours: 'Hours' }
export type DatePart = keyof typeof PARTS
export const LIMITS = { top: 'Largest', bottom: 'Smallest', '=': 'Value is', '<>': 'Value is not', '>': 'Value is more than', '>=': 'Value is at least', '<': 'Value is less than', '<=': 'Value is at most', between: 'Value is between', is: 'Name is', not: 'Name is not', begins: 'Name begins with', ends: 'Name ends with', contains: 'Name contains', lacks: 'Name does not contain' }
export type LimitKind = keyof typeof LIMITS
export interface Limit { kind: LimitKind; n?: number; to?: number; text?: string; /** Which of the values it looks at. */ by?: number }
export interface Place { f: string; part?: DatePart; name?: string; sort?: 'up' | 'down' | 'own'; by?: number; order?: Key[]; hide?: Key[]; pick?: Key; shut?: Key[]; limit?: Limit; /** Items that go by another name here. */ called?: Record<Key, string>; /** False: no subtotals. */ sub?: boolean }
export interface Value { f: string; how: How; name: string; format?: string; as?: As; base?: string; item?: Key | 'previous' | 'next' }
export interface Step { from?: number; to?: number; by: number }
export type Layout = 'compact' | 'outline' | 'tabular'
export interface Pivot {
  id: string; name: string; sheet: string
  /** Top left of the table itself. The filters stand above it. */
  row: number; col: number; rows: number; cols: number
  /** `sheetId!$A$1:$D$20`, and the name of the table or range that is, when the file says so. */
  source: string; named?: string
  on: { rows: Place[]; cols: Place[]; pages: Place[]; values: Value[] }
  steps?: Record<string, Step>; calc?: { name: string; formula: string }[]
  valuesOnRows?: boolean; layout: Layout; below?: boolean; repeat?: boolean
  noTotalRow?: boolean; noTotalCol?: boolean; empty?: string
  look?: string; bandRows?: boolean; bandCols?: boolean; plainRows?: boolean; plainCols?: boolean
  words?: Partial<Record<'rows' | 'cols' | 'total' | 'values', string>>
  /** How many rows and columns had come or gone when the places were last written down. */
  at: number
  /** The part of the file it was read from, and what keeps Vein from changing it. */
  from?: string; fixed?: string
}

export const placeId = (p: { f: string; part?: string }) => (p.part ? p.f + '|' + p.part : p.f)
export const placeName = (p: Place) => p.name ?? (p.part ? `${PARTS[p.part]} (${p.f})` : p.f)
export interface Item { k: Key; t: string; v: Val; n: number; format?: string }

const MONTHS = 'Jan Feb Mar Apr May Jun Jul Aug Sep Oct Nov Dec'.split(' ')
const LISTS = [MONTHS, 'January February March April May June July August September October November December'.split(' '), 'Mon Tue Wed Thu Fri Sat Sun'.split(' '), 'Monday Tuesday Wednesday Thursday Friday Saturday Sunday'.split(' ')].map((l) => new Map(l.map((w, i) => [w.toLowerCase(), i])))
export const isError = (v: Val) => typeof v === 'string' && /^#(DIV\/0!|N\/A|NAME\?|NULL!|NUM!|REF!|VALUE!)$/.test(v)
export const dayOf = (n: number) => new Date(Math.round((n - 25569) * 86400000))
export const serial = (d: Date) => d.getTime() / 86400000 + 25569
const shortDate = (n: number) => { const d = dayOf(n); return `${d.getUTCMonth() + 1}/${d.getUTCDate()}/${d.getUTCFullYear()}` }
export const keyOf = (v: Val): Key => (v === null || v === '' ? 'z' : typeof v === 'number' ? 'n:' + v : typeof v === 'boolean' ? 'b:' + +v : isError(v) ? 'e:' + v : 's:' + v.toLowerCase())
const RANK: Record<string, number> = { n: 0, g: 0, s: 1, b: 2, e: 3, z: 4 }
function byLabel(a: Item, b: Item): number {
  const x = RANK[a.k[0]] - RANK[b.k[0]]
  if (x || a.k === 'z') return x
  if (a.k[0] !== 's') return a.n - b.n
  const s = a.t.toLowerCase(), t = b.t.toLowerCase()
  for (const l of LISTS) { const i = l.get(s), j = l.get(t); if (i !== undefined && j !== undefined) return i - j }
  return a.t.localeCompare(b.t, undefined, { sensitivity: 'base' }) || (a.t < b.t ? -1 : 1)
}

/** The items a field can have besides what is in the data, and which one a value belongs to. */
export interface Groups { items: Item[]; of(v: Val): Key; from: number; to: number; by?: number }
export function groups(c: Column, part?: DatePart, step?: Step): Groups | null {
  if (!part && !step) return null
  const nums = c.v.filter((v): v is number => typeof v === 'number'), lo = nums.reduce((a, b) => Math.min(a, b), Infinity), hi = nums.reduce((a, b) => Math.max(a, b), -Infinity)
  const g = (i: number, t: string): Item => ({ k: 'g:' + i, t, v: t, n: i })
  if (part) {
    const from = isFinite(lo) ? Math.floor(lo) : 0, to = isFinite(hi) ? Math.floor(hi) + 1 : 1, list: Item[] = []
    if (part === 'years') for (let y = dayOf(from).getUTCFullYear(); y <= dayOf(to - 1).getUTCFullYear(); y++) list.push(g(y, String(y)))
    if (part === 'quarters') for (let q = 1; q < 5; q++) list.push(g(q, 'Qtr' + q))
    if (part === 'months') MONTHS.forEach((m, i) => list.push(g(i + 1, m)))
    // The year 2000 has all 366 days a year can have.
    if (part === 'days') for (let i = 1; i <= 366; i++) { const d = new Date(Date.UTC(2000, 0, i)); list.push(g(i, `${d.getUTCDate()}-${MONTHS[d.getUTCMonth()]}`)) }
    if (part === 'hours') for (let i = 0; i < 24; i++) list.push(g(i, `${i % 12 || 12} ${i < 12 ? 'AM' : 'PM'}`))
    const of = (v: Val) => {
      if (typeof v !== 'number') return 'g:-1'
      const d = dayOf(v)
      return 'g:' + (part === 'years' ? d.getUTCFullYear() : part === 'quarters' ? Math.floor(d.getUTCMonth() / 3) + 1 : part === 'months' ? d.getUTCMonth() + 1 : part === 'days' ? Math.round((Date.UTC(2000, d.getUTCMonth(), d.getUTCDate()) - Date.UTC(2000, 0, 1)) / 86400000) + 1 : d.getUTCHours())
    }
    return { items: [g(-1, '<' + shortDate(from)), ...list, { ...g(99999, '>' + shortDate(to)) }], of, from, to }
  }
  const by = step!.by, from = step!.from ?? (isFinite(lo) ? lo : 0), to = Math.max(from, step!.to ?? (isFinite(hi) ? hi : 0)), whole = Number.isInteger(by) && Number.isInteger(from) && nums.every(Number.isInteger)
  const n = Math.min(5000, whole ? Math.floor((to - from) / by) + 1 : Math.max(1, Math.ceil((to - from) / by - 1e-9))), f = (v: number) => String(+v.toPrecision(12))
  const items = [g(-1, '<' + f(from))]
  for (let i = 0; i < n; i++) items.push(g(i, `${f(from + i * by)}-${f(from + (i + 1) * by - (whole ? 1 : 0))}`))
  items.push(g(99999, '>' + f(whole ? from + n * by : to)))
  return { items, of: (v) => (typeof v !== 'number' ? 'z' : v < from ? 'g:-1' : v > to ? 'g:99999' : 'g:' + Math.min(n - 1, Math.floor((v - from) / by + 1e-9))), from, to, by }
}

// ---- calculated fields: sums, differences, products and shares of other fields

type Term = (sum: (f: string) => number) => number
export function formula(text: string, names: string[]): { run: Term; uses: string[] } {
  const uses: string[] = [], src = text.trim().replace(/^=/, ''), all = [...names].sort((a, b) => b.length - a.length)
  let i = 0
  const fail = (w: string): never => { throw new Error(`The formula of a calculated field uses numbers, + - * / ^ ( ) and the names of fields. ${w}`) }
  const skip = () => { while (/\s/.test(src[i] ?? '')) i++ }
  const eat = (s: string) => { skip(); if (src.startsWith(s, i)) { i += s.length; return true } return false }
  const use = (n: string): Term => { if (!uses.includes(n)) uses.push(n); return (sum) => sum(n) }
  const one = (): Term => {
    skip()
    if (eat('-')) { const a = power(); return (s) => -a(s) }
    if (eat('+')) return power()
    if (eat('(')) { const a = sum(); if (!eat(')')) fail('A bracket is not closed.'); return a }
    const num = /^\d+(\.\d*)?|^\.\d+/.exec(src.slice(i))
    if (num) { i += num[0].length; const v = +num[0]; return () => v }
    if (src[i] === "'") { const m = /^'((?:[^']|'')+)'/.exec(src.slice(i)); const n = m && all.find((x) => x.toLowerCase() === m[1].replace(/''/g, "'").toLowerCase()); if (!m || !n) return fail(`There is no field ${m?.[1] ?? src.slice(i)}.`); i += m[0].length; return use(n) }
    const n = all.find((x) => src.slice(i, i + x.length).toLowerCase() === x.toLowerCase() && !/[\w]/.test(src[i + x.length] ?? ''))
    if (!n) return fail(src[i] ? `It stops at "${src.slice(i, i + 20)}".` : 'Something is missing at the end.')
    i += n.length
    return use(n)
  }
  const power = (): Term => { const a = one(); if (eat('^')) { const b = power(); return (s) => a(s) ** b(s) } if (eat('%')) return (s) => a(s) / 100; return a }
  const times = (): Term => { let a = power(); for (;;) { if (eat('*')) { const l = a, r = power(); a = (s) => l(s) * r(s) } else if (eat('/')) { const l = a, r = power(); a = (s) => l(s) / r(s) } else return a } }
  const sum = (): Term => { let a = times(); for (;;) { if (eat('+')) { const l = a, r = times(); a = (s) => l(s) + r(s) } else if (eat('-')) { const l = a, r = times(); a = (s) => l(s) - r(s) } else return a } }
  const run = sum()
  skip()
  if (i < src.length) fail(`It stops at "${src.slice(i, i + 20)}".`)
  return { run, uses }
}

// ---- working it out

interface Acc { n: number; c: number; s: number; m: number; q: number; lo: number; hi: number; p: number; e?: string }
const add = (a: Acc, v: Val) => {
  if (v === null || v === '') return
  a.n++
  if (typeof v !== 'number') { if (isError(v)) a.e ??= v as string; return }
  a.c++; a.s += v; a.p *= v; if (v < a.lo) a.lo = v; if (v > a.hi) a.hi = v
  const d = v - a.m; a.m += d / a.c; a.q += d * (v - a.m)
}
const DIV = '#DIV/0!'
function answer(a: Acc | undefined, how: How): number | string | null {
  if (!a) return null
  if (how === 'count') return a.n
  if (how === 'countNums') return a.c
  if (a.e) return a.e
  if (how === 'sum') return a.n ? a.s : null
  if (!a.c) return a.n ? (how === 'average' || how === 'stdDevp' || how === 'varp' || how === 'stdDev' || how === 'var' ? DIV : 0) : null
  switch (how) {
    case 'average': return a.s / a.c
    case 'max': return a.hi
    case 'min': return a.lo
    case 'product': return a.p
    case 'stdDevp': return Math.sqrt(a.q / a.c)
    case 'varp': return a.q / a.c
    case 'stdDev': return a.c < 2 ? DIV : Math.sqrt(a.q / (a.c - 1))
    case 'var': return a.c < 2 ? DIV : a.q / (a.c - 1)
  }
}

interface Node { k: Key; item?: Item; path: Key[]; id: string; up?: Node; kids: Node[]; at: Map<Key, Node> }
export type Kind = 'head' | 'corner' | 'label' | 'sub' | 'total' | 'num' | 'subnum' | 'totalnum' | 'last' | 'page' | 'pick' | ''
export interface Cell { v: Val; n?: string; ind?: number; kind: Kind; tag: string }
/** One row or column of the table, as the file lists them. `path` holds the items of the fields, outermost first. */
export interface Line { type: 'item' | 'sub' | 'grand'; path: Key[]; value?: number; nums: boolean }
export interface Laid {
  cells: Cell[][]; head: number; left: number; pages: [Cell, Cell][]
  lines: Line[]; columns: Line[]
  /** The items of every field in use, in the order they stand. */
  items: Map<string, Item[]>
  /** The rows of the source behind a cell of the table. */
  behind(r: number, c: number): number[]
}

/** What `source` would be called twice is numbered, as Excel does. */
export function columnsNamed(names: string[]): string[] {
  const seen = new Set<string>()
  return names.map((n) => { let k = n, i = 2; while (seen.has(k.toLowerCase())) k = n + i++; seen.add(k.toLowerCase()); return k })
}
export function valueName(p: Pivot['on'], v: { f: string; how: How }, fields: string[] = []): string {
  const base = `${NAMED[v.how]} of ${v.f}`, taken = new Set([...p.values.map((x) => x.name.toLowerCase()), ...fields.map((f) => f.toLowerCase())])
  let n = base, i = 2
  while (taken.has(n.toLowerCase())) n = base + i++
  return n
}
/** The items of one field in the order of the table, before anything is hidden. */
export function itemsOf(p: Pivot, c: Column, at: Place): Item[] {
  const g = groups(c, at.part, p.steps?.[c.name]), found = new Map<Key, Item>()
  if (g) { const seen = new Set(c.v.map((v) => g.of(v))); for (const i of g.items) if (seen.has(i.k)) found.set(i.k, i); if (seen.has('z')) found.set('z', { k: 'z', t: '(blank)', v: '(blank)', n: 0 }) }
  else for (const v of c.v) { const k = keyOf(v), d = c.date && typeof v === 'number'; if (!found.has(k)) found.set(k, { k, t: k === 'z' ? '(blank)' : typeof v === 'boolean' ? (v ? 'TRUE' : 'FALSE') : d ? shortDate(v as number) : String(v), v: k === 'z' ? '(blank)' : v, n: typeof v === 'number' ? v : 0, format: d ? c.format ?? 'm/d/yyyy' : k[0] === 'n' ? c.format : undefined }) }
  for (const [k, t] of Object.entries(at.called ?? {})) { const i = found.get(k); if (i) found.set(k, { ...i, t, v: t, format: undefined }) }
  const l = [...found.values()].sort(byLabel)
  if (at.sort === 'down' && at.by === undefined) l.reverse()
  if (at.sort === 'own' && at.order) { const o = new Map(at.order.map((k, i) => [k, i])); l.sort((a, b) => (o.get(a.k) ?? 1e9) - (o.get(b.k) ?? 1e9)) }
  return l
}

export function layOut(p: Pivot, data: Column[]): Laid {
  const { rows: R, cols: C, pages: P, values: V } = p.on, find = (n: string) => { const c = data.find((x) => x.name === n); if (!c) throw new Error(`The data has no column "${n}" any more.`); return c }
  const count = data[0]?.v.length ?? 0, names = data.map((c) => c.name)
  // ---- what each row of the source counts as
  const items = new Map<string, Item[]>(), of = (at: Place): Key[] => { const c = find(at.f), g = groups(c, at.part, p.steps?.[c.name]); return g ? c.v.map((v) => g.of(v)) : c.v.map(keyOf) }
  for (const at of [...R, ...C, ...P]) items.set(placeId(at), itemsOf(p, find(at.f), at))
  const rk = R.map(of), ck = C.map(of)
  let keep: number[] = []
  const off = [...[...R, ...C, ...P].map((at) => [at.pick !== undefined && P.includes(at) ? null : new Set(at.hide ?? []), at.pick, P.includes(at) ? of(at) : R.includes(at) ? rk[R.indexOf(at)] : ck[C.indexOf(at)]] as const)].filter(([h, one]) => one !== undefined || h!.size)
  for (let i = 0; i < count; i++) if (off.every(([hide, one, k]) => (hide ? !hide.has(k[i]) : k[i] === one))) keep.push(i)
  // Names can be left out before anything is added up. Numbers have to be known first.
  const named = [...R.map((at, i) => [at, rk[i]] as const), ...C.map((at, i) => [at, ck[i]] as const)].filter(([at]) => at.limit && /^[a-z]+$/.test(at.limit.kind) && !['top', 'bottom', 'between'].includes(at.limit.kind))
  for (const [at, k] of named) { const t = (at.limit!.text ?? '').toLowerCase(), q = at.limit!.kind, yes = new Set(items.get(placeId(at))!.filter((i) => { const s = i.t.toLowerCase(); return q === 'is' ? s === t : q === 'not' ? s !== t : q === 'begins' ? s.startsWith(t) : q === 'ends' ? s.endsWith(t) : q === 'contains' ? s.includes(t) : !s.includes(t) }).map((i) => i.k)); keep = keep.filter((i) => yes.has(k[i])) }

  // ---- adding up
  const calc = new Map((p.calc ?? []).map((c) => [c.name, formula(c.formula, names)])), measures: Column[] = [], mAt = new Map<string, number>()
  const need = (n: string) => { if (!mAt.has(n)) { mAt.set(n, measures.length); measures.push(find(n)) } }
  for (const v of V) { const c = calc.get(v.f); if (c) c.uses.forEach(need); else need(v.f) }
  let sums = new Map<string, Acc[]>(), rowTop: Node, colTop: Node
  const node = (up: Node | undefined, k: Key): Node => { const path = up ? [...up.path, k] : []; return { k, path, id: path.join('\u0002'), up, kids: [], at: new Map() } }
  const run = () => {
    sums = new Map(); rowTop = node(undefined, ''); colTop = node(undefined, '')
    const step = (n: Node, k: Key) => { let x = n.at.get(k); if (!x) { x = node(n, k); n.at.set(k, x); n.kids.push(x) } return x }
    for (const i of keep) {
      const a: Node[] = [rowTop], b: Node[] = [colTop]
      for (const k of rk) a.push(step(a[a.length - 1], k[i]))
      for (const k of ck) b.push(step(b[b.length - 1], k[i]))
      for (const x of a) for (const y of b) {
        const id = x.id + '\u0003' + y.id
        let l = sums.get(id)
        if (!l) sums.set(id, (l = measures.map(() => ({ n: 0, c: 0, s: 0, m: 0, q: 0, lo: Infinity, hi: -Infinity, p: 1 }))))
        for (let m = 0; m < measures.length; m++) add(l[m], measures[m].v[i])
      }
    }
  }
  const raw = (r: string, c: string, vi: number): number | string | null => {
    const l = sums.get(r + '\u0003' + c), v = V[vi], f = calc.get(v.f)
    if (!l) return null
    if (f) { const bad = f.uses.map((u) => l[mAt.get(u)!].e).find(Boolean); if (bad) return bad; const x = f.run((n) => l[mAt.get(n)!].s); return isFinite(x) ? x : DIV }
    return answer(l[mAt.get(v.f)!], v.how)
  }
  const num = (v: number | string | null) => (typeof v === 'number' ? v : 0)
  run()
  const worth = (n: Node, vi: number, row: boolean) => num(row ? raw(n.id, '', vi) : raw('', n.id, vi))
  // Values leave items out one group at a time, by what the group is worth before anything was left out.
  const out = new Set<string>()
  const trim = (n: Node, l: Place[], row: boolean, d = 0) => {
    const q = l[d]?.limit
    if (q && V.length && !(/^[a-z]+$/.test(q.kind) && !['top', 'bottom', 'between'].includes(q.kind))) {
      const vi = Math.min(q.by ?? 0, V.length - 1), all = n.kids.map((k) => [k, worth(k, vi, row)] as const), a = q.n ?? 10
      let yes: (v: number) => boolean
      if (q.kind === 'top' || q.kind === 'bottom') { const s = all.map((x) => x[1]).sort((x, y) => (q.kind === 'top' ? y - x : x - y)), edge = s[Math.min(s.length, Math.max(1, a)) - 1]; yes = (v) => (q.kind === 'top' ? v >= edge : v <= edge) }
      else yes = (v) => (q.kind === '=' ? v === a : q.kind === '<>' ? v !== a : q.kind === '>' ? v > a : q.kind === '>=' ? v >= a : q.kind === '<' ? v < a : q.kind === '<=' ? v <= a : v >= Math.min(a, q.to ?? a) && v <= Math.max(a, q.to ?? a))
      for (const [k, v] of all) if (!yes(v)) out.add((row ? 'r' : 'c') + k.id)
    }
    for (const k of n.kids) trim(k, l, row, d + 1)
  }
  trim(rowTop!, R, true); trim(colTop!, C, false)
  if (out.size) {
    const gone = (ks: Key[][], i: number, w: string) => { let id = ''; for (let d = 0; d < ks.length; d++) { id = d ? id + '\u0002' + ks[d][i] : ks[d][i]; if (out.has(w + id)) return true } return false }
    keep = keep.filter((i) => !gone(rk, i, 'r') && !gone(ck, i, 'c'))
    run()
  }
  // ---- the order
  const order = (n: Node, l: Place[], row: boolean, d = 0) => {
    const at = l[d]
    if (!at) return
    const all = items.get(placeId(at))!, pos = new Map(all.map((x, i) => [x.k, i]))
    for (const k of n.kids) k.item = all[pos.get(k.k)!]
    n.kids.sort((a, b) => pos.get(a.k)! - pos.get(b.k)!)
    if ((at.sort === 'up' || at.sort === 'down') && at.by !== undefined && V[at.by]) { const w = new Map(n.kids.map((k) => [k, worth(k, at.by!, row)])); n.kids.sort((a, b) => (at.sort === 'up' ? 1 : -1) * (w.get(a)! - w.get(b)!)) }
    for (const k of n.kids) order(k, l, row, d + 1)
  }
  order(rowTop!, R, true); order(colTop!, C, false)

  // ---- the ways of showing a value
  const nodeAt = (top: Node, path: Key[]) => path.reduce<Node | undefined>((n, k) => n?.at.get(k), top)
  const shown = (r: Key[], c: Key[], vi: number): number | string | null => {
    const v = V[vi], a = r.join('\u0002'), b = c.join('\u0002'), x = raw(a, b, vi)
    if (!v.as || typeof x === 'string') return x
    const part = (o: number | string | null) => (typeof o === 'string' ? o : o ? num(x) / o : x === null ? null : DIV)
    switch (v.as) {
      case 'percentOfTotal': return part(raw('', '', vi))
      case 'percentOfRow': return part(raw(a, '', vi))
      case 'percentOfCol': return part(raw('', b, vi))
      case 'parentRow': return r.length ? part(raw(r.slice(0, -1).join('\u0002'), b, vi)) : 1
      case 'parentCol': return c.length ? part(raw(a, c.slice(0, -1).join('\u0002'), vi)) : 1
      case 'index': { const y = num(raw(a, '', vi)) * num(raw('', b, vi)); return x === null ? null : y ? (num(x) * num(raw('', '', vi))) / y : DIV }
    }
    const inR = R.findIndex((q) => placeId(q) === v.base), inC = C.findIndex((q) => placeId(q) === v.base), d = inR >= 0 ? inR : inC, path = inR >= 0 ? r : c
    if (d < 0) return '#N/A'
    // A total over the field that is counted along has nothing to be compared with.
    if (path.length <= d) return v.as === 'percent' || v.as === 'percentRun' ? null : null
    const top = inR >= 0 ? rowTop! : colTop!, along = nodeAt(top, path.slice(0, d))?.kids ?? [], me = along.findIndex((k) => k.k === path[d])
    const at = (k: Key) => { const q = [...path.slice(0, d), k, ...path.slice(d + 1)].join('\u0002'); return inR >= 0 ? raw(q, b, vi) : raw(a, q, vi) }
    if (v.as === 'runTotal' || v.as === 'percentRun') {
      let s = 0
      for (let i = 0; i <= me; i++) s += num(at(along[i].k))
      if (v.as === 'runTotal') return s
      const all = along.reduce((t, k) => t + num(at(k.k)), 0)
      return all ? s / all : DIV
    }
    if (v.as === 'rankUp' || v.as === 'rankDown') { if (x === null) return null; const s = [...new Set(along.map((k) => at(k.k)).filter((q): q is number => typeof q === 'number'))].sort((p1, q) => (v.as === 'rankUp' ? p1 - q : q - p1)); return s.indexOf(num(x)) + 1 }
    const near = v.item === undefined || v.item === 'previous' ? along[me - 1]?.k ?? (v.as === 'percent' ? path[d] : undefined) : v.item === 'next' ? along[me + 1]?.k ?? (v.as === 'percent' ? path[d] : undefined) : v.item
    if (near === undefined || (near === path[d] && v.as !== 'percent')) return null
    if (v.item !== undefined && !/^(previous|next)$/.test(v.item) && !along.some((k) => k.k === near)) return '#N/A'
    const o = at(near)
    if (typeof o === 'string') return o
    return v.as === 'difference' ? num(x) - num(o) : v.as === 'percent' ? (o ? num(x) / o : x === null ? null : DIV) : o ? (num(x) - o) / o : x === null ? null : DIV
  }

  // ---- the rows and columns
  const many = V.length > 1, vr = many && !!p.valuesOnRows, vc = many && !vr, tab = p.layout === 'tabular'
  const lines: Line[] = [], columns: Line[] = []
  const each = (l: Line[], x: Omit<Line, 'value'>, spread: boolean) => { if (spread) V.forEach((_, i) => l.push({ ...x, value: i })); else l.push(x) }
  const shut = (n: Node, at: Place) => !!at.shut?.includes(n.k)
  const walkR = (n: Node, d: number) => {
    for (const k of n.kids) {
      const last = d === R.length - 1 || shut(k, R[d]), sub = R[d].sub !== false, over = sub && !p.below && !vr
      if (last) { if (vr && !tab) lines.push({ type: 'item', path: k.path, nums: false }); each(lines, { type: 'item', path: k.path, nums: true }, vr) }
      else { if (!tab) lines.push({ type: 'item', path: k.path, nums: over }); walkR(k, d + 1); if (sub && (tab || !over)) each(lines, { type: 'sub', path: k.path, nums: true }, vr) }
    }
  }
  if (R.length) { walkR(rowTop!, 0); if (!p.noTotalRow && V.length) each(lines, { type: 'grand', path: [], nums: true }, vr) } else if (V.length) each(lines, { type: 'item', path: [], nums: true }, vr)
  const walkC = (n: Node, d: number) => {
    for (const k of n.kids) {
      if (d === C.length - 1 || shut(k, C[d])) each(columns, { type: 'item', path: k.path, nums: true }, vc)
      else { walkC(k, d + 1); if (C[d].sub !== false) each(columns, { type: 'sub', path: k.path, nums: true }, vc) }
    }
  }
  if (C.length) { walkC(colTop!, 0); if (!p.noTotalCol && V.length) each(columns, { type: 'grand', path: [], nums: true }, vc) } else if (V.length) each(columns, { type: 'item', path: [], nums: true }, vc)

  // ---- the cells
  const head = C.length ? 1 + C.length + (vc ? 1 : 0) : 1, left = !R.length && !C.length && !vr ? 0 : p.layout === 'compact' || !R.length ? 1 : R.length + (vr ? 1 : 0)
  const width = left + columns.length, blank = (kind: Kind, tag: string): Cell => ({ v: null, kind, tag }), cells: Cell[][] = []
  const total = p.words?.total ?? 'Grand Total', label = (n: Node | undefined): Cell => ({ v: n?.item?.v ?? '', n: n?.item?.format, kind: 'label', tag: '' })
  const same = (a: Key[], b: Key[]) => { let i = 0; while (i < a.length && i < b.length && a[i] === b[i]) i++; return i }
  const tagOf = (l: Line) => l.type + '\u0004' + l.path.join('\u0002') + '\u0004' + (l.value ?? '')
  const put = (r: number, c: number, x: Partial<Cell>) => { Object.assign(cells[r][c], x) }
  for (let r = 0; r < head; r++) cells.push(Array.from({ length: width }, (_, c) => blank(c < left ? 'corner' : 'head', `h${r}\u0005${c < left ? 'l' + c : tagOf(columns[c - left])}`)))
  if (width > left || left) {
    if (!left) columns.forEach((_, i) => put(0, i, { v: V[i].name }))
    else {
      if (C.length) {
        if (V.length === 1) put(0, 0, { v: V[0].name })
        if (width > left) { if (p.layout === 'compact') put(0, left, { v: p.words?.cols ?? 'Column Labels' }); else { C.forEach((at, i) => { if (left + i < width) put(0, left + i, { v: placeName(at) }) }); if (vc && left + C.length < width) put(0, left + C.length, { v: p.words?.values ?? 'Values' }) } }
      }
      if (R.length || vr) {
        if (p.layout === 'compact' || !R.length) put(head - 1, 0, { v: R.length ? p.words?.rows ?? 'Row Labels' : p.words?.values ?? 'Values' })
        else { R.forEach((at, i) => put(head - 1, i, { v: placeName(at) })); if (vr) put(head - 1, R.length, { v: p.words?.values ?? 'Values' }) }
      }
      let was: Line | null = null
      columns.forEach((l, i) => {
        const c = left + i, v = l.value === undefined ? '' : V[l.value].name
        if (!C.length) { put(0, c, { v: vr ? null : V[l.value ?? 0].name }) }
        else if (l.type === 'grand') put(1, c, { v: v ? `Total ${v}` : total })
        else if (l.type === 'sub') { const n = nodeAt(colTop!, l.path); put(l.path.length, c, { v: `${n?.item?.t ?? ''} ${v || 'Total'}` }) }
        else { for (let d = was?.type === 'item' ? same(was.path, l.path) : was ? Math.max(0, same(was.path, l.path)) : 0; d < l.path.length; d++) put(d + 1, c, label(nodeAt(colTop!, l.path.slice(0, d + 1)))); if (vc) put(head - 1, c, { v }) }
        for (let r = 0; r < head; r++) { const x = cells[r][c]; x.kind = 'head'; x.tag = `h${r}\u0005${tagOf(l)}` }
        was = l
      })
      for (let r = 0; r < head; r++) for (let c = 0; c < left; c++) cells[r][c].kind = 'corner'
    }
  }
  const PER: As[] = ['percentOfTotal', 'percentOfRow', 'percentOfCol', 'parentRow', 'parentCol', 'percent', 'percentDiff', 'percentRun']
  const formatOf = (vi: number) => { const v = V[vi]; return v.format ?? (v.as && PER.includes(v.as) ? '0.00%' : v.as?.startsWith('rank') || v.as === 'index' || v.how === 'count' || v.how === 'countNums' || v.how === 'var' || v.how === 'varp' ? undefined : calc.has(v.f) ? undefined : find(v.f).date ? (['max', 'min', 'average'].includes(v.how) ? find(v.f).format : undefined) : find(v.f).format) }
  const formats = V.map((_, i) => formatOf(i))
  let before: Key[] = []
  for (const l of lines) {
    const t = tagOf(l), row: Cell[] = Array.from({ length: width }, (_, c) => blank(c < left ? (l.type === 'item' ? 'label' : l.type === 'sub' ? 'sub' : 'total') : l.type === 'item' ? 'num' : l.type === 'sub' ? 'subnum' : 'totalnum', `${t}\u0005${c < left ? 'l' + c : tagOf(columns[c - left])}`))
    const v = l.value === undefined ? '' : V[l.value].name, n = nodeAt(rowTop!, l.path), d = l.path.length - 1
    if (left) {
      const set = (c: number, x: Partial<Cell>) => { const { v: a, n: f, ind } = x; Object.assign(row[c], { v: a ?? null, n: f, ind }) }
      if (l.type === 'grand') set(0, { v: v ? `Total ${v}` : total })
      else if (!R.length) set(0, { v: v || (V.length === 1 ? V[0].name : 'Total') })
      else if (l.type === 'sub') set(p.layout === 'compact' ? 0 : d, { v: `${n?.item?.t ?? ''} ${v || 'Total'}`, ind: p.layout === 'compact' ? d : 0 })
      else if (p.layout === 'compact') set(0, l.value !== undefined ? { v, ind: d + 1 } : { ...label(n), ind: d })
      else {
        const s = p.repeat ? 0 : tab ? Math.min(same(before, l.path), l.value ? l.path.length : l.path.length) : d
        if (!(l.value !== undefined && !tab)) for (let i = s; i <= d; i++) set(i, label(nodeAt(rowTop!, l.path.slice(0, i + 1))))
        if (l.value !== undefined) set(R.length, { v })
      }
      if (d < R.length - 1 && l.type === 'item' && !tab) for (let c = 0; c < width; c++) row[c].kind = c < left ? 'sub' : 'subnum'
    }
    if (l.nums) columns.forEach((c, i) => {
      const vi = l.value ?? c.value ?? 0, x = V.length ? shown(l.path, c.path, vi) : null, q = row[left + i]
      q.v = x === null && p.empty !== undefined ? p.empty : x; q.n = formats[vi]
      if (l.type === 'item' && c.type !== 'item' && q.kind === 'num') q.kind = 'last'
    })
    cells.push(row); before = l.path
  }
  const pages = P.map((at): [Cell, Cell] => {
    const all = items.get(placeId(at))!, one = all.find((i) => i.k === at.pick), some = (at.hide ?? []).some((k) => all.some((i) => i.k === k))
    return [{ v: placeName(at), kind: 'page', tag: 'p' + placeId(at) }, { v: at.pick !== undefined ? one?.v ?? '' : some ? '(Multiple Items)' : '(All)', n: one?.format, kind: 'pick', tag: 'q' + placeId(at) }]
  })
  const behind = (r: number, c: number): number[] => {
    const a = lines[r - head]?.path ?? [], b = columns[c - left]?.path ?? []
    return r < head || c < left ? [] : keep.filter((i) => a.every((k, d) => rk[d][i] === k) && b.every((k, d) => ck[d][i] === k))
  }
  return { cells, head, left, pages, lines, columns, items, behind }
}
