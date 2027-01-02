/** Shapes the way Word wrote them before 2010, and Excel still writes for notes and form fields: turned into the newer kind, so one hand draws both. */
import { NS, att, deep, kid, kids } from './ooxml'

export const WPS = 'http://schemas.microsoft.com/office/word/2010/wordprocessingShape'
export const KINDS: Record<number, string> = { 1: 'rect', 2: 'roundRect', 3: 'ellipse', 4: 'diamond', 5: 'triangle', 6: 'rtTriangle', 7: 'parallelogram', 8: 'trapezoid', 9: 'hexagon', 10: 'octagon', 11: 'plus', 12: 'star5', 13: 'rightArrow', 15: 'homePlate', 16: 'cube', 19: 'arc', 20: 'line', 21: 'plaque', 22: 'can', 23: 'donut', 32: 'straightConnector1', 53: 'ribbon', 54: 'ribbon2', 55: 'chevron', 56: 'pentagon', 58: 'star8', 59: 'star16', 60: 'star32', 61: 'wedgeRectCallout', 62: 'wedgeRoundRectCallout', 63: 'wedgeEllipseCallout', 65: 'foldedCorner', 66: 'leftArrow', 67: 'downArrow', 68: 'upArrow', 69: 'leftRightArrow', 70: 'upDownArrow', 71: 'irregularSeal1', 72: 'irregularSeal2', 74: 'heart', 75: 'rect', 84: 'bevel', 85: 'leftBracket', 86: 'rightBracket', 87: 'leftBrace', 88: 'rightBrace', 96: 'smileyFace', 98: 'horizontalScroll', 97: 'verticalScroll', 109: 'flowChartProcess', 110: 'flowChartDecision', 116: 'flowChartTerminator', 107: 'ellipseRibbon', 108: 'ellipseRibbon2', 183: 'sun', 187: 'star4', 188: 'doubleWave', 64: 'wave', 92: 'star24', 184: 'moon', 185: 'bracketPair', 186: 'bracePair', 202: 'rect' }
const NAMES: Record<string, string> = { black: '000000', white: 'FFFFFF', red: 'FF0000', green: '008000', blue: '0000FF', yellow: 'FFFF00', gray: '808080', grey: '808080', silver: 'C0C0C0', maroon: '800000', navy: '000080', olive: '808000', purple: '800080', teal: '008080', aqua: '00FFFF', lime: '00FF00', fuchsia: 'FF00FF', window: 'FFFFFF', windowText: '000000', infoBackground: 'FFFFE1', buttonFace: 'F0F0F0', menu: 'F0F0F0' }
/** `red`, `#fc0`, `#4f81bd [3204]` or `fill darken(118)`, as six digits. */
export function vcolor(s: string | null | undefined, base = '000000'): string | null {
  if (!s) return null
  const t = s.trim().split(' ')[0], m = /^#([0-9a-f]{3}|[0-9a-f]{6})$/i.exec(t)
  if (m) return (m[1].length === 3 ? [...m[1]].map((c) => c + c).join('') : m[1]).toUpperCase()
  const d = /(darken|lighten)\((\d+)\)/.exec(s)
  if (d) { const k = +d[2] / 255; return [0, 2, 4].map((i) => { const v = parseInt(base.slice(i, i + 2), 16); return Math.round(d[1] === 'darken' ? v * k : 255 - (255 - v) * k).toString(16).padStart(2, '0') }).join('').toUpperCase() }
  return NAMES[t] ?? NAMES[t.toLowerCase()] ?? (/^(fill|this)$/.test(t) ? base : null)
}
export const styleOf = (e: Element | null): Record<string, string> => Object.fromEntries((e?.getAttribute('style') ?? '').split(';').map((p) => { const i = p.indexOf(':'); return [p.slice(0, i).trim().toLowerCase(), p.slice(i + 1).trim()] }).filter(([k]) => k))
/** A length in the page's own pixels. */
export function vlen(s: string | null | undefined, d = 0): number { const m = /^(-?[\d.]+)\s*(pt|in|cm|mm|px|pc|em|emu)?/.exec(s ?? ''); return m ? parseFloat(m[1]) * ({ pt: 4 / 3, in: 96, cm: 37.795, mm: 3.7795, pc: 16, em: 16, emu: 1 / 9525 }[m[2] ?? ''] ?? 1) : d }
const frac = (s: string | null, d = 0) => (s === null ? d : s.endsWith('f') ? parseFloat(s) / 65536 : s.endsWith('%') ? parseFloat(s) / 100 : parseFloat(s) || 0)
const no = (s: string | null) => s !== null && /^(f|false|0)$/i.test(s)

