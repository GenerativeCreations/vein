/**
 * The looks of shapes, letters and paragraphs in DrawingML as OpenDocument says them: the way back from odfill.ts and
 * odpin.ts. What needs a definition of its own in the file (gradients, pictures, dashes, arrows) has a name that starts
 * with @ here and is written out when it is used.
 */
import { colorIn, css, duoIn, fillIn, stops, toneOf, type Tone, type Tones } from './dml'
import type { Edge } from './slidelook'
import type { Para, Run } from './slidepara'
import type { Props } from './odf'
import { att, kid, kids } from './ooxml'

export type Attrs = Record<string, string | number | null | undefined>
export const pt = (emu: number) => `${+(emu / 12700).toFixed(3)}pt`
export const pct = (n: number) => `${+(n * 100).toFixed(1)}%`
const yes = (v: string | null) => v === '1' || v === 'true'
const BLACK: Tone = { c: '#000000', a: 1 }

export interface Stop { at: number; c: string; a: number }
export interface Grad { style: string; angle: number; cx: number; cy: number; stops: Stop[] }
/** All that says how something is filled. A new fill takes the place of everything of the old one. */
/** A picture in two colors of its own: it has to be painted anew, since OpenDocument has no words for it. */
export const dyed = (path: string, two: [string, string] | null) => (two ? [path, ...two].join('>') : path)
export const FILLING = ['draw:fill', 'draw:fill-color', 'draw:opacity', 'draw:opacity-name', 'draw:fill-gradient-name', 'draw:gradient-step-count', 'draw:fill-image-name', 'draw:fill-image-width', 'draw:fill-image-height', 'draw:fill-image-ref-point', 'draw:fill-hatch-name', 'draw:fill-hatch-solid', 'style:repeat']
/** `media`: where the picture of a relation lies, and how large it is in points. */
export function fillOut(f: Element | null, t: Tones, media: (rid: string) => { path: string; w: number; h: number } | null): Props {
  if (!f || f.localName === 'noFill' || f.localName === 'grpFill') return { 'draw:fill': 'none' }
  if (f.localName === 'solidFill') { const c = toneOf(colorIn(f), t) ?? BLACK; return { 'draw:fill': 'solid', 'draw:fill-color': c.c.toLowerCase(), 'draw:opacity': pct(c.a) } }
  if (f.localName === 'gradFill') {
    const path = kid(f, 'path'), box = kid(path, 'fillToRect'), n = (k: string) => +(att(box, k) ?? 0) / 1e5, lin = kid(f, 'lin')
    let st: Stop[] = stops(f, t).map((s) => ({ at: +s.at.toFixed(4), c: s.tone.c.toLowerCase(), a: +s.tone.a.toFixed(3) })).sort((a, b) => a.at - b.at); if (st.length < 2) { const c = st[0] ?? { at: 0, c: '#000000', a: 1 }; return { 'draw:fill': 'solid', 'draw:fill-color': c.c, 'draw:opacity': pct(c.a) } }
    if (path) st = [...st].reverse().map((s) => ({ ...s, at: +(1 - s.at).toFixed(4) }))
    const g: Grad = { style: !path ? 'linear' : att(path, 'path') === 'circle' ? 'radial' : 'rectangular', angle: path ? 0 : (((90 - +(att(lin, 'ang') ?? 0) / 6e4) % 360) + 360) % 360, cx: box ? (n('l') + 1 - n('r')) / 2 : 0.5, cy: box ? (n('t') + 1 - n('b')) / 2 : 0.5, stops: st }
    return { 'draw:fill': 'gradient', 'draw:fill-color': st[0].c, '@grad': JSON.stringify(g) }
  }
  if (f.localName === 'blipFill') {
    const b = kid(f, 'blip'), m = media(att(b, 'embed') ?? ''), tile = kid(f, 'tile'), a = att(kid(b, 'alphaModFix'), 'amt'), two = duoIn(b, t); if (!m) return { 'draw:fill': 'none' }
    const o: Props = { 'draw:fill': 'bitmap', '@image': dyed(m.path, two), 'draw:opacity': pct(a ? +a / 1e5 : 1), 'style:repeat': tile ? 'repeat' : 'stretch' }
    if (tile) { const k = (s: string) => +(att(tile, s) ?? 1e5) / 1e5; if (m.w && m.h) { o['draw:fill-image-width'] = `${+(m.w * k('sx')).toFixed(2)}pt`; o['draw:fill-image-height'] = `${+(m.h * k('sy')).toFixed(2)}pt` } o['draw:fill-image-ref-point'] = ({ tl: 'top-left', t: 'top', tr: 'top-right', l: 'left', r: 'right', bl: 'bottom-left', b: 'bottom', br: 'bottom-right' } as Record<string, string>)[att(tile, 'algn') ?? 'tl'] ?? 'center' }
    return o
  }
  if (f.localName === 'pattFill') {
    const p = att(f, 'prst') ?? '', c = (k: string, d: string) => (toneOf(colorIn(kid(f, k)), t)?.c ?? d).toLowerCase(), two = /Grid|Dmnd|Check|trellis|weave|Cross|^cross|plaid|Brick/i.test(p), turn = two ? (/Dmnd|diag|trellis/i.test(p) ? 45 : 0) : /Up/.test(p) ? 45 : /Dn/.test(p) ? 135 : /Vert/i.test(p) ? 90 : 0
    return { 'draw:fill': 'hatch', 'draw:fill-hatch-solid': 'true', 'draw:fill-color': c('bgClr', '#ffffff'), '@hatch': `${two ? 'double' : 'single'} ${c('fgClr', '#000000')} ${/^(dk|wd)/.test(p) ? '0.1cm' : '0.15cm'} ${turn}` }
  }
  return { 'draw:fill': 'none' }
}

