/** How the words of a slide look: what a paragraph takes from the lists of levels behind it, and what it says itself. */
import { att, kid, kids } from './ooxml'
import { colorIn, css, dml, fillIn, stops, toneOf, type Pics, type Tones } from './dml'
import { parse } from './deck'

export interface Run { size: number; bold: boolean; italic: boolean; under: string; strike: string; color: string; font: string; caps: string; base: number; gap: number; mark: string }
export interface Para { left: number; first: number; align: string; level: number; line: { pct?: number; pt?: number }; before: { pct?: number; pt?: number }; after: { pct?: number; pt?: number }; bullet: string; auto: string; from: number; picture: string; bfont: string; bcolor: string; bsize: number | string; run: Run; rtl: boolean; /** Where tabs stop, from the edge of the box, and how the words stand there. */ tabs: [number, string][]; /** How far apart they stop after the last of those. */ tab: number }
/** Where the looks of a text come from: lists of levels, the plainest first. */
export interface Source { lists: (Element | null)[]; tones: Tones; color?: string | null; font?: string; pics: Pics; scale: number; tight: number; more?: Partial<Run> }

const font = (f: string | null, t: Tones) => (f === null ? null : f.startsWith('+mj') ? t.theme.major : f.startsWith('+mn') ? t.theme.minor : f)
const flag = (v: string | null, was: boolean) => (v === null ? was : v === '1' || v === 'true')
const RUN0: Run = { size: 18, bold: false, italic: false, under: 'none', strike: 'noStrike', color: '#000000', font: 'Calibri', caps: 'none', base: 0, gap: 0, mark: '' }

export function readRun(e: Element | null, r: Run, t: Tones): Run {
  if (!e) return r
  const f = fillIn(e), n = (k: string) => att(e, k), hl = kid(e, 'highlight'), link = kid(e, 'hlinkClick')
  const tone = f?.localName === 'gradFill' ? stops(f, t)[0]?.tone ?? null : f?.localName === 'solidFill' ? toneOf(colorIn(f), t) : null
  return {
    size: n('sz') ? +n('sz')! / 100 : r.size, bold: flag(n('b'), r.bold), italic: flag(n('i'), r.italic), under: n('u') ?? (link ? 'sng' : r.under), strike: n('strike') ?? r.strike, color: link ? css(toneOf(dmlScheme('hlink'), t)) : f?.localName === 'noFill' ? 'transparent' : tone ? css(tone) : r.color,
    font: font(att(kid(e, 'latin'), 'typeface'), t) ?? r.font, caps: n('cap') ?? r.caps, base: n('baseline') ? +n('baseline')! / 1e5 : r.base, gap: n('spc') ? +n('spc')! / 100 : r.gap, mark: hl ? css(toneOf(colorIn(hl), t), '') : r.mark,
  }
}
let scheme: Document | null = null
const dmlScheme = (v: string) => dml((scheme ??= parse('<x/>')), 'schemeClr', { val: v })
const amount = (e: Element | null, was: { pct?: number; pt?: number }) => { const p = att(kid(e, 'spcPct'), 'val'), q = att(kid(e, 'spcPts'), 'val'); return p ? { pct: /%/.test(p) ? parseFloat(p) / 100 : +p / 1e5 } : q ? { pt: +q / 100 } : was }
function readPara(e: Element | null, p: Para, t: Tones): Para {
  if (!e) return p
  const n = (k: string) => att(e, k), q: Para = { ...p, left: n('marL') ? +n('marL')! / 9525 : p.left, first: n('indent') ? +n('indent')! / 9525 : p.first, align: n('algn') ?? p.align, rtl: flag(n('rtl'), p.rtl), line: amount(kid(e, 'lnSpc'), p.line), before: amount(kid(e, 'spcBef'), p.before), after: amount(kid(e, 'spcAft'), p.after), tab: +(n('defTabSz') ?? 0) / 9525 || p.tab }
  for (const k of kids(e)) switch (k.localName) {
    case 'buNone': q.bullet = q.auto = q.picture = ''; break
    case 'buChar': q.bullet = att(k, 'char') ?? '•'; q.auto = q.picture = ''; break
    case 'buAutoNum': q.auto = att(k, 'type') ?? 'arabicPeriod'; q.from = +(att(k, 'startAt') ?? 1); q.bullet = q.picture = ''; break
    case 'buBlip': q.picture = att(kid(k, 'blip'), 'embed') ?? ''; q.bullet = q.auto = ''; break
    case 'buFont': q.bfont = font(att(k, 'typeface'), t) ?? ''; break
    case 'buFontTx': q.bfont = ''; break
    case 'buClr': q.bcolor = css(toneOf(colorIn(k), t), ''); break
    case 'buClrTx': q.bcolor = ''; break
    case 'buSzPct': q.bsize = +(att(k, 'val') ?? 1e5) / 1e5; break
    case 'buSzPts': q.bsize = +(att(k, 'val') ?? 1800) / 100 + 'pt'; break
    case 'buSzTx': q.bsize = 1; break
    case 'tabLst': q.tabs = kids(k).map((x): [number, string] => [+(att(x, 'pos') ?? 0) / 9525, att(x, 'algn') ?? 'l']).sort((a, b) => a[0] - b[0]); break
    case 'defRPr': q.run = readRun(k, q.run, t)
  }
  return q
}
const memo = new WeakMap<Source, Para[]>()
/** How a paragraph of a level looks before it says anything itself. */
export function level(s: Source, n: number): Para {
  let all = memo.get(s)
  if (!all) memo.set(s, (all = []))
  return (all[n] ??= (() => {
    let p: Para = { left: 0, first: 0, align: 'l', level: n, line: { pct: 1 }, before: { pt: 0 }, after: { pt: 0 }, bullet: '', auto: '', from: 1, picture: '', bfont: '', bcolor: '', bsize: 1, rtl: false, tabs: [], tab: 96, run: { ...RUN0, font: s.font ?? s.tones.theme.minor, color: css(toneOf(dmlScheme('tx1'), s.tones)) } }
    for (const l of s.lists) { p = readPara(kid(l, 'defPPr'), p, s.tones); p = readPara(kid(l, `lvl${n + 1}pPr`), p, s.tones) }
    if (s.color) p = { ...p, run: { ...p.run, color: s.color } }
    if (s.more) p = { ...p, run: { ...p.run, ...s.more } }
    return p
  })())
}
export const paraOf = (pPr: Element | null, s: Source): Para => readPara(pPr, level(s, Math.min(8, +(att(pPr, 'lvl') ?? 0))), s.tones)
