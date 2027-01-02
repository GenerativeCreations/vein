/** Shapes as Word and PowerPoint before 2007 kept them ("Escher"), and the same in the words of the new files. */

import { isPict } from './pict'

export interface Shape { kind: number; id: number; flags: number; props: Map<number, number>; more: Map<number, Uint8Array>; /** Where it is in its group. */ child?: number[]; /** The measure its own members are in. */ group?: number[]; kids?: Shape[]; order: number; /** Everything else in it: where it stands, its words. */ rest: { kind: number; at: number; end: number }[] }
/** One shape of a file, from `at` to `to`. */
export function readShape(b: Uint8Array, at: number, to: number): Shape {
  const v = new DataView(b.buffer, b.byteOffset, b.byteLength), s: Shape = { kind: 0, id: 0, flags: 0, props: new Map(), more: new Map(), order: 0, rest: [] }, four = (a: number) => [0, 1, 2, 3].map((j) => v.getInt32(a + j * 4, true)); to = Math.min(to, b.length)
  // A number of yes and no comes in parts: each says which of them it speaks of.
  const put = (id: number, x: number) => { const was = s.props.get(id); if ((id & 63) === 63 && was !== undefined) { const on = x >>> 16; x = (was & ~(on | (on << 16))) | x } s.props.set(id, x) }
  for (let q = at; q + 8 <= to; q += 8 + v.getUint32(q + 4, true)) {
    const k = v.getUint16(q + 2, true), n = v.getUint16(q, true) >> 4, a = q + 8, end = Math.min(to, a + v.getUint32(q + 4, true))
    if (k === 0xf00a && a + 8 <= end) { s.kind = n; s.id = v.getUint32(a, true); s.flags = v.getUint32(a + 4, true) }
    else if (k === 0xf00b || k === 0xf121 || k === 0xf122) { let far = a + n * 6; for (let j = 0; j < n && a + j * 6 + 6 <= end; j++) { const id = v.getUint16(a + j * 6, true), x = v.getInt32(a + j * 6 + 2, true); put(id & 0x3fff, x); if (id & 0x8000 && x > 0 && far + x <= end) { let m = x; if (/^(325|326|337|341|342|343|344|407|464|899)$/.test(String(id & 0x3fff)) && far + x + 6 <= end) { const z = v.getUint16(far + 4, true); if (v.getUint16(far, true) * (z === 0xfff0 ? 4 : z) === x) m += 6 /* Some count without the head of the list. */ } s.more.set(id & 0x3fff, b.subarray(far, far + m)); far += m } } }
    else if (k === 0xf00f && a + 16 <= end) s.child = four(a); else if (k === 0xf009 && a + 16 <= end) s.group = four(a); else s.rest.push({ kind: k, at: a, end })
  }
  return s
}
/** A yes or no, which sits in the lower half of a number while the upper half says whether it was given. */
export const flag = (s: Shape, prop: number, bit: number, usual: boolean) => { const x = s.props.get(prop) ?? 0; return x & (bit << 16) ? (x & bit) !== 0 : usual }
export const isLine = (s: Shape) => s.kind === 20 || (s.kind >= 32 && s.kind <= 40)
/** The words of WordArt. */
export const artText = (s: Shape) => (s.kind >= 136 && s.kind <= 175 && s.more.has(192) ? new TextDecoder('utf-16le').decode(s.more.get(192)).replace(/\0.*$/s, '') : '')
const list = (b: Uint8Array | undefined): number[][] => { if (!b || b.length < 6) return []; const v = new DataView(b.buffer, b.byteOffset, b.byteLength), n = v.getUint16(0, true), c = v.getUint16(4, true), size = c === 0xfff0 ? 4 : c; return Array.from({ length: Math.min(n, size ? Math.floor((b.length - 6) / size) : 0) }, (_, i) => { const o = 6 + i * size; return size === 2 ? [v.getUint16(o, true)] : size < 8 ? [v.getInt16(o, true), v.getInt16(o + 2, true)] : [v.getInt32(o, true), v.getInt32(o + 4, true)] }) }
/** What old programs count, in the names of new ones. Empty ones are writing bent into a shape. */
export const KINDS = ' rect roundRect ellipse diamond triangle rtTriangle parallelogram trapezoid hexagon octagon plus star5 rightArrow rightArrow homePlate cube wedgeRoundRectCallout star16 arc line plaque can donut         straightConnector1 bentConnector2 bentConnector3 bentConnector4 bentConnector5 curvedConnector2 curvedConnector3 curvedConnector4 curvedConnector5 callout1 callout2 callout3 accentCallout1 accentCallout2 accentCallout3 borderCallout1 borderCallout2 borderCallout3 accentBorderCallout1 accentBorderCallout2 accentBorderCallout3 ribbon ribbon2 chevron pentagon noSmoking star8 star16 star32 wedgeRectCallout wedgeRoundRectCallout wedgeEllipseCallout wave foldedCorner leftArrow downArrow upArrow leftRightArrow upDownArrow irregularSeal1 irregularSeal2 lightningBolt heart rect quadArrow leftArrowCallout rightArrowCallout upArrowCallout downArrowCallout leftRightArrowCallout upDownArrowCallout quadArrowCallout bevel leftBracket rightBracket leftBrace rightBrace leftUpArrow bentUpArrow bentArrow star24 stripedRightArrow notchedRightArrow blockArc smileyFace verticalScroll horizontalScroll circularArrow circularArrow uturnArrow curvedRightArrow curvedLeftArrow curvedUpArrow curvedDownArrow cloudCallout ellipseRibbon ellipseRibbon2 flowChartProcess flowChartDecision flowChartInputOutput flowChartPredefinedProcess flowChartInternalStorage flowChartDocument flowChartMultidocument flowChartTerminator flowChartPreparation flowChartManualInput flowChartManualOperation flowChartConnector flowChartPunchedCard flowChartPunchedTape flowChartSummingJunction flowChartOr flowChartCollate flowChartSort flowChartExtract flowChartMerge flowChartOfflineStorage flowChartOnlineStorage flowChartMagneticTape flowChartMagneticDisk flowChartMagneticDrum flowChartDisplay flowChartDelay'.split(' ')
for (const [n, k] of Object.entries({ 176: 'flowChartAlternateProcess', 177: 'flowChartOffpageConnector', 178: 'callout1', 183: 'sun', 184: 'moon', 185: 'bracketPair', 186: 'bracePair', 187: 'star4', 188: 'doubleWave', 189: 'actionButtonBlank', 190: 'actionButtonHome', 191: 'actionButtonHelp', 192: 'actionButtonInformation', 193: 'actionButtonForwardNext', 194: 'actionButtonBackPrevious', 195: 'actionButtonEnd', 196: 'actionButtonBeginning', 197: 'actionButtonReturn', 198: 'actionButtonDocument', 199: 'actionButtonSound', 200: 'actionButtonMovie', 202: 'rect' })) KINDS[Number(n)] = k
/** Points that are worked out: each is an operation on three numbers, which can be results of others or handles of the shape. */
function guides(s: Shape): (n: number) => number {
  const b = s.more.get(342), v = b && b.length > 6 ? new DataView(b.buffer, b.byteOffset, b.byteLength) : null, count = v ? Math.min(v.getUint16(0, true), Math.floor((v.byteLength - 6) / 8)) : 0, had = new Map<number, number>(), turn = Math.PI / (180 * 65536)
  const of = (n: number, deep = 0): number => {
    if (!v || n >= count || deep > 60) return 0; const was = had.get(n); if (was !== undefined) return was
    const o = 6 + n * 8, how = v.getUint16(o, true), [x, y, z] = [0, 1, 2].map((i) => { const q = v.getUint16(o + 2 + i * 2, true); return !(how & (0x2000 << i)) ? v.getInt16(o + 2 + i * 2, true) : q >= 0x400 && q < 0x480 ? of(q - 0x400, deep + 1) : q === 0x140 ? s.props.get(320) ?? 0 : q === 0x141 ? s.props.get(321) ?? 0 : s.props.get(q) ?? (q === 0x142 || q === 0x143 ? 21600 : 0) })
    const r = [() => x + y - z, () => (z ? (x * y) / z : 0), () => (x + y) / 2, () => Math.abs(x), () => Math.min(x, y), () => Math.max(x, y), () => (x > 0 ? y : z), () => Math.hypot(x, y, z), () => Math.atan2(y, x) / turn, () => x * Math.sin(y * turn), () => x * Math.cos(y * turn), () => x * Math.cos(Math.atan2(z, y)), () => x * Math.sin(Math.atan2(z, y)), () => Math.sqrt(Math.max(0, x)), () => x + y * 65536 - z * 65536, () => z * Math.sqrt(Math.max(0, 1 - (x / (y || 1)) ** 2)), () => x * Math.tan(y * turn)][how & 0x1fff]?.() ?? 0
    had.set(n, r); return r
  }
  return of
}
/** How far the handles of a shape are drawn, in the measure of the new kind. `x`, `y` and `z` are those of the old one in parts of its box, `w` and `h` say how wide and high the box is next to its shorter side. */
const from = (usual: number[], f: (a: number, b: number, c: number, w: number, h: number) => (number | null)[]) => ({ usual, f }), same = (a: number) => from([a], (x) => [x]), angle = (a: number) => (((a * 21600) / 65536 / 360) % 1 + 1) % 1 * 216
const inner = (a: number) => from([a], (x) => [(0.5 - x) * 1]), side = (a: number, b: number, far: boolean, up: boolean) => from([a, b], (x, y, _, w, h) => [1 - 2 * y, (far ? 1 - x : x) * (up ? h : w)]), to = (a: number, b: number) => from([a, b], (x, y) => [x - 0.5, y - 0.5])
const HANDLES: Record<number, ReturnType<typeof from>> = {
  2: same(3600), 5: same(10800), 7: from([5400], (x, _, __, w) => [x * w]), 8: from([5400], (x, _, __, w) => [x * w]), 9: from([5400], (x, _, __, w) => [x * w]), 10: same(6326), 11: same(5400), 13: side(16200, 5400, true, false), 15: from([16200], (x, _, __, w) => [(1 - x) * w]), 16: same(5400),
  21: same(3600), 22: from([5400], (x, _, __, ___, h) => [x * h]), 23: same(5400), 34: same(10800), 38: same(10800), 53: from([5400, 2700], (x, y) => [y, 1 - 2 * x]), 54: from([5400, 18900], (x, y) => [1 - y, 1 - 2 * x]), 55: from([16200], (x, _, __, w) => [(1 - x) * w]), 57: same(2700), 58: inner(2538), 59: inner(2700), 60: inner(2700), 92: inner(2700), 187: inner(8100), 61: to(1350, 25920), 62: from([1350, 25920, 3600], (x, y, z) => [x - 0.5, y - 0.5, z]), 63: to(1350, 25920), 106: to(1350, 25920), 64: from([2809, 10800], (x, y) => [x, y - 0.5]), 188: from([1404, 10800], (x, y) => [x, y - 0.5]),
  65: from([18900], (x) => [1 - x]), 66: side(5400, 5400, false, false), 67: side(16200, 5400, true, true), 68: side(5400, 5400, false, true), 69: side(4320, 5400, false, false), 70: from([5400, 4320], (x, y, _, __, h) => [1 - 2 * x, y * h]), 76: from([6480, 8640, 4320], (x, y, z) => [1 - 2 * y, 0.5 - x, z]), 84: same(2700), 85: from([1800], (x, _, __, ___, h) => [x * h]), 86: from([1800], (x, _, __, ___, h) => [x * h]), 87: from([1800, 10800], (x, y, _, __, h) => [x * h, y]), 88: from([1800, 10800], (x, y, _, __, h) => [x * h, y]),
  93: side(16200, 5400, true, false), 94: side(16200, 5400, true, false), 95: from([11796480, 5400], (x, y) => [angle(x), angle(0.5 * (65536 * 360 / 21600) - x), 0.5 - y]), 96: from([17520], (x) => [x - 16515 / 21600]), 97: same(2700), 98: same(2700), 183: same(5400), 184: from([10800], (x, _, __, w) => [x * w]), 185: same(3600), 186: same(1800),
}
/** How far it is turned, in degrees with the clock. What is mirrored once turns the other way there. */
export const turned = (s: Shape) => ((s.props.get(4) ?? 0) / 65536) * (((s.flags >> 6) & 1) !== ((s.flags >> 7) & 1) ? -1 : 1)
/** Mirrored to the side, and upside down. The old trapezoid stands on its short side. */
export const flips = (s: Shape) => `${s.flags & 0x40 ? ' flipH="1"' : ''}${((s.flags & 0x80) !== 0) !== (s.kind === 8) ? ' flipV="1"' : ''}`
/** The outline of a shape, `wide` by `high` of any measure. */
export function geometry(s: Shape, wide = 1, high = 1): string {
  const p = s.props, arc = s.kind === 19, pts = list(s.more.get(325)).length ? list(s.more.get(325)) : arc ? [[-21600, 0], [21600, 43200], [0, 0], [21600, 21600], [-21600, 0], [21600, 43200], [0, 0], [21600, 21600], [0, 21600]] : []
  if (pts.length > 1 && (arc || s.kind === 0 || s.more.has(326))) {
    const l = p.get(320) ?? 0, t = p.get(321) ?? 0, w = (p.get(322) ?? 21600) - l, h = (p.get(323) ?? 21600) - t, g = guides(s), real = (x: number) => (x >>> 16 === 0x8000 ? g(x & 0xffff) : x), P = (k: number) => [real(pts[k]?.[0] ?? 0) - l, real(pts[k]?.[1] ?? 0) - t].map(Math.round)
    const pt = ([x, y]: number[]) => `<a:pt x="${x}" y="${y}"/>`, segs = s.more.has(326) ? list(s.more.get(326)).map((x) => x[0]) : arc ? [0xa504, 0xaa00, 0x8000, 0xa504, 0xab00, 1, 0x6001, 0x8000] : []; let i = 0, out = '', open = false, now = [0, 0], all = '', bare = ''
    const put = (tag: string, l: number[][]) => { out += `<a:${tag}>${l.map(pt).join('')}</a:${tag}>`; now = l[l.length - 1]; open = true }, to = (tag: string, n: number) => { if (i + n <= pts.length) put(tag, Array.from({ length: n }, (_, k) => P(i + k))); i += n }, end = () => { if (out) all += `<a:path w="${Math.max(1, w)}" h="${Math.max(1, h)}"${bare}>${out}</a:path>`; out = bare = ''; open = false }
    if (!segs.length) { to('moveTo', 1); while (i < pts.length) to('lnTo', 1) }
    for (const q of segs) {
      const kind = q >> 13, n = Math.max(1, q & 0x1fff), sub = (q >> 8) & 31
      if (kind === 2) to('moveTo', 1); else if (kind === 3) { if (open) out += '<a:close/>' } else if (kind === 4) end()
      else if (kind < 2) { if (!open) to('moveTo', 1); for (let k = 0; k < n && i < pts.length; k++) to(kind ? 'cubicBezTo' : 'lnTo', kind ? 3 : 1) }
      else if (kind === 5 && sub === 10) bare += ' fill="none"'; else if (kind === 5 && sub === 11) bare += ' stroke="0"'
      else if (kind === 5 && sub >= 3 && sub <= 6) for (let k = 0; k + 4 <= (q & 255) && i + 4 <= pts.length; k += 4, i += 4) { // A part of the round that fills a box, from one direction to another.
        const [x, y] = P(i), [X, Y] = P(i + 1), cx = (x + X) / 2, cy = (y + Y) / 2, rx = Math.abs(X - x) / 2, ry = Math.abs(Y - y) / 2, turn = (c: number[]) => Math.atan2((c[1] - cy) / (ry || 1), (c[0] - cx) / (rx || 1)), a = turn(P(i + 2)), z = turn(P(i + 3)), full = 2 * Math.PI, way = sub > 4 ? (((z - a) % full) + full) % full || full : -((((a - z) % full) + full) % full || full), at = (r: number) => [cx + rx * Math.cos(r), cy + ry * Math.sin(r)].map(Math.round), n = Math.ceil(Math.abs(way) / (Math.PI / 2) - 1e-6), d = way / n, e = (4 / 3) * Math.tan(d / 4)
        put(open && (sub & 1) ? 'lnTo' : 'moveTo', [at(a)]); for (let j = 0; j < n; j++) { const f = a + j * d, v = f + d; put('cubicBezTo', [[cx + rx * (Math.cos(f) - e * Math.sin(f)), cy + ry * (Math.sin(f) + e * Math.cos(f))].map(Math.round), [cx + rx * (Math.cos(v) + e * Math.sin(v)), cy + ry * (Math.sin(v) - e * Math.cos(v))].map(Math.round), at(v)]) }
      } else if (kind === 5 && (sub === 7 || sub === 8)) for (let k = 0; k < (q & 255) && i < pts.length; k++, i++) { const [x, y] = now, [X, Y] = P(i), c = 0.5523; put('cubicBezTo', (sub === 7) === (k % 2 === 0) ? [[x + c * (X - x), y].map(Math.round), [X, Y - c * (Y - y)].map(Math.round), [X, Y]] : [[x, y + c * (Y - y)].map(Math.round), [X - c * (X - x), Y].map(Math.round), [X, Y]]) }
      else if (kind === 5 && sub === 9) for (let k = 0; k + 2 <= (q & 255); k += 2) to('quadBezTo', 2)
    }
    end(); if (all) return `<a:custGeom><a:avLst/><a:gdLst/><a:ahLst/><a:cxnLst/><a:rect l="0" t="0" r="r" b="b"/><a:pathLst>${all}</a:pathLst></a:custGeom>`
  }
  const old = HANDLES[s.kind], low = Math.min(wide, high) || 1, now = old ? [0, 1, 2].map((i) => (p.get(327 + i) ?? old.usual[i] ?? 0) / 21600) : [], adj = old ? old.f(now[0], now[1], now[2], wide / low, high / low).map((x, i, l) => (x === null ? '' : `<a:gd name="adj${l.length > 1 || /^(61|62|63|106)$/.test(String(s.kind)) ? i + 1 : ''}" fmla="val ${Math.round(x * 1e5)}"/>`)).join('') : ''
  return `<a:prstGeom prst="${isLine(s) ? (KINDS[s.kind] ?? 'line') : s.kind === 202 ? 'rect' : KINDS[s.kind] ?? 'rect'}"><a:avLst>${adj}</a:avLst></a:prstGeom>`
}
/** The colors of a shading with more than two, and where each stands. */
const shades = (b: Uint8Array | undefined): [number, number][] => { if (!b || b.length < 6) return []; const v = new DataView(b.buffer, b.byteOffset, b.byteLength); return Array.from({ length: Math.min(v.getUint16(0, true), Math.floor((b.length - 6) / 8)) }, (_, i) => [v.getInt32(6 + i * 8, true), v.getInt32(10 + i * 8, true) / 65536]) }
/** The direction of a shading. Of a shape that lies on its side the old files keep the upright box, and count from there. */
const lie = (s: Shape, way: number) => { const t = ((((s.props.get(4) ?? 0) / 65536) % 360) + 540) % 360 - 180; return Math.abs(t) >= 45 && Math.abs(t) < 135 ? way + 90 * Math.sign(t) : way }
/** Its fill and its line. `ink` turns a number for a color into a color of DrawingML; `picture` gives the tie of a picture. */
export function paint(s: Shape, ink: (n: number) => string, filled: boolean, lined: boolean, picture: (n: number) => string, pattern?: (n: number) => string): string {
  const p = s.props, see = (k: number) => { const a = p.get(k); return a === undefined || a === 65536 ? '' : `<a:alpha val="${Math.round((a / 65536) * 1e5)}"/>` }, color = (n: number | undefined, d: number, clear: number) => { const c = ink(n ?? d), x = see(clear), tag = /^<a:(\w+)/.exec(c)![1]; return !x ? c : c.endsWith(`</a:${tag}>`) ? c.slice(0, -tag.length - 5) + x + `</a:${tag}>` : `${c.slice(0, -2)}>${x}</a:${tag}>` }
  let fill = '<a:noFill/>'
  if (filled && !isLine(s)) {
    const kind = p.get(384) ?? 0, a = color(p.get(385), 0xffffff, 386), b = color(p.get(387), 0xffffff, 388)
    if (kind === 1 && pattern) fill = `<a:pattFill prst="${pattern(p.get(390) ?? 0)}"><a:fgClr>${a}</a:fgClr><a:bgClr>${b}</a:bgClr></a:pattFill>`
    else if (kind >= 4 && kind <= 8) { const turn = -((p.get(395) ?? 0) / 65536), focus = p.get(396) ?? 0, stops = focus === 50 ? [a, b, a] : focus === -50 ? [b, a, b] : focus === 100 || focus === 0 ? [a, b] : [b, a], l = focus === 0 ? [...stops].reverse() : stops, many = shades(s.more.get(407)), gs: [number, string][] = many.length > 1 ? many.map(([c, at]): [number, string] => [Math.round((focus === 0 ? 1 - at : at) * 1e5), ink(c)]).sort((a, b) => a[0] - b[0]) : l.map((c, i) => [Math.round((i / (l.length - 1)) * 1e5), c]); fill = `<a:gradFill rotWithShape="1"><a:gsLst>${gs.map(([at, c]) => `<a:gs pos="${at}">${c}</a:gs>`).join('')}</a:gsLst>${kind === 5 || kind === 6 ? '<a:path path="rect"><a:fillToRect l="50000" t="50000" r="50000" b="50000"/></a:path>' : `<a:lin ang="${Math.round((((lie(s, 90 + turn)) % 360) + 360) % 360) * 60000}" scaled="1"/>`}</a:gradFill>` }
    else { const pic = (kind === 2 || kind === 3) && p.get(390) ? picture(p.get(390)!) : ''; fill = pic ? `<a:blipFill>${`<a:blip r:embed="${pic}"/>`}${kind === 2 ? '<a:tile/>' : '<a:stretch><a:fillRect/></a:stretch>'}</a:blipFill>` : `<a:solidFill>${a}</a:solidFill>` }
  }
  if (!lined) return fill + '<a:ln><a:noFill/></a:ln>'
  const dash = p.get(462) ? `<a:prstDash val="${['solid', 'sysDash', 'sysDot', 'sysDashDot', 'sysDashDotDot', 'dot', 'dash', 'lgDash', 'dashDot', 'lgDashDot', 'lgDashDotDot'][p.get(462)!] ?? 'dash'}"/>` : '', ends = isLine(s) ? ([[464, 'headEnd'], [465, 'tailEnd']] as [number, string][]).map(([k, e]) => { const a = p.get(k); return a ? `<a:${e} type="${['none', 'triangle', 'stealth', 'diamond', 'oval', 'arrow'][a] ?? 'triangle'}"/>` : '' }).join('') : ''
  return `${fill}<a:ln w="${p.get(459) ?? 9525}"><a:solidFill>${color(p.get(448), 0, 449)}</a:solidFill>${dash}${ends}</a:ln>`
}

