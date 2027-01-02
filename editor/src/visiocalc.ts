/** The little formulas in the cells of a Visio drawing, such as `Width*0.5` or `GUARD(EndX-BeginX)`. */

export type Val = number | string | { x: number; y: number; of?: unknown }
type Node = { k: 'n'; v: number } | { k: 's'; v: string } | { k: 'r'; sheet: string; cell: string } | { k: 'f'; n: string; a: Node[] } | { k: 'o'; o: string; a: Node[] }
/** What a formula may ask the drawing for. `undefined`: that is not known here, and neither is the result. */
export interface World { ref(sheet: string, cell: string): Val | undefined; call(name: string, a: (Val | undefined)[], raw: Node[]): Val | undefined }

const UNIT: Record<string, number> = { in: 1, 'in.': 1, '"': 1, ft: 12, yd: 36, mi: 63360, mm: 1 / 25.4, cm: 1 / 2.54, m: 1 / 0.0254, km: 1000 / 0.0254, pt: 1 / 72, p: 1 / 6, pc: 1 / 6, deg: Math.PI / 180, '°': Math.PI / 180, rad: 1, dl: 1, dp: 1, dt: 1, da: 1, dc: 1, '%': 0.01 }
const WORD = /^(?:'[^']+'!|[A-Za-z_][\w.]*(?:\[\d+\])?!)?[A-Za-z_][\w.]*(?:\[\d+\])?/, NUM = /^(\d+\.?\d*(?:[eE][-+]?\d+)?|\.\d+(?:[eE][-+]?\d+)?)\s*(in\.|in|ft|yd|mi|mm|cm|km|m|pt|pc|p|deg|rad|DL|DP|DT|DA|DC|"|°|%)?(?![A-Za-z_0-9(])/i
const memory = new Map<string, Node | null>()

/** A formula as a tree, or nothing where it says something this language does not have. */
export function parse(t: string): Node | null {
  const old = memory.get(t); if (old !== undefined) return old
  let s = t.replace(/^=/, '').trim(), bad = false
  const skip = () => { s = s.trimStart() }, take = (w: string) => { skip(); if (!s.startsWith(w)) return false; s = s.slice(w.length); return true }
  const one = (): Node => {
    skip(); if (take('(')) { const n = low(); if (!take(')')) bad = true; return n } if (take('-')) return { k: 'o', o: 'neg', a: [one()] }; if (take('+')) return one()
    if (s[0] === '"') { let i = 1, v = ''; while (i < s.length) { if (s[i] === '"') { if (s[i + 1] !== '"') break; i++ } v += s[i++] } s = s.slice(i + 1); return { k: 's', v } }
    let m = NUM.exec(s); if (m) { s = s.slice(m[0].length); return { k: 'n', v: parseFloat(m[1]) * (m[2] ? UNIT[m[2].toLowerCase()] ?? 1 : 1) } }
    m = WORD.exec(s); if (!m) { bad = true; s = ''; return { k: 'n', v: 0 } } s = s.slice(m[0].length); const w = m[0]
    if (!w.includes('!') && take('(')) { const a: Node[] = []; if (!take(')')) { do { skip(); if (s[0] === ',' || s[0] === ')') a.push({ k: 's', v: '' }); else a.push(low()) } while (take(',')); if (!take(')')) bad = true } return { k: 'f', n: w.toUpperCase().replace(/^_/, ''), a } }
    if (/^(TRUE|FALSE)$/i.test(w)) return { k: 'n', v: /^T/i.test(w) ? 1 : 0 }; const i = w.indexOf('!'); return { k: 'r', sheet: i < 0 ? '' : w.slice(0, i).replace(/^'|'$/g, ''), cell: w.slice(i + 1) }
  }
  const row = (next: () => Node, ops: string[]) => (): Node => { let a = next(); for (;;) { skip(); const o = ops.find((x) => s.startsWith(x)); if (!o) return a; s = s.slice(o.length); a = { k: 'o', o, a: [a, next()] } } }
  const low: () => Node = row(row(row(row(row(one, ['^']), ['*', '/']), ['+', '-']), ['&']), ['<=', '>=', '<>', '=', '<', '>'])
  let n: Node | null = null; if (s && t.length < 4000) { n = low(); skip(); if (bad || s) n = null } if (memory.size > 20000) memory.clear(); memory.set(t, n); return n
}

