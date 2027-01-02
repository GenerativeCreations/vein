/** More light is added, not multiplied, and what goes over white stays white: as one contrast and one brightness that say the same. */
const toned = (b: number, c: number) => { const slope = 1 + c, m = 1 + 2 * b; return m > 0.01 ? `contrast(${slope / m}) brightness(${m})` : 'brightness(0)' }
/** Colors, fills, lines and shadows the way Office files describe them, turned into pictures a browser can draw. */
import { att, deep, kid, kids, NS } from './ooxml'
import { type Form, type Line } from './shapes'

/** One pixel in the unit of the files. */
export const EMU = 9525
export interface Theme { colors: Record<string, string>; major: string; minor: string; fills: Element[]; lines: Element[]; effects: Element[]; backs: Element[] }
/** What a color means here: the theme, how names map to it, and the color a style is filled in with. */
export interface Tones { theme: Theme; map: Record<string, string>; own?: Element | null }
export interface Tone { c: string; a: number }

export function readTheme(d: Document | null): Theme {
  const r = d?.documentElement, colors: Record<string, string> = { dk1: '000000', lt1: 'FFFFFF', dk2: '44546A', lt2: 'E7E6E6', accent1: '4472C4', accent2: 'ED7D31', accent3: 'A5A5A5', accent4: 'FFC000', accent5: '5B9BD5', accent6: '70AD47', hlink: '0563C1', folHlink: '954F72' }
  for (const e of kids(deep(r, 'clrScheme')[0])) { const v = att(e.firstElementChild, 'lastClr') ?? att(e.firstElementChild, 'val'); if (v) colors[e.localName] = v.toUpperCase() }
  const f = deep(r, 'fmtScheme')[0], font = (n: string) => att(kid(deep(r, n)[0], 'latin'), 'typeface') || 'Calibri'
  return { colors, major: font('majorFont'), minor: font('minorFont'), fills: kids(kid(f, 'fillStyleLst')), lines: kids(kid(f, 'lnStyleLst')), effects: kids(kid(f, 'effectStyleLst')), backs: kids(kid(f, 'bgFillStyleLst')) }
}

const NAMED: Record<string, string> = { black: '000000', white: 'FFFFFF', red: 'FF0000', green: '008000', blue: '0000FF', yellow: 'FFFF00', gray: '808080', orange: 'FFA500', purple: '800080', cyan: '00FFFF', magenta: 'FF00FF', ltGray: 'D3D3D3', dkGray: 'A9A9A9', navy: '000080', teal: '008080', maroon: '800000', olive: '808000', silver: 'C0C0C0', lime: '00FF00', pink: 'FFC0CB', brown: 'A52A2A', gold: 'FFD700' }
const lin = (v: number) => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4), gam = (v: number) => (v <= 0.0031308 ? v * 12.92 : 1.055 * v ** (1 / 2.4) - 0.055), one = (v: number) => Math.min(1, Math.max(0, v))
const COLOR = /^(srgbClr|schemeClr|sysClr|prstClr|scrgbClr|hslClr)$/
export const colorIn = (e: Element | null | undefined) => kids(e).find((k) => COLOR.test(k.localName)) ?? null