const CAP: Record<string, string> = { rnd: 'round', sq: 'square', flat: 'butt' }
/** `own` is the line of the thing itself, `base` the one of the theme behind it. */
export function lineOut(own: Element | null, base: Element | null, t: Tones): Props {
  const f = fillIn(own) ?? fillIn(base); if (!f || f.localName === 'noFill') return { 'draw:stroke': 'none' }
  const from = (k: string) => att(own, k) ?? att(base, k), pick = (n: string) => kid(own, n) ?? kid(base, n), w = +(from('w') ?? 9525), c = (f.localName === 'gradFill' ? stops(f, t)[0]?.tone : toneOf(f.localName === 'pattFill' ? colorIn(kid(f, 'fgClr')) : colorIn(f), t)) ?? BLACK
  const dash = att(pick('prstDash'), 'val') ?? 'solid', cust = pick('custDash'), own1 = cust ? kids(cust).map((q) => `${+(att(q, 'd') ?? 1e5) / 1e5},${+(att(q, 'sp') ?? 1e5) / 1e5}`).join(' ') : dash
  const o: Props = { 'draw:stroke': own1 === 'solid' || !own1 ? 'solid' : 'dash', 'svg:stroke-width': w <= 3175 ? '0pt' : pt(w), 'svg:stroke-color': c.c.toLowerCase(), 'svg:stroke-opacity': pct(c.a), '@dash': own1 === 'solid' ? '' : own1, 'draw:stroke-linejoin': pick('miter') ? 'miter' : pick('bevel') ? 'bevel' : 'round', 'svg:stroke-linecap': CAP[from('cap') ?? ''] ?? 'butt' }
  for (const [k, n] of [['headEnd', '@start'], ['tailEnd', '@end']]) { const e = pick(k), y = att(e, 'type'), z = (a: string) => ({ sm: 2, lg: 5 })[att(e, a) ?? ''] ?? 3; o[n] = y && y !== 'none' ? `${y} ${+((z('w') * Math.max(w, 25400)) / 12700).toFixed(2)}pt` : '' }
  return o
}
/** Dashes as `dots1 length1 dots2 length2 gap`, in shares of the width of the line. */
export const DASHED: Record<string, [number, number, number, number, number]> = { sysDot: [1, 1, 0, 1, 1], dot: [1, 1, 0, 1, 3], sysDash: [1, 3, 0, 1, 1], dash: [1, 4, 0, 1, 3], lgDash: [1, 8, 0, 1, 3], dashDot: [1, 4, 1, 1, 3], lgDashDot: [1, 8, 1, 1, 3], lgDashDotDot: [1, 8, 2, 1, 3], sysDashDot: [1, 3, 1, 1, 1], sysDashDotDot: [1, 3, 2, 1, 1] }
/** The arrows: name, outline, and whether the line runs to their middle. */
export const ARROWS: Record<string, [name: string, box: string, d: string, mid: boolean]> = { triangle: ['Arrow', '0 0 20 30', 'M10 0l-10 30h20z', false], stealth: ['Stealth', '0 0 20 30', 'M10 0l-10 30 10-9 10 9z', false], arrow: ['Open', '0 0 20 20', 'M10 0l10 18-2 2-8-14-8 14-2-2z', false], diamond: ['Diamond', '0 0 20 20', 'M10 0l10 10-10 10-10-10z', true], oval: ['Circle', '0 0 20 20', 'M0 10C0 4.500 4.500 0 10 0C15.500 0 20 4.500 20 10C20 15.500 15.500 20 10 20C4.500 20 0 15.500 0 10z', true] }