/** The ending and the type of a picture, by its first bytes. */
export const KIND = (d: Uint8Array): [string, string] => (d[0] === 0x89 ? ['png', 'image/png'] : d[0] === 0xff && d[1] === 0xd8 ? ['jpg', 'image/jpeg'] : d[0] === 0x42 && d[1] === 0x4d ? ['bmp', 'image/bmp'] : d[0] === 0x47 ? ['gif', 'image/gif'] : (d[0] === 0x49 && d[1] === 0x49) || (d[0] === 0x4d && d[1] === 0x4d) ? ['tif', 'image/tiff'] : d[0] === 1 && d[40] === 0x20 ? ['emf', 'image/x-emf'] : isPict(d) ? ['pct', 'image/pict'] : ['wmf', 'image/x-wmf'])
const hex6 = (n: number) => [n & 255, (n >> 8) & 255, (n >> 16) & 255].map((x) => x.toString(16).padStart(2, '0')).join('').toUpperCase()
/** How much lighter, darker or grayer a picture is shown, and which of its colors is not. */
export const light = (p: Map<number, number>) => { const c = p.get(264), b = p.get(265), bw = (p.get(319) ?? 0) & 4; const see = p.get(263); return `${see !== undefined && see >= 0 && see < 0x1000000 ? `<a:clrChange><a:clrFrom><a:srgbClr val="${hex6(see)}"/></a:clrFrom><a:clrTo><a:srgbClr val="${hex6(see)}"><a:alpha val="0"/></a:srgbClr></a:clrTo></a:clrChange>` : ''}${bw ? '<a:grayscl/>' : ''}${c !== undefined || b ? `<a:lum bright="${Math.round(((b ?? 0) / 32768) * 1e5)}" contrast="${Math.round(((c === undefined ? 1 : c >= 65536 ? 2 - 65536 / c : c / 65536) - 1) * 1e5)}"/>` : ''}` }
/** The part of a picture that is shown. */
export const cropped = (p: Map<number, number>) => { const c = ([['l', 258], ['t', 256], ['r', 259], ['b', 257]] as [string, number][]).filter(([, k]) => p.get(k)).map(([k, i]) => ` ${k}="${Math.round((p.get(i)! / 65536) * 1e5)}"`).join(''); return c ? `<a:srcRect${c}/>` : '' }