export function toneOf(e: Element | null | undefined, t: Tones): Tone | null {
  if (!e) return null
  if (!COLOR.test(e.localName)) return toneOf(colorIn(e), t)
  const v = att(e, 'val') ?? '', pct = (s: string | null) => (s === null ? 0 : /%$/.test(s) ? parseFloat(s) / 100 : +s / 1e5)
  let hex = '000000', a = 1
  if (e.localName === 'srgbClr') hex = v; else if (e.localName === 'sysClr') hex = att(e, 'lastClr') ?? (v === 'window' ? 'FFFFFF' : '000000'); else if (e.localName === 'prstClr') hex = NAMED[v] ?? prst(v)
  else if (e.localName === 'schemeClr') { if (v === 'phClr') { const o = toneOf(t.own ?? null, { ...t, own: null }); if (!o) return null; hex = o.c.slice(1); a = o.a } else hex = t.theme.colors[t.map[v] ?? v] ?? '000000' }
  let [r, g, b] = [0, 2, 4].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255 || 0)
  if (e.localName === 'scrgbClr') [r, g, b] = ['r', 'g', 'b'].map((k) => gam(pct(att(e, k))))
  if (e.localName === 'hslClr') [r, g, b] = rgb(+(att(e, 'hue') ?? 0) / 216e5, pct(att(e, 'sat')), pct(att(e, 'lum')))
  const old = !!kid(e, 'gamma') && !!kid(e, 'invGamma') // Colors from before 2007 are shaded as the screen counts light.
  for (const m of kids(e)) {
    const n = pct(att(m, 'val')), k = m.localName
    if (k === 'alpha') a = n; else if (k === 'alphaMod') a *= n; else if (k === 'alphaOff') a += n
    else if (k === 'tint') [r, g, b] = [r, g, b].map((x) => (old ? 1 - (1 - x) * n : gam(1 - (1 - lin(x)) * n))); else if (k === 'shade') [r, g, b] = [r, g, b].map((x) => (old ? x * n : gam(lin(x) * n)))
    else if (k === 'inv') [r, g, b] = [r, g, b].map((x) => gam(1 - lin(x))); else if (k === 'gray') r = g = b = 0.2126 * r + 0.7152 * g + 0.0722 * b
    else { const q = /^(hue|sat|lum)(Mod|Off)?$/.exec(k); if (q) { const x = hsl(r, g, b), i = { hue: 0, sat: 1, lum: 2 }[q[1] as 'hue']!, z = i ? n : q[2] === 'Mod' ? n : +(att(m, 'val') ?? 0) / 216e5; x[i] = q[2] === 'Mod' ? x[i] * z : q[2] === 'Off' ? x[i] + z : z; [r, g, b] = rgb(((x[0] % 1) + 1) % 1, one(x[1]), one(x[2])) } }
  }
  return { c: '#' + [r, g, b].map((x) => Math.round(one(x) * 255).toString(16).padStart(2, '0')).join(''), a: one(a) }
}
/** The browser knows the other names (`dkBlue` is `darkblue` there). */
function prst(v: string) { const c = document.createElement('canvas').getContext('2d')!; c.fillStyle = v.toLowerCase().replace(/^dk/, 'dark').replace(/^lt/, 'light').replace(/^med/, 'medium'); return String(c.fillStyle).slice(1) }
function hsl(r: number, g: number, b: number): [number, number, number] {
  const M = Math.max(r, g, b), m = Math.min(r, g, b), l = (M + m) / 2, d = M - m
  if (!d) return [0, 0, l]
  return [(M === r ? (g - b) / d + (g < b ? 6 : 0) : M === g ? (b - r) / d + 2 : (r - g) / d + 4) / 6, l > 0.5 ? d / (2 - M - m) : d / (M + m), l]
}
function rgb(h: number, s: number, l: number): number[] {
  const q = l < 0.5 ? l * (1 + s) : l + s - l * s, p = 2 * l - q, f = (t: number) => { t = ((t % 1) + 1) % 1; return t < 1 / 6 ? p + (q - p) * 6 * t : t < 0.5 ? q : t < 2 / 3 ? p + (q - p) * (2 / 3 - t) * 6 : p }
  return s ? [f(h + 1 / 3), f(h), f(h - 1 / 3)] : [l, l, l]
}
export const css = (t: Tone | null, none = 'none') => (!t ? none : t.a >= 0.999 ? t.c : `rgba(${[1, 3, 5].map((i) => parseInt(t.c.slice(i, i + 2), 16)).join(',')},${+t.a.toFixed(3)})`)

// ---- filling

