/** What shapes are filled with and the lines around them: OpenDocument's words for it in those of DrawingML. */
import { esc, get, pts, type Odf, type Props } from './odf'
import { kids } from './ooxml'
import { sizeOf } from './picsize'

export const hex = (s: string | undefined) => { const m = /^#([0-9a-f]{6})$/i.exec(s ?? ''); return m ? m[1].toUpperCase() : null }
export const share = (s: string | undefined, d = 100) => { const n = parseFloat(s ?? ''); return isNaN(n) ? d : n }
export type Ink = (color: string | undefined, name?: string, alpha?: number) => string
/** Brings a picture into the file. */
export type Picture = (e: Element | null | undefined) => { id: string; b: Uint8Array } | null
const GRAD = (g: Element, over: number, clear: Element | undefined): string => {
  const style = get(g, 'draw:style') || 'linear', ang = (s: string) => parseFloat(s || '0') / (/[a-z]/.test(s) ? 1 : 10), deg = ang(get(g, 'draw:angle')), edge = share(get(g, 'draw:border'), 0) / 100, own = kids(g).filter((k) => k.nodeName === 'loext:gradient-stop').map((k) => ({ at: +get(k, 'svg:offset'), c: hex(get(k, 'loext:color-value')) ?? '000000' }))
  const tint = (c: string, k: string) => { const p = share(get(g, k)) / 100; return p >= 1 ? c : [0, 2, 4].map((i) => Math.round(parseInt(c.slice(i, i + 2), 16) * p).toString(16).padStart(2, '0')).join('').toUpperCase() }
  let st = own.length > 1 ? own : [{ at: 0, c: tint(hex(get(g, 'draw:start-color')) ?? '000000', 'draw:start-intensity') }, { at: 1, c: tint(hex(get(g, 'draw:end-color')) ?? 'FFFFFF', 'draw:end-intensity') }]
  const thin = clear ? kids(clear).filter((k) => k.nodeName === 'loext:opacity-stop').map((k) => ({ at: +get(k, 'svg:offset'), a: +get(k, 'svg:stop-opacity') * 100 })) : []; if (clear && thin.length < 2) thin.push({ at: 0, a: share(get(clear, 'draw:start')) }, { at: 1, a: share(get(clear, 'draw:end')) })
  const dim = (at: number) => { if (!thin.length) return over; let i = thin.findIndex((t) => t.at >= at); if (i < 0) return thin[thin.length - 1].a; if (!i) return thin[0].a; const a = thin[i - 1], z = thin[i]; return a.a + ((z.a - a.a) * (at - a.at)) / (z.at - a.at || 1) }
  if (edge) st = st.map((s) => ({ ...s, at: /linear|axial/.test(style) ? edge + s.at * (1 - edge) : s.at * (1 - edge) }))
  let all = st.map((s) => ({ ...s, a: dim(s.at) })); if (style === 'axial') all = [...all].reverse().map((s) => ({ ...s, at: (1 - s.at) / 2 })).concat(all.map((s) => ({ ...s, at: 0.5 + s.at / 2 }))); if (/radial|ellipsoid|square|rectang/.test(style)) all = [...all].reverse().map((s) => ({ ...s, at: 1 - s.at }))
  const cx = share(get(g, 'draw:cx'), 50) * 1000, cy = share(get(g, 'draw:cy'), 50) * 1000
  return `<a:gradFill rotWithShape="1"><a:gsLst>${all.map((s) => `<a:gs pos="${Math.round(Math.min(1, Math.max(0, s.at)) * 1e5)}"><a:srgbClr val="${s.c}">${s.a < 100 ? `<a:alpha val="${Math.round(s.a * 1000)}"/>` : ''}</a:srgbClr></a:gs>`).join('')}</a:gsLst>${/linear|axial/.test(style) ? `<a:lin ang="${Math.round((((90 - deg) % 360) + 360) % 360 * 60000)}" scaled="0"/>` : `<a:path path="${/square|rect/.test(style) ? 'rect' : 'circle'}"><a:fillToRect l="${cx}" t="${cy}" r="${1e5 - cx}" b="${1e5 - cy}"/></a:path>`}</a:gradFill>`
}
export function fillTo(g: Props, o: Odf, ink: Ink, picture: Picture, or: string): string {
  const f = g['draw:fill'] ?? or, clear = g['draw:opacity-name'] ? o.extra.get('opacity/' + g['draw:opacity-name']) : undefined, a = share(g['draw:opacity'])
  if (f === 'none') return '<a:noFill/>'
  if (f === 'gradient') { const e = o.extra.get('gradient/' + g['draw:fill-gradient-name']); if (e) return GRAD(e, a, clear) }
  if (f === 'bitmap') {
    const e = o.extra.get('fill-image/' + g['draw:fill-image-name']), q = picture(e)
    if (q) {
      const al = a < 100 ? `<a:alphaModFix amt="${Math.round(a * 1000)}"/>` : '', blip = `<a:blip r:embed="${q.id}">${al}</a:blip>`, rep = g['style:repeat'] ?? 'repeat'
      if (rep !== 'repeat') return `<a:blipFill dpi="0" rotWithShape="1">${blip}<a:srcRect/><a:stretch><a:fillRect/></a:stretch></a:blipFill>`
      const n = sizeOf(q.b), w = pts(g['draw:fill-image-width']), h = pts(g['draw:fill-image-height']), k = (v: number | null, own: number) => (v && own ? Math.round((v / own) * 1e5) : 1e5), at = ({ 'top-left': 'tl', top: 't', 'top-right': 'tr', left: 'l', center: 'ctr', right: 'r', 'bottom-left': 'bl', bottom: 'b', 'bottom-right': 'br' } as Record<string, string>)[g['draw:fill-image-ref-point'] ?? ''] ?? 'ctr'
      return `<a:blipFill dpi="0" rotWithShape="1">${blip}<a:srcRect/><a:tile tx="0" ty="0" sx="${k(w, n?.w ?? 0)}" sy="${k(h, n?.h ?? 0)}" flip="none" algn="${at}"/></a:blipFill>`
    }
  }
  if (f === 'hatch') { const e = o.extra.get('hatch/' + g['draw:fill-hatch-name']), c = hex(get(e, 'draw:color')) ?? '000000', r = ((Math.round(parseFloat(get(e, 'draw:rotation') || '0') / (/[a-z]/.test(get(e, 'draw:rotation')) ? 1 : 10)) % 180) + 180) % 180, two = get(e, 'draw:style') !== 'single' && !!get(e, 'draw:style'), prst = two ? (r % 90 > 22 && r % 90 < 68 ? 'openDmnd' : 'smGrid') : r < 23 || r > 157 ? 'ltHorz' : r < 68 ? 'ltUpDiag' : r < 113 ? 'ltVert' : 'ltDnDiag'; return `<a:pattFill prst="${prst}"><a:fgClr><a:srgbClr val="${c}"/></a:fgClr><a:bgClr><a:srgbClr val="${g['draw:fill-hatch-solid'] === 'true' ? hex(g['draw:fill-color']) ?? 'FFFFFF' : 'FFFFFF'}"/></a:bgClr></a:pattFill>` }
  if (clear) { const c = g['draw:fill-color'] ?? '#729fcf', e = o.content.createElement('x'); for (const k of ['style', 'angle', 'border', 'cx', 'cy']) if (clear.hasAttribute('draw:' + k)) e.setAttribute('draw:' + k, get(clear, 'draw:' + k)); e.setAttribute('draw:start-color', c); e.setAttribute('draw:end-color', c); return GRAD(e, 100, clear) }
  return ink(g['draw:fill-color'] ?? '#729fcf', g['~fill'], a)
}
const HEAD = (o: Odf, name: string, w: string | undefined, line: number, tag: string): string => {
  if (!name) return ''; const e = o.extra.get('marker/' + name), n = (get(e, 'draw:display-name') || name).replace(/_20_/g, ' ').toLowerCase(), type = /oval|circle|round/.test(n) ? 'oval' : /diamond|square 45/.test(n) ? 'diamond' : /stealth|concave/.test(n) ? 'stealth' : /open|line arrow|arrow short|^arrow lines?/.test(n) ? 'arrow' : 'triangle', k = (pts(w) ?? 8.5) / Math.max(line, 2), s = k < 2.5 ? 'sm' : k > 4 ? 'lg' : 'med'
  return `<a:${tag} type="${type}" w="${s}" len="${s}"/>`
}
export function lineTo(g: Props, o: Odf, ink: Ink, or: string): string {
  const s = g['draw:stroke'] ?? or; if (s === 'none') return '<a:ln><a:noFill/></a:ln>'
  const w = pts(g['svg:stroke-width']) ?? 0, cap = ({ round: 'rnd', square: 'sq', butt: 'flat' } as Record<string, string>)[g['svg:stroke-linecap'] ?? ''], join = g['draw:stroke-linejoin'], d = s === 'dash' ? o.extra.get('stroke-dash/' + g['draw:stroke-dash']) : undefined; let dash = ''
  if (s === 'dash') {
    const len = (k: string, zero: number) => { const v = get(d, k); return v.endsWith('%') ? parseFloat(v) / 100 : v ? (pts(v) ?? 0) / Math.max(w, 0.75) : zero }, n1 = +(get(d, 'draw:dots1') || 1), l1 = len('draw:dots1-length', 1), n2 = +(get(d, 'draw:dots2') || 0), l2 = len('draw:dots2-length', 1), gap = len('draw:distance', 1), sh = [n1, +l1.toFixed(1), n2, +l2.toFixed(1), +gap.toFixed(1)].join()
    const ready = ({ '1,1,0,1,1': 'sysDot', '1,1,0,1,3': 'dot', '1,3,0,1,1': 'sysDash', '1,4,0,1,3': 'dash', '1,8,0,1,3': 'lgDash', '1,4,1,1,3': 'dashDot', '1,8,1,1,3': 'lgDashDot', '1,8,2,1,3': 'lgDashDotDot', '1,3,1,1,1': 'sysDashDot', '1,3,2,1,1': 'sysDashDotDot' } as Record<string, string>)[sh], q = (x: number) => Math.round(x * 1e5)
    dash = ready ? `<a:prstDash val="${ready}"/>` : `<a:custDash>${Array(Math.min(9, n1)).fill(`<a:ds d="${q(l1 || 1)}" sp="${q(gap)}"/>`).join('')}${Array(Math.min(9, n2)).fill(`<a:ds d="${q(l2 || 1)}" sp="${q(gap)}"/>`).join('')}</a:custDash>`
  }
  return `<a:ln w="${Math.round(w * 12700) || 3175}"${cap ? ` cap="${cap}"` : ''}>${ink(g['svg:stroke-color'] ?? '#3465a4', g['~stroke'], share(g['svg:stroke-opacity']?.replace(/^(0?\.\d+|1)$/, (x) => +x * 100 + '%')))}${dash}${join === 'miter' ? '<a:miter lim="800000"/>' : join === 'bevel' ? '<a:bevel/>' : join === 'round' || join === undefined ? '<a:round/>' : ''}${HEAD(o, g['draw:marker-start'] ?? '', g['draw:marker-start-width'], w, 'headEnd')}${HEAD(o, g['draw:marker-end'] ?? '', g['draw:marker-end-width'], w, 'tailEnd')}</a:ln>`
}