function pathXml(v: string, w: number, h: number, adj: number[], eqn: string[]): { xml: string; text: string } {
  const g: number[] = [], one = (t: string): number => {
    if (t[0] === '#') return adj[+t.slice(1)] ?? 0
    if (t[0] === '@') return g[+t.slice(1)] ?? 0
    const named: Record<string, number> = { width: w, height: h, xcenter: w / 2, ycenter: h / 2, pixelWidth: w, pixelHeight: h, pixelLineWidth: 1, emuWidth: w, emuHeight: h }
    return named[t] ?? (parseFloat(t) || 0)
  }
  const deg = (f: number) => ((f / 65536) * Math.PI) / 180
  for (const q of eqn) {
    const [op, ...a] = q.trim().split(/\s+/), [x, y, z] = [0, 1, 2].map((i) => one(a[i] ?? '0'))
    g.push(({ val: () => x, sum: () => x + y - z, prod: () => (x * y) / (z || 1), product: () => (x * y) / (z || 1), mid: () => (x + y) / 2, abs: () => Math.abs(x), min: () => Math.min(x, y), max: () => Math.max(x, y), if: () => (x > 0 ? y : z), mod: () => Math.hypot(x, y, z), atan2: () => (Math.atan2(y, x) * 180 * 65536) / Math.PI, sin: () => x * Math.sin(deg(y)), cos: () => x * Math.cos(deg(y)), tan: () => x * Math.tan(deg(y)), cosatan2: () => x * Math.cos(Math.atan2(z, y)), sinatan2: () => x * Math.sin(Math.atan2(z, y)), sqrt: () => Math.sqrt(Math.max(0, x)), sumangle: () => x + y * 65536 - z * 65536, ellipse: () => z * Math.sqrt(Math.max(0, 1 - (x / (y || 1)) ** 2)) } as Record<string, () => number>)[op]?.() ?? 0)
  }
  // Numbers may be left out between commas, and then they are nought.
  const parts: { c: string; n: number[] }[] = []
  for (const m of v.matchAll(/(nf|ns|ae|al|at|ar|wa|wr|qx|qy|qb|ha|hb|hc|hd|he|hf|hg|hh|hi|[mlcxetrv])([^a-zA-Z]*)/g)) {
    const s = m[2].trim().replace(/([\d#@])\s*@/g, '$1,@').replace(/([\d])\s*#/g, '$1,#').replace(/\s+/g, ',').replace(/(\d)-/g, '$1,-').replace(/@(\d+)-/g, '@$1,-')
    parts.push({ c: m[1], n: s ? s.split(',').map((t) => (t ? one(t) : 0)) : [] })
  }
  let out = '', now = '', X = 0, Y = 0, fill = true, line = true
  const P = (x: number, y: number) => `<a:pt x="${Math.round(x * 100)}" y="${Math.round(y * 100)}"/>`
  const to = (x: number, y: number, how = 'lnTo') => { now += `<a:${how}>${P(x, y)}</a:${how}>`; X = x; Y = y }
  const cub = (a: number[]) => { now += `<a:cubicBezTo>${P(a[0], a[1])}${P(a[2], a[3])}${P(a[4], a[5])}</a:cubicBezTo>`; X = a[4]; Y = a[5] }
  const end = () => { if (now) out += `<a:path w="${Math.round(w * 100)}" h="${Math.round(h * 100)}"${fill ? '' : ' fill="none"'}${line ? '' : ' stroke="0"'}>${now}</a:path>`; now = ''; fill = line = true }
  const arc = (l: number, t: number, r: number, b: number, a: number, z: number, move: boolean) => { const cx = (l + r) / 2, cy = (t + b) / 2, n = Math.max(6, Math.ceil(Math.abs(z - a) / 0.12)); for (let i = 0; i <= n; i++) { const q = a + ((z - a) * i) / n; to(cx + ((r - l) / 2) * Math.cos(q), cy + ((b - t) / 2) * Math.sin(q), !i && (move || !now) ? 'moveTo' : 'lnTo') } }
  for (const { c, n } of parts) {
    if (c === 'm') to(n[0] ?? 0, n[1] ?? 0, 'moveTo')
    else if (c === 't') to(X + (n[0] ?? 0), Y + (n[1] ?? 0), 'moveTo')
    else if (c === 'l') for (let i = 0; i < n.length; i += 2) to(n[i], n[i + 1] ?? 0)
    else if (c === 'r') for (let i = 0; i < n.length; i += 2) to(X + n[i], Y + (n[i + 1] ?? 0))
    else if (c === 'c') for (let i = 0; i + 5 < n.length + 5 && i < n.length; i += 6) cub([0, 1, 2, 3, 4, 5].map((k) => n[i + k] ?? 0))
    else if (c === 'v') for (let i = 0; i < n.length; i += 6) { const x = X, y = Y; cub([0, 1, 2, 3, 4, 5].map((k) => (n[i + k] ?? 0) + (k % 2 ? y : x))) }
    else if (c === 'qx' || c === 'qy') { let flat = c === 'qx'; for (let i = 0; i < n.length; i += 2) { const x = n[i], y = n[i + 1] ?? 0, k = 0.5523; cub(flat ? [X + (x - X) * k, Y, x, y - (y - Y) * k, x, y] : [X, Y + (y - Y) * k, x - (x - X) * k, y, x, y]); flat = !flat } }
    else if (c === 'qb') { for (let i = 0; i + 1 < n.length; i += 2) to(n[i], n[i + 1]) }
    else if (c === 'x') now += '<a:close/>'
    else if (c === 'e') end()
    else if (c === 'nf') fill = false; else if (c === 'ns') line = false
    else if (c === 'ae' || c === 'al') for (let i = 0; i + 5 < n.length; i += 6) { const a = -deg(n[i + 4]), s = -deg(n[i + 5]); arc(n[i] - n[i + 2], n[i + 1] - n[i + 3], n[i] + n[i + 2], n[i + 1] + n[i + 3], a, a + s, c === 'al') }
    else if (/^(at|ar|wa|wr)$/.test(c)) for (let i = 0; i + 7 < n.length; i += 8) {
      const [l, t, r, b, x1, y1, x2, y2] = n.slice(i, i + 8), cx = (l + r) / 2, cy = (t + b) / 2, rx = (r - l) / 2 || 1, ry = (b - t) / 2 || 1, a = Math.atan2((y1 - cy) / ry, (x1 - cx) / rx); let z = Math.atan2((y2 - cy) / ry, (x2 - cx) / rx)
      if (c[0] === 'w') { if (z <= a) z += 2 * Math.PI } else if (z >= a) z -= 2 * Math.PI
      arc(l, t, r, b, a, z, c[1] === 'r')
    }
  }
  end()
  return { xml: `<a:custGeom><a:avLst/><a:pathLst>${out}</a:pathLst></a:custGeom>`, text: '' }
}

export interface Old { el: Element; x: number; y: number; w: number; h: number; rot: number; fx: boolean; fy: boolean; kind: 'shape' | 'picture' | 'line' | 'group'; kids?: Old[]; inner?: { x: number; y: number; w: number; h: number }; style: Record<string, string>; /** Words drawn as large as the shape. */ art?: { text: string; css: string }; box?: Element | null }
const SHAPES = /^(shape|rect|roundrect|oval|line|polyline|arc|curve|image|group|diagram)$/
export const shapesIn = (e: Element | null): Element[] => kids(e).filter((k) => SHAPES.test(k.localName))

/** One old shape as a new one. `types` finds the kinds that shapes refer to. */
export function modern(e: Element, types: (id: string) => Element | null, inGroup = false): Old {
  const st = styleOf(e), t = types((e.getAttribute('type') ?? '').replace('#', '')), a = (k: string) => att(e, k) ?? att(t, k), pair = (s: string | null, d: number) => { const p = (s ?? '').split(','); return [p[0] ? vlen(p[0]) : d, p[1] ? vlen(p[1]) : d] }
  let x = inGroup ? vlen(st.left) : vlen(st['margin-left'] ?? st.left), y = inGroup ? vlen(st.top) : vlen(st['margin-top'] ?? st.top), w = vlen(st.width), h = vlen(st.height), fx = /x/.test(st.flip ?? ''), fy = /y/.test(st.flip ?? '')
  const raw = st.rotation ?? '', rot = raw.endsWith('fd') ? parseFloat(raw) / 65536 : parseFloat(raw) || 0
  if (e.localName === 'group') {
    const o = pair(e.getAttribute('coordorigin'), 0), z = pair(e.getAttribute('coordsize'), 1000)
    return { el: e, x, y, w, h, rot, fx, fy, kind: 'group', inner: { x: o[0], y: o[1], w: z[0], h: z[1] }, kids: shapesIn(e).map((k) => modern(k, types, true)), style: st }
  }
  const spt = +(att(t, 'spt') ?? /t(\d+)$/.exec(e.getAttribute('type') ?? '')?.[1] ?? 0), n = (k: string) => kid(e, k) ?? kid(t, k), img = n('imagedata'), picture = !!(img && (att(img, 'id') || att(img, 'relid') || att(img, 'pict')))
  let geom: string, line = e.localName === 'line' || spt === 20 || spt === 32
  if (e.localName === 'line') { const p = pair(e.getAttribute('from'), 0), q = pair(e.getAttribute('to'), 0); x += Math.min(p[0], q[0]); y += Math.min(p[1], q[1]); w = Math.abs(q[0] - p[0]); h = Math.abs(q[1] - p[1]); fx = q[0] < p[0]; fy = q[1] < p[1] }
  const [cw, ch] = pair(a('coordsize'), 1000), v = e.getAttribute('path') ?? (spt && KINDS[spt] && !e.getAttribute('adj') && !/^(53|54|107|108)$/.test(String(spt)) ? null : att(t, 'path')), own = (e.getAttribute('adj') ?? '').split(','), base0 = (t?.getAttribute('adj') ?? '').split(','), adj = Array.from({ length: Math.max(own.length, base0.length) }, (_, i) => parseFloat(own[i]?.trim() || base0[i]) || 0)
  if (line) geom = '<a:prstGeom prst="line"><a:avLst/></a:prstGeom>'
  else if (e.localName === 'oval') geom = '<a:prstGeom prst="ellipse"><a:avLst/></a:prstGeom>'
  else if (e.localName === 'roundrect') geom = `<a:prstGeom prst="roundRect"><a:avLst><a:gd name="adj" fmla="val ${Math.round(frac(e.getAttribute('arcsize'), 0.2) * 1e5)}"/></a:avLst></a:prstGeom>`
  else if (e.localName === 'polyline') {
    const p = (e.getAttribute('points') ?? '').trim().split(/[\s,]+/).map((s) => vlen(s)), xs = p.filter((_, i) => !(i % 2)), ys = p.filter((_, i) => i % 2), x0 = Math.min(...xs), y0 = Math.min(...ys); w = Math.max(...xs) - x0; h = Math.max(...ys) - y0; x += x0; y += y0
    geom = pathXml(`m${p.slice(0, 2).map((q, i) => q - (i ? y0 : x0)).join(',')}l${p.slice(2).map((q, i) => q - (i % 2 ? y0 : x0)).join(',')}${no(e.getAttribute('filled')) ? '' : ''}e`, w, h, [], []).xml
  } else if (v) geom = pathXml(v, cw, ch, adj, deep(e.getAttribute('path') ? kid(e, 'formulas') : kid(t, 'formulas'), 'f').map((f) => f.getAttribute('eqn') ?? '')).xml
  else geom = `<a:prstGeom prst="${KINDS[spt] ?? 'rect'}"><a:avLst/></a:prstGeom>`

  const f = n('fill'), s = n('stroke'), base = vcolor(att(f, 'color') ?? a('fillcolor')) ?? 'FFFFFF', off = no(att(f, 'on') ?? a('filled')) || (spt === 75 && a('filled') === null), alpha = frac(att(f, 'opacity'), 1)
  const solid = (c: string, o = 1) => `<a:srgbClr val="${c}">${o < 1 ? `<a:alpha val="${Math.round(o * 1e5)}"/>` : ''}</a:srgbClr>`, kind = att(f, 'type') ?? 'solid'
  let fill = off || line ? '<a:noFill/>' : `<a:solidFill>${solid(base, alpha)}</a:solidFill>`
  if (!off && f && /gradient/i.test(kind)) {
    const two = vcolor(att(f, 'color2'), base) ?? 'FFFFFF', focus = parseFloat(att(f, 'focus') ?? '0') / 100, ang = (((90 - (parseFloat(att(f, 'angle') ?? '0') || 0)) % 360) + 360) % 360, A = solid(base, alpha), B = solid(two, frac(att(f, 'opacity2'), alpha))
    const gs = (p: number, c: string) => `<a:gs pos="${Math.round(p * 1e5)}">${c}</a:gs>`, m = Math.abs(focus), list = !focus ? gs(0, B) + gs(1, A) : m === 1 ? gs(0, A) + gs(1, B) : focus > 0 ? gs(0, B) + gs(m, A) + gs(1, B) : gs(0, A) + gs(1 - m, B) + gs(1, A)
    fill = `<a:gradFill><a:gsLst>${list}</a:gsLst>${/radial/i.test(kind) ? '<a:path path="rect"><a:fillToRect l="50000" t="50000" r="50000" b="50000"/></a:path>' : `<a:lin ang="${Math.round(ang * 6e4)}" scaled="0"/>`}</a:gradFill>`
  } else if (!off && f && /^(frame|tile|pattern)$/i.test(kind) && (att(f, 'id') || att(f, 'relid'))) fill = `<a:blipFill><a:blip r:embed="${att(f, 'id') ?? att(f, 'relid')}"/>${/frame/i.test(kind) ? '<a:stretch><a:fillRect/></a:stretch>' : '<a:tile/>'}</a:blipFill>`
  const bare = no(att(s, 'on') ?? a('stroked')) || (spt === 75 && a('stroked') === null), dash = ({ '1 1': 'sysDot', shortdot: 'sysDot', dot: 'dot', dash: 'dash', shortdash: 'sysDash', '3 1': 'sysDash', longdash: 'lgDash', dashdot: 'dashDot', shortdashdot: 'sysDashDot', longdashdot: 'lgDashDot', longdashdotdot: 'lgDashDotDot', shortdashdotdot: 'sysDashDotDot' } as Record<string, string>)[(att(s, 'dashstyle') ?? '').toLowerCase()]
  const head = (k: string, q: string) => { const v2 = att(s, q); return v2 && v2 !== 'none' ? `<a:${k} type="${{ block: 'triangle', classic: 'stealth', open: 'arrow', oval: 'oval', diamond: 'diamond' }[v2] ?? 'triangle'}"/>` : '' }
  const wide = att(s, 'weight') ?? a('strokeweight'), ln = bare ? '<a:ln><a:noFill/></a:ln>' : `<a:ln w="${Math.round((wide ? (/[a-z]/i.test(wide) ? vlen(wide) : vlen(wide) || 1) : 1) * 9525)}"><a:solidFill>${solid(vcolor(att(s, 'color') ?? a('strokecolor'), base) ?? '000000', frac(att(s, 'opacity'), 1))}</a:solidFill>${dash ? `<a:prstDash val="${dash}"/>` : ''}${head('headEnd', 'startarrow')}${head('tailEnd', 'endarrow')}</a:ln>`
  const box = n('textbox'), bs = styleOf(box), ins = (box?.getAttribute('inset') ?? '').split(',').map((q, i) => (q.trim() ? vlen(q.trim()) : i % 2 ? 4.8 : 9.6)); while (ins.length < 4) ins.push(ins.length % 2 ? 4.8 : 9.6)
  const vert = /vertical/.test(bs['layout-flow'] ?? st['layout-flow'] ?? '') ? (/bottom-to-top/.test(bs['mso-layout-flow-alt'] ?? '') ? 'vert270' : 'vert') : 'horz', anchor = { middle: 'ctr', 'middle-center': 'ctr', bottom: 'b', 'bottom-center': 'b' }[st['v-text-anchor'] ?? ''] ?? 't'
  const tp = kid(e, 'textpath'), art = tp && !no(tp.getAttribute('on')) && tp.getAttribute('string') !== null ? { text: tp.getAttribute('string')!, css: tp.getAttribute('style') ?? '' } : undefined
  const crop = img ? (['cropleft', 'croptop', 'cropright', 'cropbottom'].map((k) => Math.round(frac(att(img, k)) * 1e5)) as number[]) : []
  const xml = picture ? `<w:x xmlns:w="${WPS}" xmlns:a="${NS.a}" xmlns:r="${NS.r}"><pic><blipFill><a:blip r:embed="${att(img, 'id') ?? att(img, 'relid') ?? att(img, 'pict')}"/><a:srcRect l="${crop[0]}" t="${crop[1]}" r="${crop[2]}" b="${crop[3]}"/><a:stretch><a:fillRect/></a:stretch></blipFill><spPr>${geom}${ln}</spPr></pic></w:x>`
    : `<w:x xmlns:w="${WPS}" xmlns:a="${NS.a}" xmlns:r="${NS.r}"><w:wsp><w:cNvSpPr/><w:spPr>${geom}${art ? '<a:noFill/><a:ln><a:noFill/></a:ln>' : fill + ln}</w:spPr><w:bodyPr lIns="${Math.round(ins[0] * 9525)}" tIns="${Math.round(ins[1] * 9525)}" rIns="${Math.round(ins[2] * 9525)}" bIns="${Math.round(ins[3] * 9525)}" vert="${vert}" anchor="${anchor}"/></w:wsp></w:x>`
  const el = new DOMParser().parseFromString(xml, 'application/xml').documentElement.firstElementChild!
  if (art) { const c = off ? 'none' : '#' + base; art.css += `;fill:${c};stroke:${bare ? 'none' : '#' + (vcolor(att(s, 'color') ?? a('strokecolor'), base) ?? '000000')};stroke-width:${wide ? vlen(wide) : 1}` }
  return { el, x, y, w, h, rot, fx, fy, kind: picture ? 'picture' : line ? 'line' : 'shape', style: st, art, box }
}
/** Words stretched over the whole shape, as old WordArt is. */
export function artSvg(art: { text: string; css: string }, w: number, h: number): string {
  const s = Object.fromEntries(art.css.split(';').map((p) => { const i = p.indexOf(':'); return [p.slice(0, i).trim(), p.slice(i + 1).trim()] })), font = (s['font-family'] ?? 'Arial').replace(/&quot;|"/g, ''), lines = art.text.replace(/\r/g, '').split('\n'), c = document.createElement('canvas').getContext('2d')!
  const bold = /bold/.test(s['font-weight'] ?? ''), it = /italic/.test(s['font-style'] ?? ''); c.font = `${it ? 'italic ' : ''}${bold ? 'bold ' : ''}100px "${font}", sans-serif`
  const m = lines.map((l) => c.measureText(l || ' ')), W = Math.max(...m.map((q) => q.width), 1), up = m[0].actualBoundingBoxAscent || 72, down = Math.max(m.at(-1)!.actualBoundingBoxDescent, 2), H = up + down + (lines.length - 1) * 115, e = (t: string) => t.replace(/&/g, '&amp;').replace(/</g, '&lt;')
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="0 0 ${W} ${H}" preserveAspectRatio="none" style="position:absolute;left:0;top:0;overflow:visible"><g font-family="${e(font).replace(/"/g, '')}, sans-serif" font-size="100"${bold ? ' font-weight="bold"' : ''}${it ? ' font-style="italic"' : ''} text-anchor="middle" fill="${s.fill}" stroke="${s.stroke}" stroke-width="${s['stroke-width']}" vector-effect="non-scaling-stroke">${lines.map((l, i) => `<text x="${W / 2}" y="${up + i * 115}" vector-effect="non-scaling-stroke">${e(l)}</text>`).join('')}</g></svg>`
}
