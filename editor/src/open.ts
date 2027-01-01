/** What OpenDocument and Visio drawings share. */
import { kids } from './ooxml'

const A = (e: Element, n: string) => e.getAttribute(n) ?? ''
const SVG = 'http://www.w3.org/2000/svg'
export const svg = (n: string, a: Record<string, string | number>, ...c: Node[]) => { const e = document.createElementNS(SVG, n); for (const [k, v] of Object.entries(a)) e.setAttribute(k, String(v)); e.append(...c); return e }
/** The outline of a ready-made shape, from its own little drawing language, piece by piece: some are only filled or only drawn, and some have a size of their own. `w` and `h`: the size of the shape, for those that ask. */
export function outlines(g: Element, w0 = 0, h0 = 0): { d: string; box: string; fill: boolean; line: boolean }[] {
  const path = A(g, 'draw:enhanced-path'), box = A(g, 'svg:viewBox') || '0 0 21600 21600', [L, T, R, B] = box.split(/\s+/).map(Number), mods = A(g, 'draw:modifiers').split(/\s+/).map(Number), own = (A(g, 'drawooo:sub-view-size') || '').split(/\s+/).filter(Boolean).map(Number), eq = new Map(kids(g).filter((e) => e.nodeName === 'draw:equation').map((e) => [A(e, 'draw:name'), A(e, 'draw:formula')])), known = new Map<string, number>()
  if (!path) return []
  // Worked out by hand, not run: a formula comes from the file.
  const value = (s: string, deep = 0): number => {
    let i = 0; const ws = () => { while (s[i] === ' ') i++ }
    const sum = (): number => { let v = mul(); for (ws(); s[i] === '+' || s[i] === '-'; ws()) { const o = s[i++], r = mul(); v = o === '+' ? v + r : v - r } return v }, mul = (): number => { let v = one(); for (ws(); s[i] === '*' || s[i] === '/'; ws()) { const o = s[i++], r = one(); v = o === '*' ? v * r : v / r } return v }
    const one = (): number => { ws(); if (s[i] === '-') { i++; return -one() } if (s[i] === '(') { i++; const v = sum(); ws(); i++; return v } const m = /^(\d+\.?\d*(e-?\d+)?|\.\d+|\$\d+|\?[\w]+|[a-z]\w*)/i.exec(s.slice(i)); if (!m) throw new Error('formula'); i += m[0].length; const w = m[0]
      if (/^[\d.]/.test(w)) return Number(w); if (w[0] === '$') return mods[Number(w.slice(1))] ?? 0; if (w[0] === '?') { const n = w.slice(1); if (!known.has(n)) { if (deep > 40) throw new Error('deep'); known.set(n, value(eq.get(n) ?? '0', deep + 1)) } return known.get(n)! }
      ws(); if (s[i] === '(') { i++; const a = [sum()]; for (ws(); s[i] === ','; ws()) { i++; a.push(sum()) } i++; return w === 'if' ? (a[0] > 0 ? a[1] : a[2]) : w === 'abs' ? Math.abs(a[0]) : w === 'sqrt' ? Math.sqrt(a[0]) : w === 'sin' ? Math.sin(a[0]) : w === 'cos' ? Math.cos(a[0]) : w === 'tan' ? Math.tan(a[0]) : w === 'atan' ? Math.atan(a[0]) : w === 'atan2' ? Math.atan2(a[0], a[1]) : w === 'min' ? Math.min(...a) : w === 'max' ? Math.max(...a) : 0 }
      return { left: L, top: T, right: R, bottom: B, width: R - L, height: B - T, logwidth: R - L || w0, logheight: B - T || h0, pi: Math.PI, xstretch: 0, ystretch: 0, hasfill: 1, hasstroke: 1 }[w] ?? 0 }
    return sum()
  }
  try {
    const t = path.match(/[A-Z]|-?\.?\d[\d.]*|\$\d+|\?\w+/g) ?? [], all: { d: string; box: string; fill: boolean; line: boolean }[] = []; let o: string[] = [], fill = true, line = true, nth = 0, i = 0, x = 0, y = 0, c = ''; const n = () => value(t[i++])
    const end = () => { const d = o.join('').replace(/^L/, 'M'), W = own[nth * 2] || R - L || w0, H = own[nth * 2 + 1] || B - T || h0; if (/NaN|Infinity/.test(d)) throw new Error('path'); if (d) all.push({ d, box: `${L} ${T} ${W} ${H}`, fill, line }); nth++; o = []; fill = line = true; c = '' }
    while (i < t.length) {
      if (/^[A-Z]$/.test(t[i])) c = t[i++]; if (c === 'N') { end(); continue } if (/^[FSZ]$/.test(c)) { if (c === 'Z') o.push('Z'); else if (c === 'F') fill = false; else line = false; c = ''; continue } if (i >= t.length || /^[A-Z]$/.test(t[i])) continue
      if (c === 'M' || c === 'L') { x = n(); y = n(); o.push(`${c}${x} ${y}`); if (c === 'M') c = 'L' } else if (c === 'C') { const a = [n(), n(), n(), n(), (x = n()), (y = n())]; o.push('C' + a.join(' ')) } else if (c === 'Q') o.push(`Q${n()} ${n()} ${(x = n())} ${(y = n())}`)
      else if (c === 'X' || c === 'Y') { const X = n(), Y = n(); o.push(`A${Math.abs(X - x)} ${Math.abs(Y - y)} 0 0 ${(X - x) * (Y - y) > 0 === (c === 'X') ? 1 : 0} ${X} ${Y}`); x = X; y = Y; c = c === 'X' ? 'Y' : 'X' }
      else if (c === 'T' || c === 'U') { const cx = n(), cy = n(), rx = n(), ry = n(), a = (n() * Math.PI) / 180, z = (n() * Math.PI) / 180, p = (q: number) => [cx + rx * Math.cos(q), cy + ry * Math.sin(q)], m = p((a + z) / 2), e = p(z), s = p(a); o.push(`${c === 'U' ? 'M' : 'L'}${s.join(' ')}A${rx} ${ry} 0 0 1 ${m.join(' ')}A${rx} ${ry} 0 0 1 ${e.join(' ')}`); [x, y] = e }
      else if (c === 'A' || c === 'B' || c === 'W' || c === 'V') { const l = n(), tt = n(), r = n(), b = n(), x3 = n(), y3 = n(), x4 = n(), y4 = n(), cx = (l + r) / 2, cy = (tt + b) / 2, rx = Math.abs(r - l) / 2, ry = Math.abs(b - tt) / 2, p = (X: number, Y: number) => { const q = Math.atan2((Y - cy) / ry, (X - cx) / rx); return [cx + rx * Math.cos(q), cy + ry * Math.sin(q), q] }, s = p(x3, y3), e = p(x4, y4), cw = c === 'W' || c === 'V', sweep = ((cw ? e[2] - s[2] : s[2] - e[2]) + Math.PI * 4) % (Math.PI * 2); o.push(`${c === 'A' || c === 'W' ? 'L' : 'M'}${s[0]} ${s[1]}A${rx} ${ry} 0 ${sweep > Math.PI ? 1 : 0} ${cw ? 1 : 0} ${e[0]} ${e[1]}`); x = e[0]; y = e[1] }
      else if (c === 'G') { const rx = n(), ry = n(), a = (n() * Math.PI) / 180, w = (n() * Math.PI) / 180, cx = x - rx * Math.cos(a), cy = y - ry * Math.sin(a); for (const q of [0.5, 1]) { x = cx + rx * Math.cos(a + w * q); y = cy + ry * Math.sin(a + w * q); o.push(`A${rx} ${ry} 0 0 ${w > 0 ? 1 : 0} ${x} ${y}`) } }
      else i++
    }
    if (o.length) end(); return all
  } catch { return [] }
}