/** A picture by its relation id, as an address the browser can show, or nothing when it cannot. */
export type Pics = (id: string) => string | null
/** How large pictures are in the pixels of a page, by their address: a picture that is repeated keeps its own size. */
export const natural = new Map<string, [number, number]>()
export function measure(url: string, b: Uint8Array) {
  const v = new DataView(b.buffer, b.byteOffset, b.byteLength), put = (w: number, h: number, dpi: number) => { if (w && h) natural.set(url, [(w * 96) / dpi, (h * 96) / dpi]) }
  try {
    if (v.getUint32(0) === 0x89504e47) {
      let dpi = 96; for (let i = 8; i < b.length - 12; i += 12 + v.getUint32(i)) { const t = v.getUint32(i + 4); if (t === 0x70485973 && b[i + 16] === 1) dpi = v.getUint32(i + 8) * 0.0254; if (t === 0x49444154) break }
      put(v.getUint32(16), v.getUint32(20), dpi > 10 ? dpi : 96)
    } else if (v.getUint16(0) === 0xffd8) {
      let dpi = 96; for (let i = 2; i < b.length - 9; i += 2 + v.getUint16(i + 2)) {
        const m = b[i + 1]; if (b[i] !== 0xff) break
        if (m === 0xe0 && b[i + 4] === 0x4a && b[i + 11]) { const d = v.getUint16(i + 12) * (b[i + 11] === 2 ? 2.54 : 1); if (d > 10) dpi = d }
        if (m >= 0xc0 && m <= 0xcf && ![0xc4, 0xc8, 0xcc].includes(m)) { put(v.getUint16(i + 7), v.getUint16(i + 5), dpi); break }
      }
    } else if (v.getUint32(0) === 0x47494638) put(v.getUint16(6, true), v.getUint16(8, true), 96)
    else if (v.getUint16(0) === 0x424d) put(v.getInt32(18, true), Math.abs(v.getInt32(22, true)), 96)
  } catch { /* A picture too short to say so is taken to be of a common size. */ }
}
export interface Paint { fill: string; defs: string; /** Drawn inside the outline: a picture. */ image?: string }
let ids = 0
const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;')
export const FILLS = 'noFill solidFill gradFill blipFill pattFill grpFill'.split(' ')
export const fillIn = (e: Element | null | undefined) => kids(e).find((k) => FILLS.includes(k.localName)) ?? null

