/** How a chart of an OpenDocument file looks: its letters, lines and fills, put onto the chart that was made of its numbers. */
import { AXIS, PLOT, SER } from './chartfile'
import { NS, kid, kids, place } from './ooxml'
import { fillTo, lineTo, type Ink, type Picture } from './odfill'
import { get, pts, type Odf, type Props } from './odf'
import { patternIn } from './odnum'
import { lettersTo } from './odpin'

const C = 'http://schemas.openxmlformats.org/drawingml/2006/chart', SPACE = 'date1904 lang roundedCorners AlternateContent style clrMapOvr pivotFmts pivotSource protection chart spPr txPr externalData printSettings userShapes extLst'.split(' ')
const DOTS: Record<string, string> = { square: 'square', diamond: 'diamond', 'arrow-up': 'triangle', circle: 'circle', x: 'x', plus: 'plus', asterisk: 'star', star: 'star', 'horizontal-bar': 'dash', 'vertical-bar': 'dot' }

export function dress(x: XMLDocument, o: Odf, ink: Ink, picture: Picture) {
  const c = kid(kid(kid(o.content.documentElement, 'body'), 'chart'), 'chart'), plot = kid(c, 'plot-area'), root = x.documentElement, ch = kid(root, 'chart'), area = kid(ch, 'plotArea'); if (!c || !plot || !ch || !area) return
  const look = (e: Element | null, k: 'chart' | 'graf' | 'text'): Props => o.full('chart', get(e, 'chart:style-name'), 'content', k), has = (e: Element | null) => !!e && e.hasAttribute('chart:style-name')
  const piece = (s: string) => x.importNode(new DOMParser().parseFromString(`<c:x xmlns:c="${C}" xmlns:a="${NS.a}" xmlns:r="${NS.r}">${s}</c:x>`, 'application/xml').documentElement.firstElementChild!, true) as Element
  const letters = (g: Props): string => lettersTo('defRPr', g, o, 10, ink), turned = (e: Element | null) => { const v = look(e, 'chart')['style:rotation-angle']; if (v === undefined) return ''; const a = ((+v % 360) + 360) % 360; return ` rot="${Math.round((a > 180 ? 360 - a : -a) * 60000)}" vert="horz"` }
  const text = (e: Element | null, turn = true) => { const s = letters(look(e, 'text')); return s ? `<c:txPr><a:bodyPr${turn ? turned(e) : ''}/><a:lstStyle/><a:p><a:pPr>${s}</a:pPr><a:endParaRPr lang="en-US"/></a:p></c:txPr>` : '' }
  const lineOnly = (g: Props) => lineTo(g, o, ink, 'solid'), shape = (g: Props, fill: string | null, line: string | null) => `<c:spPr>${fill === null ? '' : fillTo(g, o, ink, picture, fill)}${line === null ? '' : lineTo(g, o, ink, line)}</c:spPr>`
  const put = (p: Element | null, s: string, order: string[]) => { if (p && s) place(p, piece(s), order) }
  // The sheet, and the letters most of it is written in.
  if (has(c)) { const g = look(c, 'graf'); put(root, shape(g, g['draw:fill'] ?? (g['draw:fill-color'] ? 'solid' : 'none'), 'none'), SPACE) }
  const axes = kids(plot).filter((e) => e.nodeName === 'chart:axis'), ax = (d: string, n: string) => axes.find((a) => get(a, 'chart:dimension') === d && get(a, 'chart:name') === n) ?? (n.startsWith('p') ? axes.find((a) => get(a, 'chart:dimension') === d && !get(a, 'chart:name').startsWith('s')) : undefined) ?? null, legend = kid(c, 'legend')
  const base = [ax('x', 'primary-x'), legend, ...kids(plot).filter((e) => e.nodeName === 'chart:series'), c].find((e) => letters(look(e, 'text'))); if (base) put(root, text(base, false), SPACE)
  const wall = kid(plot, 'wall'); if (has(wall)) put(area, shape(look(wall, 'graf'), 'none', 'none'), PLOT)
  // Words over it and beside it.
  const title = (to: Element | null, from: Element | null) => { if (!to || !from) return; const s = letters(look(from, 'text')), g = look(from, 'graf'); if (s) for (const e of [...to.getElementsByTagNameNS(NS.a, 'defRPr'), ...to.getElementsByTagNameNS(NS.a, 'rPr')]) { const n = piece(e.localName === 'rPr' ? s.replace(/^<a:defRPr/, '<a:rPr').replace(/<\/a:defRPr>$/, '</a:rPr>') : s); if (!n.hasAttribute('b')) n.setAttribute('b', '0'); e.replaceWith(n) } const b = to.getElementsByTagNameNS(NS.a, 'bodyPr')[0], r = turned(from); if (b && r) b.replaceWith(piece(`<a:bodyPr${r}/>`)); if (g['draw:fill'] && g['draw:fill'] !== 'none' || g['draw:stroke'] && g['draw:stroke'] !== 'none') put(to, shape(g, 'none', 'none'), ['tx', 'layout', 'overlay', 'spPr', 'txPr']) }
  title(kid(ch, 'title'), kid(c, 'title'))
  const L = kid(ch, 'legend'), LO = ['legendPos', 'legendEntry', 'layout', 'overlay', 'spPr', 'txPr']; if (L && legend) { put(L, shape(look(legend, 'graf'), 'none', 'none'), LO); put(L, text(legend, false), LO) }
  // Axes.
  const mine = kids(area).filter((e) => /Ax$/.test(e.localName)), value = (e: Element | null, n: string) => kid(e, n)?.getAttribute('val') ?? ''
  mine.forEach((a, i) => {
    const which = i < 2 ? 'primary' : 'secondary', from = ax(i % 2 ? 'y' : 'x', `${which}-${i % 2 ? 'y' : 'x'}`); if (!from) return; const g = look(from, 'graf'), q = look(from, 'chart'), set = (n: string, v: string) => put(a, `<c:${n} val="${v}"/>`, AXIS)
    if (has(from)) { put(a, `<c:spPr>${lineOnly(g)}</c:spPr>`, AXIS); put(a, text(from), AXIS) }
    if (q['chart:visible'] === 'false' && q['chart:display-label'] === 'false') set('delete', '1')
    if (q['chart:display-label'] === 'false') set('tickLblPos', 'none'); else if (/^outside/.test(q['chart:axis-label-position'] ?? '')) set('tickLblPos', q['chart:axis-label-position'] === 'outside-end' ? 'high' : 'low')
    const ticks = (k: string) => { const i2 = q[`chart:tick-marks-${k}-inner`] === 'true', o2 = q[`chart:tick-marks-${k}-outer`] === 'true'; return i2 && o2 ? 'cross' : i2 ? 'in' : o2 ? 'out' : 'none' }; set('majorTickMark', ticks('major')); set('minorTickMark', ticks('minor'))
    if (q['chart:reverse-direction'] === 'true') kid(kid(a, 'scaling'), 'orientation')?.setAttribute('val', 'maxMin'); if (q['chart:logarithmic'] === 'true' && kid(a, 'scaling') && a.localName === 'valAx') place(kid(a, 'scaling')!, piece('<c:logBase val="10"/>'), ['logBase', 'orientation', 'max', 'min'])
    const step = q['chart:interval-major']; if (a.localName === 'valAx' && step && +step > 0) { set('majorUnit', step); const d = +(q['chart:interval-minor-divisor'] ?? 0); if (d > 1) set('minorUnit', String(+step / d)) }
    const tick = (k: string) => kids(from).find((e) => e.nodeName === 'chart:grid' && (get(e, 'chart:class') || 'major') === k); for (const k of ['major', 'minor']) { const e = tick(k); if (e) put(a, `<c:${k}Gridlines><c:spPr>${lineOnly(look(e, 'graf'))}</c:spPr></c:${k}Gridlines>`, AXIS) }
    title(kid(a, 'title'), kid(from, 'title'))
  })
  // What is drawn.
  const list = kids(plot).filter((e) => e.nodeName === 'chart:series'), P = look(plot, 'chart')
  for (const s of area.getElementsByTagNameNS(C, 'ser')) {
    const e = list[+(kid(s, 'idx')?.getAttribute('val') ?? -1)], group = s.parentElement!.localName, line = /^(line|scatter|radar)/.test(group); if (!e) continue; const g = look(e, 'graf'), q = { ...P, ...look(e, 'chart') }, pie = /^(pie|doughnut)/.test(group)
    if (has(e) && !pie) put(s, line ? `<c:spPr>${group === 'scatterChart' && g['draw:stroke'] === undefined && !kid(kid(s, 'spPr'), 'ln')?.getElementsByTagNameNS(NS.a, 'solidFill').length ? '<a:ln><a:noFill/></a:ln>' : lineTo({ ...g, 'svg:stroke-width': (pts(g['svg:stroke-width']) ?? 0) > 0 ? g['svg:stroke-width'] : '0.75pt' }, o, ink, 'solid')}</c:spPr>` : shape(g, 'solid', 'none'), SER)
    const m = kid(s, 'marker'), dot = q['chart:symbol-name'], size = pts(q['chart:symbol-width']); if (m && dot && DOTS[dot] && kid(m, 'symbol')?.getAttribute('val') !== 'none') { kid(m, 'symbol')!.setAttribute('val', DOTS[dot]); if (size) { kid(m, 'size')?.setAttribute('val', String(Math.min(72, Math.max(2, Math.round(size))))) } }
    let i = 0; for (const d of kids(e).filter((k) => k.nodeName === 'chart:data-point')) {
      const n = +(get(d, 'chart:repeated') || 1); if (has(d) && n < 200) for (let j = i; j < i + n; j++) { const had = kids(s).find((k) => k.localName === 'dPt' && value(k, 'idx') === String(j)), sp = shape(look(d, 'graf'), 'solid', 'none'), off = +(look(d, 'chart')['chart:pie-offset'] ?? 0); if (line) continue
        const to = piece(`<c:dPt><c:idx val="${j}"/>${pie ? '' : '<c:invertIfNegative val="0"/>'}<c:bubble3D val="0"/>${off > 0 ? `<c:explosion val="${Math.round(off)}"/>` : ''}${sp}</c:dPt>`); if (had) had.replaceWith(to); else if (pie || Object.keys(look(d, 'graf')).some((k) => look(d, 'graf')[k] !== g[k])) { const next = kids(s).find((k) => SER.indexOf(k.localName) > SER.indexOf('dPt')) ?? null; s.insertBefore(to, next) } }
      i += n
    }
  }
  const lab = list.find((e) => look(e, 'chart')['chart:data-label-number'] && look(e, 'chart')['chart:data-label-number'] !== 'none'); for (const g of kids(area)) { const d = kid(g, 'dLbls'); if (!d) continue; const s = lab ? text(lab, false) : ''; if (s) d.prepend(piece(s)); const nf = lab && o.extra.get(get(o.style('chart', get(lab, 'chart:style-name'), 'content')?.el, 'style:data-style-name')), f = nf && patternIn(nf, (k) => o.extra.get(k)); if (f && f !== 'General') { const e = piece('<c:numFmt sourceLinked="0"/>'); e.setAttribute('formatCode', f); d.prepend(e) } const all = { ...P, ...(lab && look(lab, 'chart')) }, n = all['chart:data-label-number'] ?? '', set = (k: string, v: boolean) => kid(d, k)?.setAttribute('val', v ? '1' : '0'); set('showVal', /value/.test(n)); set('showPercent', /percentage/.test(n)); set('showCatName', all['chart:data-label-text'] === 'true') }
}
