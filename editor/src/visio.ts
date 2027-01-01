/** Visio drawings (.vsdx) as pictures, one under the other. Visio measures in inches from the lower left corner. */
import { Package, kids } from './ooxml'
import { svg } from './open'
import { shown } from './meta'

const A = (e: Element | undefined, n: string) => e?.getAttribute(n) ?? ''
type Cells = Map<string, string>
interface Shape { el: Element; cells: Cells; geos: { cells: Cells; rows: { t: string; c: Cells }[]; off: boolean }[]; chars: Cells[]; pars: Cells[]; text: Element | undefined; kids: Element[]; base: Map<string, Element> | null; master: string }
const cellsOf = (e: Element): Cells => new Map(kids(e).filter((c) => c.localName === 'Cell').map((c) => [A(c, 'N'), A(c, 'V')]))
const INDEX = ['#000', '#fff', '#f00', '#0f0', '#00f', '#ff0', '#f0f', '#0ff', '#800000', '#008000', '#000080', '#808000', '#800080', '#008080', '#c0c0c0', '#e6e6e6', '#cdcdcd', '#b3b3b3', '#9a9a9a', '#808080', '#666', '#4d4d4d', '#333', '#1a1a1a']

export function vsdx(b: Uint8Array): { w: number; h: number; slides: HTMLElement[] } {
  const z = new Package(b), doc = z.order.find((p) => /visio\/document\.xml$/i.test(p)), list = doc && z.xml('visio/pages/pages.xml'); if (!doc || !list) throw new Error('This is not a Visio drawing, or it is damaged.')
  const styles = new Map<string, Cells>(), ups = new Map<string, Element>(), names = new Map<string, string>()
  for (const s of z.xml(doc)!.getElementsByTagName('*')) { if (s.localName === 'StyleSheet') { styles.set(A(s, 'ID'), cellsOf(s)); ups.set(A(s, 'ID'), s) } else if (s.localName === 'ColorEntry') INDEX[Number(A(s, 'IX'))] = A(s, 'RGB') } void names
  const style = (id: string, n: string, what: string, deep = 0): string => { const s = styles.get(id); if (!s || deep > 15) return ''; const v = s.get(n); if (v && v !== 'Themed') return v; const up = A(ups.get(id), what); return up && up !== id ? style(up, n, what, deep + 1) : v ?? '' }
  // Shapes drawn from a stencil say only what differs from it.
  const masters = new Map<string, Map<string, Element>>(), firsts = new Map<string, Element>(), mx = z.xml('visio/masters/masters.xml'), mr = z.has('visio/masters/masters.xml') ? z.rels('visio/masters/masters.xml') : new Map()
  if (mx) for (const m of kids(mx.documentElement)) { const r = kids(m).find((e) => e.localName === 'Rel'), d = r && z.xml(mr.get(r.getAttribute('r:id') ?? '')?.target ?? ''); if (!d) continue; const all = new Map<string, Element>(); for (const s of d.getElementsByTagName('*')) if (s.localName === 'Shape') { if (!all.size) firsts.set(A(m, 'ID'), s); all.set(A(s, 'ID'), s) } masters.set(A(m, 'ID'), all) }
  const colors: string[] = []; const th = z.order.find((p) => /visio\/theme\/theme1\.xml$/i.test(p)); if (th) { const cs = [...z.xml(th)!.getElementsByTagName('*')].find((e) => e.localName === 'clrScheme'); if (cs) for (const c of kids(cs)) { const k = kids(c)[0]; colors.push('#' + (A(k, 'lastClr') || A(k, 'val'))) } }
  const read = (el: Element, from: Map<string, Element> | null): Shape => {
    const mid = A(el, 'Master'), own = mid ? masters.get(mid) ?? null : from, like = mid ? firsts.get(mid) : A(el, 'MasterShape') ? from?.get(A(el, 'MasterShape')) : undefined, up = like && like !== el ? read(like, own) : null, cells = new Map(up?.cells), geos = new Map<string, { cells: Cells; rows: { t: string; c: Cells }[]; off: boolean }>(), chars = [...(up?.chars ?? [])], pars = [...(up?.pars ?? [])]; up?.geos.forEach((g, i) => geos.set(String(i), g))
    for (const [k, v] of cellsOf(el)) cells.set(k, v)
    for (const s of kids(el)) if (s.localName === 'Section') { const n = A(s, 'N')
      if (n === 'Geometry') { const ix = A(s, 'IX') || String(geos.size), was = geos.get(ix), rows = new Map((was?.rows ?? []).map((r, i) => [String(i + 1), r])); for (const r of kids(s).filter((x) => x.localName === 'Row')) { const i = A(r, 'IX'), o = rows.get(i); if (A(r, 'Del') === '1') { rows.delete(i); continue } rows.set(i, { t: A(r, 'T') || o?.t || '', c: new Map([...(o?.c ?? []), ...cellsOf(r)]) }) } geos.set(ix, { cells: new Map([...(was?.cells ?? []), ...cellsOf(s)]), rows: [...rows.entries()].sort((a, c) => Number(a[0]) - Number(c[0])).map((x) => x[1]), off: A(s, 'Del') === '1' }) }
      if (n === 'Character' || n === 'Paragraph') for (const r of kids(s).filter((x) => x.localName === 'Row')) { const i = Number(A(r, 'IX')), t = n === 'Character' ? chars : pars; if (i < 1000) t[i] = new Map([...(t[i] ?? t[0] ?? []), ...cellsOf(r)]) } }
    const group = kids(el).find((e) => e.localName === 'Shapes'), up2 = up?.kids ?? []
    for (const k of ['LineStyle', 'FillStyle', 'TextStyle']) cells.set('~' + k, A(el, k) || up?.cells.get('~' + k) || '')
    return { el, cells, geos: [...geos.values()].filter((g) => !g.off), chars, pars, text: kids(el).find((e) => e.localName === 'Text') ?? up?.text, kids: group ? kids(group) : up2, base: own, master: mid }
  }
  const pages: HTMLElement[] = [], rels = z.rels('visio/pages/pages.xml'); let W = 800, H = 600
  for (const p of kids(list.documentElement)) {
    const sheet = kids(p).find((e) => e.localName === 'PageSheet'), c = sheet ? cellsOf(sheet) : new Map<string, string>(), pw = Number(c.get('PageWidth') ?? 8.5) || 8.5, ph = Number(c.get('PageHeight') ?? 11) || 11, r = kids(p).find((e) => e.localName === 'Rel'), part = rels.get(r?.getAttribute('r:id') ?? '')?.target, x = part && z.xml(part); if (!x) continue
    if (A(p, 'Background') === '1' && kids(list.documentElement).length > 1) continue
    const pr = z.rels(part), root = svg('svg', { viewBox: `0 0 ${pw * 96} ${ph * 96}`, width: pw * 96, height: ph * 96 }); let marks = 0
    const draw = (el: Element, into: Element, from: Map<string, Element> | null, top: number) => {
      const s = read(el, from), n = (k: string, d = 0) => { const v = Number(s.cells.get(k)); return Number.isFinite(v) && s.cells.has(k) ? v : d }, w = n('Width'), hh = n('Height'), px = n('PinX'), py = n('PinY'), lx = n('LocPinX', w / 2), ly = n('LocPinY', hh / 2), a = n('Angle')
      const dress = (k: string, by: string, d: string) => { const v = s.cells.get(k); return v && v !== 'Themed' && v !== 'Inh' ? v : style(s.cells.get('~' + by) ?? '', k, by) || d }, color = (v: string, d: string) => (v.startsWith('#') ? v : v === 'Themed' || v === '' ? d : /^\d+$/.test(v) ? INDEX[Number(v)] ?? d : /^RGB\(/i.test(v) ? v.toLowerCase() : d)
      // The y axis goes up in Visio and down here.
      const g = svg('g', { transform: `translate(${(px - lx) * 96} ${(top - (py - ly) - hh) * 96})` + (a ? ` rotate(${(-a * 180) / Math.PI} ${lx * 96} ${(hh - ly) * 96})` : '') + (n('FlipX') ? ` translate(${w * 96} 0) scale(-1 1)` : '') + (n('FlipY') ? ` translate(0 ${hh * 96}) scale(1 -1)` : '') }); into.append(g)
      if (A(el, 'Type') === 'Foreign' || kids(el).some((e) => e.localName === 'ForeignData')) { const f = kids(el).find((e) => e.localName === 'ForeignData'), t = f && pr.get(kids(f)[0]?.getAttribute('r:id') ?? '')?.target, src = t && z.files[t] && shown(z.files[t], t); if (src) g.append(svg('image', { href: src, x: n('ImgOffsetX') * 96, y: (hh - n('ImgOffsetY') - n('ImgHeight', hh)) * 96, width: n('ImgWidth', w) * 96, height: n('ImgHeight', hh) * 96, preserveAspectRatio: 'none' })) }
      const themed = colors[4] ?? '#5b9bd5', back = color(dress('FillForegnd', 'FillStyle', 'Themed'), s.cells.get('FillForegnd') === 'Themed' || s.master ? themed : '#fff'), line = color(dress('LineColor', 'LineStyle', ''), s.master ? colors[4] ?? '#41719c' : '#000'), lw = Number(dress('LineWeight', 'LineStyle', '0.01')) || 0.01, dash = Number(dress('LinePattern', 'LineStyle', '1')), fillOn = dress('FillPattern', 'FillStyle', '1') !== '0'
      const X = (v: number) => +(v * 96).toFixed(3), Y = (v: number) => +((hh - v) * 96).toFixed(3)
      for (const q of s.geos) {
        if (q.cells.get('NoShow') === '1') continue; const o: string[] = []; let cx = 0, cy = 0
        for (const { t, c } of q.rows) { const v = (k: string) => Number(c.get(k)) || 0, rel = t.startsWith('Rel'), x1 = rel ? v('X') * w : v('X'), y1 = rel ? v('Y') * hh : v('Y')
          switch (t) {
            case 'MoveTo': case 'RelMoveTo': o.push(`M${X(x1)} ${Y(y1)}`); break
            case 'LineTo': case 'RelLineTo': o.push(`L${X(x1)} ${Y(y1)}`); break
            case 'ArcTo': { const bow = v('A'), d = Math.hypot(x1 - cx, y1 - cy); if (Math.abs(bow) < 1e-6 || !d) o.push(`L${X(x1)} ${Y(y1)}`); else { const rad = (d * d / 4 + bow * bow) / (2 * Math.abs(bow)); o.push(`A${X(rad)} ${X(rad)} 0 ${Math.abs(bow) > d / 2 ? 1 : 0} ${bow > 0 ? 0 : 1} ${X(x1)} ${Y(y1)}`) } break }
            case 'EllipticalArcTo': case 'RelEllipticalArcTo': { const mxx = rel ? v('A') * w : v('A'), my = rel ? v('B') * hh : v('B'), ang = v('C'), D = v('D') || 1, T = (px2: number, py2: number) => { const u = px2 * Math.cos(ang) + py2 * Math.sin(ang), k = -px2 * Math.sin(ang) + py2 * Math.cos(ang); return [u / D, k] }, [ax, ay] = T(cx, cy), [bx, by] = T(mxx, my), [ex, ey] = T(x1, y1), dd = 2 * (ax * (by - ey) + bx * (ey - ay) + ex * (ay - by)); if (Math.abs(dd) < 1e-9) { o.push(`L${X(x1)} ${Y(y1)}`); break } const ux = ((ax * ax + ay * ay) * (by - ey) + (bx * bx + by * by) * (ey - ay) + (ex * ex + ey * ey) * (ay - by)) / dd, uy = ((ax * ax + ay * ay) * (ex - bx) + (bx * bx + by * by) * (ax - ex) + (ex * ex + ey * ey) * (bx - ax)) / dd, rad = Math.hypot(ax - ux, ay - uy), turn = (bx - ax) * (ey - ay) - (by - ay) * (ex - ax), a0 = Math.atan2(ay - uy, ax - ux), a1 = Math.atan2(ey - uy, ex - ux), sweep = ((turn > 0 ? a1 - a0 : a0 - a1) + Math.PI * 4) % (Math.PI * 2); o.push(`A${X(rad * D)} ${X(rad)} ${(-ang * 180) / Math.PI} ${sweep > Math.PI ? 1 : 0} ${turn > 0 ? 0 : 1} ${X(x1)} ${Y(y1)}`); break }
            case 'Ellipse': { const rx = Math.hypot(v('A') - v('X'), v('B') - v('Y')), ry = Math.hypot(v('C') - v('X'), v('D') - v('Y')), ang = (-Math.atan2(v('B') - v('Y'), v('A') - v('X')) * 180) / Math.PI, ox = 2 * v('X') - v('A'), oy = 2 * v('Y') - v('B'); o.push(`M${X(v('A'))} ${Y(v('B'))}A${X(rx)} ${X(ry)} ${ang} 1 1 ${X(ox)} ${Y(oy)}A${X(rx)} ${X(ry)} ${ang} 1 1 ${X(v('A'))} ${Y(v('B'))}Z`); break }
            case 'RelCubBezTo': o.push(`C${X(v('A') * w)} ${Y(v('B') * hh)} ${X(v('C') * w)} ${Y(v('D') * hh)} ${X(x1)} ${Y(y1)}`); break
            case 'RelQuadBezTo': o.push(`Q${X(v('A') * w)} ${Y(v('B') * hh)} ${X(x1)} ${Y(y1)}`); break
            case 'PolylineTo': { const f = (c.get('A') ?? '').replace(/^POLYLINE\(|\)$/g, '').split(',').map(Number); for (let i = 2; i + 1 < f.length; i += 2) o.push(`L${X(f[0] === 0 ? f[i] * w : f[i])} ${Y(f[1] === 0 ? f[i + 1] * hh : f[i + 1])}`); o.push(`L${X(x1)} ${Y(y1)}`); break }
            case 'NURBSTo': case 'SplineStart': case 'SplineKnot': { const f = (c.get('E') ?? '').replace(/^NURBS\(|\)$/g, '').split(',').map(Number), pts: number[][] = []; for (let i = 4; i + 3 < f.length; i += 4) pts.push([f[2] === 0 ? f[i] * w : f[i], f[3] === 0 ? f[i + 1] * hh : f[i + 1]]); if (pts.length === 2) o.push(`C${pts.map(([a2, b2]) => X(a2) + ' ' + Y(b2)).join(' ')} ${X(x1)} ${Y(y1)}`); else { for (const [a2, b2] of pts) o.push(`L${X(a2)} ${Y(b2)}`); o.push(`L${X(x1)} ${Y(y1)}`) } break }
            case 'InfiniteLine': o.push(`M${X(v('X'))} ${Y(v('Y'))}L${X(v('A'))} ${Y(v('B'))}`); break
          }
          cx = x1; cy = y1 }
        const d = o.join(''); if (!d || /NaN/.test(d)) continue
        const nofill = q.cells.get('NoFill') === '1' || !fillOn, noline = q.cells.get('NoLine') === '1' || dash === 0, path = svg('path', { d, fill: nofill ? 'none' : back, stroke: noline ? 'none' : line, 'stroke-width': lw * 96, 'stroke-linejoin': 'round' }); if (dash > 1) path.setAttribute('stroke-dasharray', dash === 3 ? '2 3' : dash === 4 ? '8 3 2 3' : '7 4')
        for (const [k, at] of [['EndArrow', 'marker-end'], ['BeginArrow', 'marker-start']]) if (Number(dress(k, 'LineStyle', '0')) > 0 && !noline) { const id = `arrow${pages.length}-${marks++}`; g.append(svg('marker', { id, viewBox: '0 0 10 10', refX: 9, refY: 5, markerWidth: 7, markerHeight: 7, orient: 'auto-start-reverse' }, svg('path', { d: 'M0 0L10 5L0 10Z', fill: line }))); path.setAttribute(at, `url(#${id})`) }
        g.append(path)
      }
      for (const k of s.kids) if (k.localName === 'Shape') draw(k, g, s.base, hh)
      if (s.text && s.text.textContent?.trim() && s.cells.get('HideText') !== '1') {
        const tw = n('TxtWidth', w), t2 = n('TxtHeight', hh), tx = n('TxtPinX', w / 2) - n('TxtLocPinX', tw / 2), ty = n('TxtPinY', hh / 2) - n('TxtLocPinY', t2 / 2), ta = n('TxtAngle'), wide = Math.max(tw * 96, 20), high = Math.max(t2 * 96, 10), f = svg('foreignObject', { x: tx * 96, y: (hh - ty - t2) * 96, width: wide, height: high, style: 'overflow:visible' }); if (ta) f.setAttribute('transform', `rotate(${(-ta * 180) / Math.PI} ${(tx + tw / 2) * 96} ${(hh - ty - t2 / 2) * 96})`)
        const va = dress('VerticalAlign', 'TextStyle', '1'), box = document.createElement('div'), in1 = (c: Cells | undefined, k: string) => { const v = c?.get(k); return v && v !== 'Themed' ? v : style(s.cells.get('~TextStyle') ?? '', k, 'TextStyle') }; box.style.cssText = `display:flex;flex-direction:column;justify-content:${va === '0' ? 'flex-start' : va === '2' ? 'flex-end' : 'center'};height:100%;white-space:pre-wrap;line-height:1.2`
        let ch = s.chars[0], pa = s.pars[0], p = document.createElement('div'); const al = () => { const v = in1(pa, 'HorzAlign') || '1'; p.style.textAlign = v === '0' ? 'left' : v === '2' ? 'right' : v === '3' ? 'justify' : 'center'; box.append(p) }; al()
        for (const q of s.text.childNodes) { if (q.nodeType === 1) { const e = q as Element; if (e.localName === 'cp') ch = s.chars[Number(A(e, 'IX'))] ?? ch; else if (e.localName === 'pp') { pa = s.pars[Number(A(e, 'IX'))] ?? pa; if (!p.textContent) al() } if (e.localName !== 'fld') continue }
          const lines = (q.textContent ?? '').split('\n'); lines.forEach((t, i) => { if (i) { p = document.createElement('div'); al() } if (!t) return; const sp = document.createElement('span'), st = Number(in1(ch, 'Style')) || 0, size = Number(in1(ch, 'Size')) || 0.1111, font = in1(ch, 'Font'); sp.style.cssText = `font-size:${size * 96}px;color:${color(in1(ch, 'Color'), s.master && !s.cells.get('FillForegnd')?.startsWith('#') && s.geos.length && fillOn && !s.geos.every((x) => x.cells.get('NoFill') === '1') ? '#fff' : '#000')};${st & 1 ? 'font-weight:bold;' : ''}${st & 2 ? 'font-style:italic;' : ''}${st & 4 ? 'text-decoration:underline;' : ''}`; if (font && !/^\d+$/.test(font)) sp.style.fontFamily = JSON.stringify(font); sp.textContent = t; p.append(sp) }) }
        if (box.lastChild && !box.lastChild.textContent) box.lastChild.remove()
        f.append(box); g.append(f)
      }
    }
    const top = [...x.documentElement.children].find((e) => e.localName === 'Shapes'); if (top) for (const s of kids(top)) { try { draw(s, root, null, ph) } catch (e) { console.warn('shape', e) } }
    const e = document.createElement('div'); e.className = 'leaflet'; e.style.cssText = `width:${pw * 96}px;height:${ph * 96}px`; e.append(root); pages.push(e); W = Math.max(pages.length > 1 ? W : 0, pw * 96); H = ph * 96
  }
  return { w: W, h: H, slides: pages }
}