export function effectOut(e: Element | null, t: Tones): Props {
  const s = kid(e, 'outerShdw') ?? kid(e, 'prstShdw'), g = kid(e, 'glow'), q = kid(e, 'softEdge'), o: Props = { 'draw:shadow': s ? 'visible' : 'hidden' }
  if (s) { const c = toneOf(colorIn(s), t) ?? BLACK, d = +(att(s, 'dist') ?? 0), u = (+(att(s, 'dir') ?? 0) / 6e4) * (Math.PI / 180); Object.assign(o, { 'draw:shadow-offset-x': pt(d * Math.cos(u)), 'draw:shadow-offset-y': pt(d * Math.sin(u)), 'draw:shadow-color': c.c.toLowerCase(), 'draw:shadow-opacity': pct(c.a), 'loext:shadow-blur': pt(+(att(s, 'blurRad') ?? 0)) }) }
  const c = g && (toneOf(colorIn(g), t) ?? BLACK); o['loext:glow-radius'] = pt(+(att(g, 'rad') ?? 0)); if (c) { o['loext:glow-color'] = c.c.toLowerCase(); o['loext:glow-transparency'] = pct(1 - c.a) }
  o['loext:softedge-radius'] = pt(+(att(q, 'rad') ?? 0)); return o
}
/** Words in a shape: the room around them, where they stand, and what happens when there are too many. Lengths in pixels. */
export function bodyOut(b: { l: number; t: number; r: number; b: number; anchor: string; mid: boolean; wrap: boolean; vert: string; fit: string; cols: number; gap: number }): Props {
  const px = (n: number) => `${+(n * 0.75).toFixed(3)}pt`, o: Props = { 'fo:padding-left': px(b.l), 'fo:padding-top': px(b.t), 'fo:padding-right': px(b.r), 'fo:padding-bottom': px(b.b), 'draw:textarea-vertical-align': { ctr: 'middle', b: 'bottom' }[b.anchor] ?? 'top', 'draw:textarea-horizontal-align': b.mid ? 'center' : b.wrap ? 'justify' : 'left', 'fo:wrap-option': b.wrap ? 'wrap' : 'no-wrap' }
  o['draw:auto-grow-height'] = String(b.fit === 'grow'); o['draw:fit-to-size'] = b.fit === 'shrink' ? 'shrink-to-fit' : 'false'; o['style:shrink-to-fit'] = String(b.fit === 'shrink')
  const v = ({ vert: 'tb-rl90', vert270: 'bt-lr', eaVert: 'tb-rl', wordArtVert: 'tb-rl', mongolianVert: 'tb-rl' } as Record<string, string>)[b.vert]; o['@vert'] = v ?? ''
  o['fo:column-count'] = String(b.cols); if (b.cols > 1) o['fo:column-gap'] = px(b.gap); return o
}
/** How a picture is changed without touching it. */
export function pictureOut(blip: Element | null, cut: Element | null, size: { w: number; h: number } | null, fx: boolean, fy: boolean): Props {
  const lum = kid(blip, 'lum'), a = att(kid(blip, 'alphaModFix'), 'amt'), n = (k: string) => Math.round(+(att(lum, k) ?? 0) / 1000), pale = n('bright') === 70 && n('contrast') === -70, q = (k: string, of: number) => `${+((+(att(cut, k) ?? 0) / 1e5) * of).toFixed(3)}pt`, any = ['l', 't', 'r', 'b'].some((k) => +(att(cut, k) ?? 0))
  return { 'draw:image-opacity': pct(a ? +a / 1e5 : 1), 'draw:color-mode': kid(blip, 'grayscl') ? 'greyscale' : kid(blip, 'biLevel') ? 'mono' : pale ? 'watermark' : 'standard', 'draw:luminance': pale ? '0%' : n('bright') + '%', 'draw:contrast': pale ? '0%' : n('contrast') + '%', 'fo:clip': any && size ? `rect(${q('t', size.h)}, ${q('r', size.w)}, ${q('b', size.h)}, ${q('l', size.w)})` : 'rect(0pt, 0pt, 0pt, 0pt)', 'style:mirror': [fx && 'horizontal', fy && 'vertical'].filter(Boolean).join(' ') || 'none' }
}
export const edgeOut = (e: Edge | null): string => (!e || e.kind === 'none' || !e.w ? 'none' : `${+(e.w * 0.75).toFixed(2)}pt ${e.kind} ${/^#/.test(e.color) ? e.color.toLowerCase() : hexOf(e.color)}`)
const hexOf = (c: string) => { const m = /rgba?\((\d+),\s*(\d+),\s*(\d+)/.exec(c); return m ? '#' + m.slice(1).map((n) => (+n).toString(16).padStart(2, '0')).join('') : '#000000' }
/** A color in the words of the web, as a color and how much of it covers. */
export const cssOut = (c: string): Props => { const a = /rgba\([^)]*,\s*([\d.]+)\)/.exec(c); return !c || c === 'none' || c === 'transparent' ? { 'draw:fill': 'none' } : { 'draw:fill': 'solid', 'draw:fill-color': /^#/.test(c) ? c.toLowerCase() : hexOf(c), 'draw:opacity': pct(a ? +a[1] : 1) } }

// ---- letters

const UNDER: Record<string, [style: string, type: string, width: string]> = { none: ['none', '', ''], sng: ['solid', 'single', 'auto'], words: ['solid', 'single', 'auto'], dbl: ['solid', 'double', 'auto'], heavy: ['solid', 'single', 'bold'], dotted: ['dotted', 'single', 'auto'], dottedHeavy: ['dotted', 'single', 'bold'], dash: ['dash', 'single', 'auto'], dashHeavy: ['dash', 'single', 'bold'], dashLong: ['long-dash', 'single', 'auto'], dashLongHeavy: ['long-dash', 'single', 'bold'], dotDash: ['dot-dash', 'single', 'auto'], dotDashHeavy: ['dot-dash', 'single', 'bold'], dotDotDash: ['dot-dot-dash', 'single', 'auto'], dotDotDashHeavy: ['dot-dot-dash', 'single', 'bold'], wavy: ['wave', 'single', 'auto'], wavyHeavy: ['wave', 'single', 'bold'], wavyDbl: ['wave', 'double', 'auto'] }
const three = (o: Props, k: string, v: string) => { o['fo:' + k] = o[`style:${k}-asian`] = o[`style:${k}-complex`] = v }
const under = (o: Props, v: string) => { const [s, y, w] = UNDER[v] ?? UNDER.sng; o['style:text-underline-style'] = s; if (s !== 'none') { o['style:text-underline-type'] = y; o['style:text-underline-width'] = w; o['style:text-underline-color'] = 'font-color' } }
const strike = (o: Props, v: string) => { o['style:text-line-through-style'] = v === 'noStrike' ? 'none' : 'solid'; o['style:text-line-through-type'] = v === 'noStrike' ? 'none' : v === 'dblStrike' ? 'double' : 'single' }
const caps = (o: Props, v: string) => { o['fo:text-transform'] = v === 'all' ? 'uppercase' : 'none'; o['fo:font-variant'] = v === 'small' ? 'small-caps' : 'normal' }
const raise = (o: Props, v: number) => { o['style:text-position'] = v ? `${Math.round(v)}% 58%` : '0% 100%' }
const ink = (o: Props, c: Tone) => { o['fo:color'] = c.c.toLowerCase(); o['style:use-window-font-color'] = 'false'; o['loext:opacity'] = pct(c.a) }
export const face = (n: string, t: Tones): string => (/^\+mj/.test(n) ? t.theme.major : /^\+mn/.test(n) ? t.theme.minor : n)
/** What the letters say themselves. `font` and its two kin are names of fonts, to be declared. */
export function runOut(e: Element | null, t: Tones): Props {
  const o: Props = {}; if (!e) return o
  for (const a of e.attributes) { const v = a.value
    switch (a.name) {
      case 'lang': { const [l, ...c] = v.split('-'); o['fo:language'] = l; o['fo:country'] = c.at(-1) ?? 'none'; break }
      case 'sz': three(o, 'font-size', +v / 100 + 'pt'); break
      case 'b': three(o, 'font-weight', yes(v) ? 'bold' : 'normal'); break
      case 'i': three(o, 'font-style', yes(v) ? 'italic' : 'normal'); break
      case 'u': under(o, v); break
      case 'strike': strike(o, v); break
      case 'cap': caps(o, v); break
      case 'spc': o['fo:letter-spacing'] = +v ? +v / 100 + 'pt' : 'normal'; break
      case 'baseline': raise(o, +v / 1000)
    } }
  const f = fillIn(e), ln = kid(e, 'ln'), fx = kid(e, 'effectLst')
  if (f?.localName === 'noFill' && ln) { const c = toneOf(colorIn(fillIn(ln)), t); if (c) ink(o, c); o['style:text-outline'] = 'true' } else if (f && f.localName !== 'noFill') { const c = f.localName === 'gradFill' ? stops(f, t)[0]?.tone : toneOf(f.localName === 'pattFill' ? colorIn(kid(f, 'fgClr')) : colorIn(f), t); if (c) ink(o, c) }
  if (fx) o['fo:text-shadow'] = kid(fx, 'outerShdw') ? '1pt 1pt' : 'none'
  const hl = kid(e, 'highlight'); if (hl) { const c = toneOf(colorIn(hl), t); o['fo:background-color'] = c ? c.c.toLowerCase() : 'transparent' }
  for (const [k, n] of [['latin', '@font'], ['ea', '@font-asian'], ['cs', '@font-complex']]) { const v = face(att(kid(e, k), 'typeface') ?? '', t); if (v) o[n] = v }
  return o
}
/** What letters look like in the end, all of it said. */
export function runAll(r: Run): Props {
  const o: Props = {}, a = /rgba\([^)]*,\s*([\d.]+)\)/.exec(r.color); three(o, 'font-size', r.size + 'pt'); three(o, 'font-weight', r.bold ? 'bold' : 'normal'); three(o, 'font-style', r.italic ? 'italic' : 'normal'); under(o, r.under); strike(o, r.strike); caps(o, r.caps); raise(o, r.base * 100); o['fo:letter-spacing'] = r.gap ? r.gap + 'pt' : 'normal'
  ink(o, { c: /^#/.test(r.color) ? r.color : hexOf(r.color), a: a ? +a[1] : 1 }); o['fo:background-color'] = r.mark ? (/^#/.test(r.mark) ? r.mark.toLowerCase() : hexOf(r.mark)) : 'transparent'; o['@font'] = r.font; return o
}
/** What takes a look away that the letters' paragraph brings. */
export const PLAIN: Props = { 'style:text-outline': 'false', 'fo:text-shadow': 'none', 'style:text-scale': '100%', 'style:font-relief': 'none', 'style:text-emphasize': 'none' }

// ---- paragraphs

const ALIGN: Record<string, string> = { l: 'start', ctr: 'center', r: 'end', just: 'justify', dist: 'justify', justLow: 'justify', thaiDist: 'justify' }
/** What a paragraph looks like in the end, but for where its list puts it. */
export function paraOut(p: Para, pPr: Element | null): Props {
  const gap = (g: Para['before']) => `${+(g.pt ?? (g.pct ?? 0) * p.run.size * 1.2).toFixed(2)}pt`, tabs = kid(pPr, 'tabLst'), right = att(pPr, 'marR')
  return { 'fo:text-align': ALIGN[p.align] ?? 'start', 'style:writing-mode': p.rtl ? 'rl-tb' : 'lr-tb', 'fo:line-height': p.line.pt !== undefined ? p.line.pt + 'pt' : pct(p.line.pct ?? 1), 'fo:margin-top': gap(p.before), 'fo:margin-bottom': gap(p.after), 'fo:margin-right': right ? pt(+right) : '0pt', '@tabs': tabs ? kids(tabs).map((e) => `${pt(+(att(e, 'pos') ?? 0))} ${{ ctr: 'center', r: 'right', dec: 'char' }[att(e, 'algn') ?? ''] ?? 'left'}`).join(';') : '' }
}
/** The mark before a paragraph, as one piece to compare. */
export const markOf = (p: Para): string => (p.bullet || p.auto || p.picture ? JSON.stringify([p.level, p.bullet, p.auto, p.auto ? p.from : 1, p.picture, p.bfont, p.bcolor, p.bsize]) : '')
const KIND: Record<string, string> = { arabic: '1', alphaLc: 'a', alphaUc: 'A', romanLc: 'i', romanUc: 'I' }
/** And as a level of a list: the element's name, what it says, and how its mark looks. */
/** Fonts whose letters are little pictures. */
export const SYMBOLS = /wingdings|webdings|^symbol$|marlett|monotype sorts/i
export function levelOut(p: Para): { name: string; a: Attrs; text: Props } {
  const text: Props = {}, size = typeof p.bsize === 'number' ? pct(p.bsize) : p.bsize.replace('px', 'pt'); if (p.bcolor) text['fo:color'] = /^#/.test(p.bcolor) ? p.bcolor.toLowerCase() : hexOf(p.bcolor); else text['style:use-window-font-color'] = 'true'; if (p.bfont) text['fo:font-family'] = p.bfont; text['fo:font-size'] = size
  if (p.auto) { const m = /^(arabic|alphaLc|alphaUc|romanLc|romanUc)(Paren(R|Both)|Period|Plain)?/.exec(p.auto), end = m?.[2] ?? 'Period'; return { name: 'text:list-level-style-number', a: { 'style:num-format': KIND[m?.[1] ?? 'arabic'] ?? '1', 'style:num-prefix': end === 'ParenBoth' ? '(' : null, 'style:num-suffix': /^Paren/.test(end) ? ')' : end === 'Period' ? '.' : null, 'text:start-value': p.from > 1 ? p.from : null }, text } }
  const odd = SYMBOLS.test(p.bfont) && /^[\x20-\xff]$/.test(p.bullet); if (odd) text['style:font-charset'] = 'x-symbol'
  return { name: p.picture ? 'text:list-level-style-image' : 'text:list-level-style-bullet', a: p.picture ? {} : { 'text:bullet-char': odd ? String.fromCharCode(p.bullet.charCodeAt(0) + 0xf000) : p.bullet || '•' }, text }
}
export const colorOut = (e: Element | null, t: Tones) => css(toneOf(e, t), '')