const num = (v: Val | undefined): number | undefined => (typeof v === 'number' ? v : typeof v === 'string' && v.trim() !== '' && Number.isFinite(Number(v)) ? Number(v) : undefined), yes = (b: boolean) => (b ? 1 : 0)
const hsl = (c: string): [number, number, number] | null => { const m = /^#([0-9a-f]{6})$/i.exec(c); if (!m) return null; const [r, g, b] = [0, 2, 4].map((i) => parseInt(m[1].slice(i, i + 2), 16) / 255), a = Math.max(r, g, b), z = Math.min(r, g, b), l = (a + z) / 2, d = a - z; if (!d) return [0, 0, l]; return [((a === r ? (g - b) / d + 6 : a === g ? (b - r) / d + 2 : (r - g) / d + 4) % 6) / 6, d / (1 - Math.abs(2 * l - 1)), l] }
const hex = (r: number, g: number, b: number) => '#' + [r, g, b].map((v) => Math.round(Math.min(255, Math.max(0, v))).toString(16).padStart(2, '0')).join('')
const ofHsl = (h: number, s: number, l: number) => { const c = (1 - Math.abs(2 * l - 1)) * s, x = c * (1 - Math.abs(((h * 6) % 2) - 1)), m = l - c / 2, [r, g, b] = [[c, x, 0], [x, c, 0], [0, c, x], [0, x, c], [x, 0, c], [c, 0, x]][Math.floor(h * 6) % 6]; return hex((r + m) * 255, (g + m) * 255, (b + m) * 255) }
/** A color with more white (above 0) or more black in it. */
export const toned = (c: string, by: number) => { const k = hsl(c); return k ? ofHsl(k[0], k[1], Math.min(1, Math.max(0, by < 0 ? k[2] * (1 + by) : k[2] + (1 - k[2]) * by))) : c }

export function calc(n: Node, w: World): Val | undefined {
  if (n.k === 'n' || n.k === 's') return n.v
  if (n.k === 'r') return w.ref(n.sheet, n.cell)
  const at = (i: number) => (n.a[i] ? calc(n.a[i], w) : undefined), nr = (i: number) => num(at(i))
  if (n.k === 'o') {
    const a = at(0), b = at(1), x = num(a), y = num(b); if (n.o === 'neg') return x === undefined ? undefined : -x; if (a === undefined || b === undefined) return undefined
    if (typeof a === 'object' || typeof b === 'object') { if (typeof a === 'object' && typeof b === 'object') return n.o === '+' ? { x: a.x + b.x, y: a.y + b.y, of: a.of } : n.o === '-' ? { x: a.x - b.x, y: a.y - b.y, of: a.of } : undefined; return undefined }
    if (n.o === '&') return String(a) + String(b); if ((n.o === '=' || n.o === '<>') && (x === undefined || y === undefined)) return yes((String(a).toLowerCase() === String(b).toLowerCase()) === (n.o === '=')); if (x === undefined || y === undefined) return undefined
    switch (n.o) { case '+': return x + y; case '-': return x - y; case '*': return x * y; case '/': return y ? x / y : undefined; case '^': return x ** y; case '=': return yes(Math.abs(x - y) < 1e-9); case '<>': return yes(Math.abs(x - y) >= 1e-9); case '<': return yes(x < y - 1e-12); case '>': return yes(x > y + 1e-12); case '<=': return yes(x <= y + 1e-9); case '>=': return yes(x >= y - 1e-9) } return undefined
  }
  const F = n.n, all = () => { const l = n.a.map((_, i) => nr(i)); return l.includes(undefined) ? undefined : (l as number[]) }, M = (f: (...v: number[]) => number) => { const l = all(); if (!l) return undefined; const r = f(...l); return Number.isFinite(r) ? r : undefined }
  switch (F) {
    case 'GUARD': case 'THEMEGUARD': case 'SETATREF': case 'SETATREFEVAL': case 'SETATREFEXPR': return at(0)
    case 'IF': { const c = nr(0); return c === undefined ? undefined : at(c ? 1 : 2) }
    case 'AND': { const l = all(); return l && yes(l.every(Boolean)) } case 'OR': { const l = all(); return l && yes(l.some(Boolean)) } case 'NOT': { const c = nr(0); return c === undefined ? undefined : yes(!c) }
    case 'MIN': return M(Math.min); case 'MAX': return M(Math.max); case 'SUM': return M((...v) => v.reduce((a, b) => a + b, 0)); case 'ABS': return M(Math.abs); case 'SQRT': return M(Math.sqrt); case 'SIGN': return M((v, f = 0) => (Math.abs(v) <= f ? 0 : Math.sign(v)))
    case 'SIN': return M(Math.sin); case 'COS': return M(Math.cos); case 'TAN': return M(Math.tan); case 'ASIN': return M(Math.asin); case 'ACOS': return M(Math.acos); case 'ATAN': return M(Math.atan); case 'ATAN2': return M(Math.atan2); case 'SINH': return M(Math.sinh); case 'COSH': return M(Math.cosh); case 'TANH': return M(Math.tanh); case 'PI': return Math.PI; case 'DEG': case 'RAD': case 'ANG360': case 'MAGNITUDE': break
    case 'LN': return M(Math.log); case 'LOG10': return M(Math.log10); case 'EXP': return M(Math.exp); case 'POW': return M((a, b) => a ** b); case 'INT': return M(Math.floor); case 'TRUNC': return M((v, d = 0) => Math.trunc(v * 10 ** d) / 10 ** d); case 'ROUND': return M((v, d = 0) => Math.round(v * 10 ** d) / 10 ** d); case 'INTUP': return M(Math.ceil)
    case 'CEILING': return M((v, s = 1) => Math.ceil(v / s - 1e-9) * s); case 'FLOOR': return M((v, s = 1) => Math.floor(v / s + 1e-9) * s); case 'MODULUS': return M((a, b) => a - b * Math.floor(a / b)); case 'BITAND': return M((a, b) => a & b); case 'BITOR': return M((a, b) => a | b); case 'BITXOR': return M((a, b) => a ^ b); case 'BITNOT': return M((a) => ~a & 0xffff)
    // BOUND(value, kind, ignore, low, high, …): kind 0 keeps it between, 1 keeps it out.
    case 'BOUND': { const l = all(); if (!l || l[1] !== 0) return l?.[0]; const v = l[0]; let best: number | undefined; for (let i = 2; i + 2 < l.length; i += 3) { if (l[i]) continue; const q = Math.min(Math.max(l[i + 1], l[i + 2]), Math.max(Math.min(l[i + 1], l[i + 2]), v)); if (best === undefined || Math.abs(q - v) < Math.abs(best - v)) best = q } return best ?? v }
    case 'STRSAME': { const a = at(0), b = at(1); return a === undefined || b === undefined ? undefined : yes(nr(2) ? String(a).toLowerCase() === String(b).toLowerCase() : String(a) === String(b)) } case 'LEN': { const a = at(0); return a === undefined ? undefined : String(a).length } case 'UPPER': { const a = at(0); return a === undefined ? undefined : String(a).toUpperCase() } case 'LOWER': { const a = at(0); return a === undefined ? undefined : String(a).toLowerCase() }
    case 'INDEX': { const i = nr(0), t = at(1), d = at(2); return i === undefined || t === undefined ? undefined : String(t).split(d === undefined || d === '' ? ';' : String(d))[i] ?? '' } case 'LOOKUP': { const k = at(0), t = at(1), d = at(2); return k === undefined || t === undefined ? undefined : String(t).split(d === undefined || d === '' ? ';' : String(d)).findIndex((x) => x.toLowerCase() === String(k).toLowerCase()) }
    case 'PNT': { const x = nr(0), y = nr(1), r = n.a[0].k === 'r' ? n.a[0].sheet : ''; return x === undefined || y === undefined ? undefined : { x, y, of: r } } case 'PNTX': { const p = at(0); return typeof p === 'object' ? p.x : undefined } case 'PNTY': { const p = at(0); return typeof p === 'object' ? p.y : undefined }
    case 'RGB': return M((r, g, b) => (Math.round(r) << 16) | (Math.round(g) << 8) | Math.round(b)) === undefined ? undefined : hex(nr(0)!, nr(1)!, nr(2)!)
    case 'HSL': { const l = all(); return l && ofHsl((((l[0] / 240) % 1) + 1) % 1, l[1] / 240, l[2] / 240) }
    case 'LUM': case 'SAT': case 'HUE': { const c = hsl(String(at(0) ?? '')); return c ? Math.round(c[F === 'HUE' ? 0 : F === 'SAT' ? 1 : 2] * 240) : undefined } case 'RED': case 'GREEN': case 'BLUE': { const c = String(at(0) ?? ''), i = F === 'RED' ? 1 : F === 'GREEN' ? 3 : 5; return /^#[0-9a-f]{6}$/i.test(c) ? parseInt(c.slice(i, i + 2), 16) : undefined }
    case 'TINT': case 'SHADE': { const c = at(0), by = nr(1), k = typeof c === 'string' ? hsl(c) : null; return k && by !== undefined ? ofHsl(k[0], k[1], Math.min(1, Math.max(0, k[2] + ((F === 'TINT' ? 1 : -1) * by) / 240))) : undefined } case 'LUMDIFF': { const a = hsl(String(at(0) ?? '')), b = hsl(String(at(1) ?? '')); return a && b ? Math.round((a[2] - b[2]) * 240) : undefined }
    case 'MSOTINT': { const c = at(0), by = nr(1); return typeof c === 'string' && by !== undefined ? toned(c, by / 100) : undefined } case 'DEPENDSON': return 0
  }
  return w.call(F, n.a.map((_, i) => calc(n.a[i], w)), n.a)
}