export function stops(e: Element, t: Tones): { at: number; tone: Tone }[] {
  return kids(kid(e, 'gsLst')).map((g) => ({ at: +(att(g, 'pos') ?? 0) / 1e5, tone: toneOf(colorIn(g), t) ?? { c: '#000000', a: 1 } })).sort((a, b) => a.at - b.at)
}
/** The two colors a picture is painted in instead of its own, for dark and light. */
export const duoIn = (blip: Element | null, t: Tones): [string, string] | null => { const c = kids(kid(blip, 'duotone')).map((k) => toneOf(k, t)?.c ?? '#000000'); return c.length === 2 ? [c[0], c[1]] : null }
export function paint(e: Element | null, w: number, h: number, t: Tones, pics: Pics): Paint {
  const none = { fill: 'none', defs: '' }
  if (!e || e.localName === 'noFill' || e.localName === 'grpFill') return none
  if (e.localName === 'solidFill') return { fill: css(toneOf(colorIn(e), t)), defs: '' }
  const id = 'f' + ++ids
  if (e.localName === 'gradFill') {
    const st = stops(e, t), s = (l: typeof st) => l.map((g) => `<stop offset="${g.at}" stop-color="${g.tone.c}" stop-opacity="${g.tone.a}"/>`).join(''), path = kid(e, 'path')
    if (!st.length) return none
    if (path) {
      const f = kid(path, 'fillToRect'), n = (k: string) => +(att(f, k) ?? 0) / 1e5, cx = ((n('l') + 1 - n('r')) / 2) * w, cy = ((n('t') + 1 - n('b')) / 2) * h, r = att(path, 'path') === 'circle' ? Math.hypot(Math.max(cx, w - cx), Math.max(cy, h - cy)) : Math.max(cx, w - cx)
      const k = att(path, 'path') === 'circle' ? 1 : Math.max(cy, h - cy) / (r || 1)
      return { fill: `url(#${id})`, defs: `<radialGradient id="${id}" gradientUnits="userSpaceOnUse" cx="0" cy="0" r="${r}" gradientTransform="translate(${cx} ${cy}) scale(1 ${k})">${s(st)}</radialGradient>` }
    }
    const l = kid(e, 'lin'); let g = ((+(att(l, 'ang') ?? 0) / 6e4) * Math.PI) / 180
    if (att(l, 'scaled') === '1') g = Math.atan2(Math.sin(g) * h, Math.cos(g) * w)
    const L = (Math.abs(w * Math.cos(g)) + Math.abs(h * Math.sin(g))) / 2, x = Math.cos(g) * L, y = Math.sin(g) * L
    return { fill: `url(#${id})`, defs: `<linearGradient id="${id}" gradientUnits="userSpaceOnUse" x1="${w / 2 - x}" y1="${h / 2 - y}" x2="${w / 2 + x}" y2="${h / 2 + y}">${s(st)}</linearGradient>` }
  }
  if (e.localName === 'pattFill') {
    const fg = toneOf(kid(e, 'fgClr'), t) ?? { c: '#000000', a: 1 }, bg = toneOf(kid(e, 'bgClr'), t) ?? { c: '#ffffff', a: 1 }, p = att(e, 'prst') ?? 'pct50', part = /^pct(\d+)/.exec(p)
    if (part) { const k = +part[1] / 100, n = 1 / Math.max(k, 0.02), q = Math.max(1.5, Math.sqrt(n) * 1.1); return { fill: `url(#${id})`, defs: `<pattern id="${id}" width="${q}" height="${q}" patternUnits="userSpaceOnUse"><rect width="${q}" height="${q}" fill="${css(bg)}"/><rect width="${q * Math.sqrt(k)}" height="${q * Math.sqrt(k)}" fill="${css(fg)}"/></pattern>` } }
    const wide = /^wd|^dk|lg/i.test(p), d = wide ? 10 : 6, sw = wide ? 3 : 1, lines = /cross|grid|check|diamond|trellis|weave|shingle|sphere|plaid/i.test(p) ? (/diag|diamond|trellis|weave|shingle/i.test(p) ? `M0 0L${d} ${d}M${d} 0L0 ${d}` : `M0 ${d / 2}H${d}M${d / 2} 0V${d}`) : /upDiag/i.test(p) ? `M-1 1L1 -1M0 ${d}L${d} 0M${d - 1} ${d + 1}L${d + 1} ${d - 1}` : /dnDiag|diag/i.test(p) ? `M${d - 1} -1L${d + 1} 1M0 0L${d} ${d}M-1 ${d - 1}L1 ${d + 1}` : /vert/i.test(p) ? `M${d / 2} 0V${d}` : `M0 ${d / 2}H${d}`
    return { fill: `url(#${id})`, defs: `<pattern id="${id}" width="${d}" height="${d}" patternUnits="userSpaceOnUse"><rect width="${d}" height="${d}" fill="${css(bg)}"/><path d="${lines}" stroke="${css(fg)}" stroke-width="${sw}"/></pattern>` }
  }
  // A picture, stretched over the shape or repeated in it.
  const blip = kid(e, 'blip'), svg = deep(blip, 'svgBlip')[0], src = (svg && pics(att(svg, 'embed') ?? '')) || pics(att(blip, 'embed') ?? att(blip, 'link') ?? '')
  if (!src) return { fill: '#e9ebf0', defs: '' }
  const al = kid(blip, 'alphaModFix'), a = al ? +(att(al, 'amt') ?? 1e5) / 1e5 : 1, c = kid(e, 'srcRect'), k = (q: Element | null, n: string) => +(att(q, n) ?? 0) / 1e5, tile = kid(e, 'tile')
  const lum = kid(blip, 'lum'), look = [kid(blip, 'grayscl') && 'grayscale(1)', lum && toned(k(lum, 'bright'), k(lum, 'contrast'))].filter(Boolean).join(' ')
  const two = duoIn(blip, t), ink = two && (['R', 'G', 'B'] as const).map((n, i) => `<feFunc${n} type="table" tableValues="${two.map((q) => (parseInt(q.slice(1 + i * 2, 3 + i * 2), 16) / 255).toFixed(3)).join(' ')}"/>`).join(''), dye = ink ? `<filter id="${id}d" x="0" y="0" width="1" height="1" color-interpolation-filters="sRGB"><feColorMatrix values=".2126 .7152 .0722 0 0 .2126 .7152 .0722 0 0 .2126 .7152 .0722 0 0 0 0 0 1 0"/><feComponentTransfer>${ink}</feComponentTransfer></filter>` : ''
  // One color of it can be see-through: where all three parts of a dot are the ones of that color.
  const cc = kid(blip, 'clrChange'), gone = cc && toneOf(kid(cc, 'clrFrom'), t), hole = gone && /^#[0-9a-f]{6}$/i.test(gone.c) && (toneOf(kid(cc, 'clrTo'), t)?.a ?? 1) === 0 ? `<filter id="${id}h" x="0" y="0" width="1" height="1" color-interpolation-filters="sRGB"><feComponentTransfer>${['R', 'G', 'B'].map((n, i) => `<feFunc${n} type="discrete" tableValues="${Array.from({ length: 256 }, (_, v) => +(v === parseInt(gone.c.slice(1 + i * 2, 3 + i * 2), 16))).join(' ')}"/>`).join('')}</feComponentTransfer><feColorMatrix values="0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 -1 -1 -1 0 3" result="m"/><feComposite in="SourceGraphic" in2="m" operator="in"/></filter>` : ''
  const made = `${hole ? `url(#${id}h) ` : ''}${look}${dye ? ` url(#${id}d)` : ''}`.trim(), more = `${a < 1 ? ` opacity="${a}"` : ''}${made ? ` style="filter:${made}"` : ''}`
  if (tile) { const [nw, nh] = natural.get(src) ?? [128, 128], z = Math.max(1, nw * (+(att(tile, 'sx') ?? 1e5) / 1e5)), zh = Math.max(1, nh * (+(att(tile, 'sy') ?? 1e5) / 1e5)); const at = att(tile, 'algn') ?? 'tl', ox = /r$/.test(at) ? w - z : /^(t|b|ctr)$/.test(at) ? (w - z) / 2 : 0, oy = /^b/.test(at) ? h - zh : /^(l|r|ctr)$/.test(at) ? (h - zh) / 2 : 0; return { fill: `url(#${id})`, defs: `${dye}${hole}<pattern id="${id}" width="${z}" height="${zh}" patternUnits="userSpaceOnUse" x="${ox + +(att(tile, 'tx') ?? 0) / EMU}" y="${oy + +(att(tile, 'ty') ?? 0) / EMU}"><image href="${esc(src)}" width="${z}" height="${zh}" preserveAspectRatio="none"${more}/></pattern>` } }
  const f = kid(kid(e, 'stretch'), 'fillRect'), X = k(f, 'l') * w, Y = k(f, 't') * h, W = w - X - k(f, 'r') * w, H = h - Y - k(f, 'b') * h, cl = k(c, 'l'), ct = k(c, 't'), iw = W / Math.max(0.001, 1 - cl - k(c, 'r')), ih = H / Math.max(0.001, 1 - ct - k(c, 'b'))
  return { fill: 'none', defs: dye + hole, image: `<image href="${esc(src)}" x="${X - cl * iw}" y="${Y - ct * ih}" width="${iw}" height="${ih}" preserveAspectRatio="none"${more}/>` }
}

// ---- lines

const DASH: Record<string, number[]> = { dot: [1, 1], sysDot: [1, 1], dash: [4, 3], sysDash: [3, 1], lgDash: [8, 3], dashDot: [4, 3, 1, 3], sysDashDot: [3, 1, 1, 1], lgDashDot: [8, 3, 1, 3], lgDashDotDot: [8, 3, 1, 3, 1, 3], sysDashDotDot: [3, 1, 1, 1, 1, 1] }
export const DASHES: [string, string][] = [['solid', 'Solid'], ['sysDot', 'Dotted'], ['sysDash', 'Short dashes'], ['dash', 'Dashes'], ['lgDash', 'Long dashes'], ['dashDot', 'Dash and dot'], ['lgDashDotDot', 'Dash and two dots']]
export const HEADS: [string, string][] = [['none', 'None'], ['triangle', 'Triangle'], ['stealth', 'Sharp'], ['arrow', 'Open'], ['diamond', 'Diamond'], ['oval', 'Round']]
export interface Stroke { attrs: string; defs: string; width: number }
/** `e` is the line of the shape, `base` the one its style gives it. */
export function stroke(e: Element | null, base: Element | null, w: number, h: number, t: Tones, pics: Pics): Stroke | null {
  const f = fillIn(e) ?? fillIn(base)
  if (!f || f.localName === 'noFill') return null
  const from = (k: string) => att(e, k) ?? att(base, k), W = +(from('w') ?? 9525) / EMU, p = paint(f, Math.max(w, 1), Math.max(h, 1), fillIn(e) ? { ...t, own: null } : t, pics), pick = (n: string) => kid(e, n) ?? kid(base, n)
  const dash = att(pick('prstDash'), 'val') ?? 'solid', cust = pick('custDash'), cap = from('cap') === 'rnd' ? 'round' : from('cap') === 'sq' ? 'square' : 'butt', join = pick('miter') ? 'miter' : pick('bevel') ? 'bevel' : 'round'
  const d = cust ? kids(cust).flatMap((q) => [+(att(q, 'd') ?? 1e5) / 1e5, +(att(q, 'sp') ?? 1e5) / 1e5]) : DASH[dash]
  let defs = p.defs, marks = ''
  for (const [k, at] of [['headEnd', 'start'], ['tailEnd', 'end']]) {
    const q = pick(k), ty = att(q, 'type')
    if (!ty || ty === 'none') continue
    const z = { sm: 2, med: 3, lg: 5 }, big = Math.max(1, 2.6 / Math.max(W, 0.5)), l = z[(att(q, 'len') ?? 'med') as 'med'] * big, b = z[(att(q, 'w') ?? 'med') as 'med'] * big, id = 'm' + ++ids, fill = css(toneOf(colorIn(f), t), p.fill)
    const s = ty === 'oval' ? `<ellipse cx="${l / 2}" cy="${b / 2}" rx="${l / 2}" ry="${b / 2}"/>` : ty === 'diamond' ? `<path d="M0 ${b / 2}L${l / 2} 0L${l} ${b / 2}L${l / 2} ${b}Z"/>` : ty === 'stealth' ? `<path d="M0 0L${l} ${b / 2}L0 ${b}L${l * 0.35} ${b / 2}Z"/>` : ty === 'arrow' ? `<path d="M0.500 0.500L${l} ${b / 2}L0.500 ${b - 0.5}" fill="none" stroke="${fill}" stroke-width="1" stroke-linecap="round"/>` : `<path d="M0 0L${l} ${b / 2}L0 ${b}Z"/>`
    defs += `<marker id="${id}" markerWidth="${l}" markerHeight="${b}" refX="${ty === 'oval' || ty === 'diamond' ? l / 2 : l * 0.95}" refY="${b / 2}" orient="auto-start-reverse" overflow="visible" fill="${fill}">${s}</marker>`
    marks += ` marker-${at}="url(#${id})"`
  }
  return { width: W, defs, attrs: `stroke="${p.fill}" stroke-width="${W}" stroke-linecap="${cap}" stroke-linejoin="${join}"${d ? ` stroke-dasharray="${d.map((x) => +(x * W).toFixed(2)).join(' ')}"` : ''}${marks}` }
}

/** Shadow and glow as a style for the whole shape. */
export function effect(e: Element | null, t: Tones): string {
  const out: string[] = [], s = kid(e, 'outerShdw') ?? kid(e, 'prstShdw'), g = kid(e, 'glow')
  if (s) { const d = +(att(s, 'dist') ?? 0) / EMU, u = ((+(att(s, 'dir') ?? 0) / 6e4) * Math.PI) / 180; out.push(`drop-shadow(${(d * Math.cos(u)).toFixed(2)}px ${(d * Math.sin(u)).toFixed(2)}px ${(+(att(s, 'blurRad') ?? 0) / EMU / 2).toFixed(2)}px ${css(toneOf(colorIn(s), t), '#0006')})`) }
  if (g) out.push(`drop-shadow(0 0 ${(+(att(g, 'rad') ?? 0) / EMU / 2).toFixed(2)}px ${css(toneOf(colorIn(g), t), '#0006')})`)
  return out.join(' ')
}

const shadeOf = (l: Line, d: string) => (l.fill === 'dark' ? `<path d="${d}" fill="#000" fill-opacity=".22" stroke="none"/>` : l.fill === 'light' ? `<path d="${d}" fill="#fff" fill-opacity=".3" stroke="none"/>` : '')
/** The outline with its fill and line as SVG, `w` by `h` pixels. */
export function outline(form: Form, w: number, h: number, fill: Paint, line: Stroke | null): string {
  const cut = fill.image ? 'c' + ++ids : '', body = form.lines.filter((l) => l.fill !== 'none').map((l) => l.d).join('')
  const parts = form.lines.map((l) => `${l.fill === 'none' || (l.bare && fill.fill === 'none') ? '' : `<path d="${l.d}" fill="${fill.fill}" fill-rule="evenodd"/>`}${l.fill === 'none' || (fill.fill === 'none' && !fill.image) ? '' : shadeOf(l, l.d)}${l.bare || !line ? '' : `<path d="${l.d}" fill="none" ${line.attrs}/>`}`)
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${Math.max(w || 0, 1)}" height="${Math.max(h || 0, 1)}" overflow="visible" style="position:absolute;left:0;top:0;overflow:visible"><defs>${fill.defs}${line?.defs ?? ''}${cut ? `<clipPath id="${cut}"><path d="${body}" clip-rule="evenodd"/></clipPath>` : ''}</defs>${fill.image ? `<g clip-path="url(#${cut})">${fill.image}</g>` : ''}${parts.join('')}</svg>`
}

// ---- writing

export const dml = (d: Document, name: string, attrs: Record<string, string | number | undefined> = {}, ...sub: (Element | null | undefined)[]): Element => { const e = d.createElementNS(NS.a, 'a:' + name); for (const [k, v] of Object.entries(attrs)) if (v !== undefined) e.setAttribute(k, String(v)); for (const s of sub) if (s) e.append(s); return e }
/** A color as `#rrggbb`, with `/50` behind it for half see-through, or one of the theme's by name such as `accent1`. */
export function toneXml(d: Document, c: string): Element {
  const [v, a] = c.split('/'), theme = /^(accent[1-6]|tx[12]|bg[12]|dk[12]|lt[12]|hlink|folHlink)([+-]\d+)?$/.exec(v), e = theme ? dml(d, 'schemeClr', { val: theme[1] }) : dml(d, 'srgbClr', { val: v.replace('#', '').toUpperCase() })
  if (theme?.[2]) { const n = +theme[2]; if (n > 0) e.append(dml(d, 'lumMod', { val: (100 - n) * 1000 }), dml(d, 'lumOff', { val: n * 1000 })); else e.append(dml(d, 'lumMod', { val: (100 + n) * 1000 })) }
  if (a !== undefined && +a < 100) e.append(dml(d, 'alpha', { val: Math.round(+a * 1000) }))
  return e
}
export const solidXml = (d: Document, c: string) => dml(d, 'solidFill', {}, toneXml(d, c))
export const SP = 'xfrm custGeom prstGeom noFill solidFill gradFill blipFill pattFill grpFill ln effectLst effectDag scene3d sp3d extLst'.split(' ')
export const LN = 'noFill solidFill gradFill pattFill prstDash custDash round bevel miter headEnd tailEnd extLst'.split(' ')
