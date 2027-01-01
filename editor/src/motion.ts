/** How slides change into one another, and how things on them come, go and move. */
import { NS, att, deep, kid, kids } from './ooxml'
import { el, P, piece } from './deck'

const ROOT = 'cSld clrMapOvr transition AlternateContent timing extLst'.split(' ')
const P14 = 'http://schemas.microsoft.com/office/powerpoint/2010/main', MC = 'http://schemas.openxmlformats.org/markup-compatibility/2006'
export interface Change { kind: string; dir: string; ms: number; click: boolean; after: number | null }
export const CHANGES: [string, string][] = [['', 'None'], ['fade', 'Fade'], ['push', 'Push'], ['wipe', 'Wipe'], ['cover', 'Cover'], ['pull', 'Uncover'], ['split', 'Split'], ['circle', 'Circle'], ['zoom', 'Zoom'], ['cut', 'Cut'], ['dissolve', 'Dissolve']]
const holder = (root: Element) => kids(root).find((k) => k.localName === 'transition' || (k.localName === 'AlternateContent' && deep(k, 'transition').length)) ?? null

export function readChange(d: Document): Change {
  const o = holder(d.documentElement), t = o?.localName === 'transition' ? o : deep(o, 'transition')[0]
  if (!t) return { kind: '', dir: '', ms: 700, click: true, after: null }
  const k = kids(t).find((x) => x.localName !== 'sndAc' && x.localName !== 'extLst'), dur = t.getAttributeNS(P14, 'dur')
  return { kind: k?.localName ?? 'fade', dir: att(k, 'dir') ?? att(k, 'orient') ?? '', ms: dur ? +dur : { slow: 2000, med: 1000, fast: 500 }[att(t, 'spd') ?? 'fast'] ?? 500, click: att(t, 'advClick') !== '0', after: att(t, 'advTm') === null ? null : +att(t, 'advTm')! }
}
export function writeChange(d: Document, c: Change) {
  const root = d.documentElement, old = holder(root), was = readChange(d)
  // The kind stays as the file has it, with all it says, as long as only the timing changes.
  const inner = old && was.kind === c.kind && was.dir === c.dir ? kids(deep(old, 'transition').concat(old.localName === 'transition' ? [old] : []).pop()!).map((k) => k.cloneNode(true) as Element) : c.kind && c.kind !== 'cut' ? [el(d, c.kind, /^(push|wipe|cover|pull)$/.test(c.kind) ? { dir: c.dir || 'l' } : c.kind === 'split' ? { orient: 'horz', dir: 'out' } : {})] : c.kind ? [el(d, 'cut')] : []
  old?.remove()
  if (!c.kind && c.click && c.after === null) return
  const t = (own: boolean) => { const e = el(d, 'transition', { spd: c.ms > 1400 ? 'slow' : c.ms > 700 ? 'med' : 'fast', advClick: c.click ? undefined : '0', advTm: c.after === null ? undefined : Math.round(c.after) }, ...inner.map((k) => k.cloneNode(true) as Element)); if (own) e.setAttributeNS(P14, 'p14:dur', String(Math.round(c.ms))); return e }
  const a = d.createElementNS(MC, 'mc:AlternateContent'), ch = d.createElementNS(MC, 'mc:Choice'), fb = d.createElementNS(MC, 'mc:Fallback')
  ch.setAttribute('xmlns:p14', P14); ch.setAttribute('Requires', 'p14'); ch.append(t(true)); fb.append(t(false)); a.append(ch, fb)
  put(root, a, 'transition')
}
function put(root: Element, e: Element, as = e.localName) { const at = ROOT.indexOf(as); root.insertBefore(e, kids(root).find((k) => ROOT.indexOf(k.localName) > at && !(k.localName === 'AlternateContent' && as === 'transition')) ?? null) }

// ---- animations

export type Start = 'click' | 'with' | 'after'
export interface Motion { el: Element; spid: string; /** From this paragraph to that one, when it is not the whole thing. */ paras?: [number, number]; cls: string; preset: number; sub: number; start: Start; ms: number; delay: number }
export const EFFECTS: [string, string][] = [['entr 1', 'Appear'], ['entr 10', 'Fade in'], ['entr 2', 'Fly in'], ['entr 22', 'Wipe in'], ['entr 23', 'Zoom in'], ['emph 6', 'Grow'], ['emph 8', 'Spin'], ['exit 1', 'Disappear'], ['exit 10', 'Fade out'], ['exit 2', 'Fly out'], ['exit 22', 'Wipe out'], ['exit 23', 'Zoom out']]
export const effectName = (m: { cls: string; preset: number }) => EFFECTS.find(([k]) => k === `${m.cls} ${m.preset}`)?.[1] ?? ({ entr: 'Comes in', exit: 'Goes out', emph: 'Stands out', path: 'Moves along a path', mediacall: 'Plays' } as Record<string, string>)[m.cls] ?? 'Animation'
const main = (d: Document) => deep(kid(d.documentElement, 'timing'), 'cTn').find((e) => e.getAttribute('nodeType') === 'mainSeq') ?? null
export function motions(d: Document): Motion[] {
  const m = main(d); if (!m) return []
  const out: Motion[] = []
  for (const c of deep(m, 'cTn')) {
    const node = c.getAttribute('nodeType') ?? '', cls = c.getAttribute('presetClass')
    if (!cls || !/Effect$/.test(node)) continue
    const tgt = deep(c, 'spTgt')[0], rg = deep(tgt, 'pRg')[0]
    out.push({ el: c.parentElement!, spid: att(tgt, 'spid') ?? '', ...(rg && { paras: [+(att(rg, 'st') ?? 0), +(att(rg, 'end') ?? 0)] as [number, number] }), cls, preset: +(c.getAttribute('presetID') ?? 0), sub: +(c.getAttribute('presetSubtype') ?? 0), start: node === 'clickEffect' ? 'click' : node === 'withEffect' ? 'with' : 'after', ms: Math.max(0, ...deep(kid(c, 'childTnLst'), 'cTn').map((x) => +(x.getAttribute('dur') ?? 0) || 0)), delay: +(att(kid(kid(c, 'stCondLst'), 'cond'), 'delay') ?? 0) || 0 })
  }
  return out
}
/** Writes the list back in its order. Effects made elsewhere are moved whole. */
export function setMotions(d: Document, list: Motion[]) {
  const root = d.documentElement; let t = kid(root, 'timing')
  if (!list.length) { const m = main(d); if (m) { const seq = m.parentElement!; seq.remove() } if (t && !deep(t, 'seq').length && !deep(t, 'video').length && !deep(t, 'audio').length) t.remove(); else builds(d, list); return }
  if (!t) { t = piece(d, '<p:timing><p:tnLst><p:par><p:cTn id="1" dur="indefinite" restart="never" nodeType="tmRoot"><p:childTnLst/></p:cTn></p:par></p:tnLst></p:timing>'); put(root, t) }
  let m = main(d)
  if (!m) { const top = deep(t, 'childTnLst')[0]; top.prepend(piece(d, '<p:seq concurrent="1" nextAc="seek"><p:cTn id="2" dur="indefinite" nodeType="mainSeq"><p:childTnLst/></p:cTn><p:prevCondLst><p:cond evt="onPrev" delay="0"><p:tgtEl><p:sldTgt/></p:tgtEl></p:cond></p:prevCondLst><p:nextCondLst><p:cond evt="onNext" delay="0"><p:tgtEl><p:sldTgt/></p:tgtEl></p:cond></p:nextCondLst></p:seq>')); m = main(d)! }
  const own = list.map((x) => { x.el.remove(); return x.el }), all = kid(m, 'childTnLst')!; all.replaceChildren()
  let inner: Element | null = null, block: Element | null = null, at = 0, until = 0
  list.forEach((x, i) => {
    const c = kid(own[i], 'cTn')!; c.setAttribute('nodeType', x.start === 'click' ? 'clickEffect' : x.start === 'with' ? 'withEffect' : 'afterEffect')
    if (x.start === 'click' || !block) {
      const b = piece(d, `<p:par><p:cTn id="0" fill="hold"><p:stCondLst><p:cond delay="indefinite"/>${x.start === 'click' ? '' : '<p:cond evt="onBegin" delay="0"><p:tn val="MAIN"/></p:cond>'}</p:stCondLst><p:childTnLst/></p:cTn></p:par>`)
      all.append(b); block = deep(b, 'childTnLst')[0]; inner = null; at = until = 0
    }
    if (x.start === 'after' && inner) { at = until; inner = null }
    if (!inner) { const b = piece(d, `<p:par><p:cTn id="0" fill="hold"><p:stCondLst><p:cond delay="${at}"/></p:stCondLst><p:childTnLst/></p:cTn></p:par>`); block.append(b); inner = deep(b, 'childTnLst')[0] }
    until = Math.max(until, at + x.delay + x.ms); inner.append(own[i])
  })
  // Numbers run through the whole tree.
  const map = new Map<string, string>(); let n = 0
  for (const c of deep(t, 'cTn')) { const o = c.getAttribute('id') ?? ''; c.setAttribute('id', String(++n)); if (o !== '0') map.set(o, String(n)) }
  for (const v of deep(t, 'tn')) v.setAttribute('val', v.getAttribute('val') === 'MAIN' ? m.getAttribute('id')! : map.get(v.getAttribute('val') ?? '') ?? v.getAttribute('val')!)
  builds(d, list)
}
function builds(d: Document, list: Motion[]) {
  const t = kid(d.documentElement, 'timing'); if (!t) return
  let b = kid(t, 'bldLst'); const used = new Set(list.map((x) => x.spid + '|' + (kid(x.el, 'cTn')?.getAttribute('grpId') ?? '')))
  for (const e of kids(b)) if (!used.has(`${e.getAttribute('spid')}|${e.getAttribute('grpId')}`)) e.remove()
  for (const x of list) {
    const c = kid(x.el, 'cTn'), g = c?.getAttribute('grpId'); if (g === null || g === undefined || x.paras) continue
    if (kids(b).some((e) => e.getAttribute('spid') === x.spid && e.getAttribute('grpId') === g)) continue
    const nvp = deep(d.documentElement, 'cNvPr').find((e) => e.getAttribute('id') === x.spid), sp = nvp?.parentElement?.parentElement
    if (sp?.localName !== 'sp') { c!.removeAttribute('grpId'); continue }
    if (!b) { b = el(d, 'bldLst'); const next = kid(t, 'extLst'); t.insertBefore(b, next) }
    b.append(el(d, 'bldP', { spid: x.spid, grpId: g, animBg: '1' }))
  }
  if (b && !b.childElementCount) b.remove()
}
/** Things that are gone take their animations with them. */
export function clearMotions(d: Document, ids: Set<string>) {
  const all = motions(d), left = all.filter((m) => !ids.has(m.spid))
  if (left.length !== all.length) setMotions(d, left)
  for (const s of deep(kid(d.documentElement, 'timing'), 'spTgt')) if (ids.has(s.getAttribute('spid') ?? '')) { let e: Element | null = s; while (e && !/^(video|audio|seq|par|cmd)$/.test(e.localName)) e = e.parentElement; e?.remove() }
}
const SIDES: Record<number, [string, string]> = { 1: ['ppt_x', '0-#ppt_h/2'], 2: ['1+#ppt_w/2', 'ppt_y'], 4: ['ppt_x', '1+#ppt_h/2'], 8: ['0-#ppt_w/2', 'ppt_y'] }
export function newMotion(d: Document, spid: string, effect: string, start: Start = 'click', ms = 500, delay = 0, sub?: number): Motion {
  const [cls, id] = effect.split(' '), n = +id, out = cls === 'exit', S = sub ?? (n === 2 ? 4 : n === 22 ? 8 : n === 23 ? (out ? 32 : 16) : 0)
  const to = (more = '') => `<p:cBhvr${more}><p:cTn id="0" dur="${ms}" fill="hold"/><p:tgtEl><p:spTgt spid="${spid}"/></p:tgtEl>`, plainTo = to().replace(' fill="hold"', '')
  const vis = (v: string, wait = 0) => `<p:set><p:cBhvr><p:cTn id="0" dur="1" fill="hold"><p:stCondLst><p:cond delay="${wait}"/></p:stCondLst></p:cTn><p:tgtEl><p:spTgt spid="${spid}"/></p:tgtEl><p:attrNameLst><p:attrName>style.visibility</p:attrName></p:attrNameLst></p:cBhvr><p:to><p:strVal val="${v}"/></p:to></p:set>`
  const anim = (a: string, from: string, till: string) => `<p:anim calcmode="lin" valueType="num">${to(' additive="base"')}<p:attrNameLst><p:attrName>${a}</p:attrName></p:attrNameLst></p:cBhvr><p:tavLst><p:tav tm="0"><p:val>${from}</p:val></p:tav><p:tav tm="100000"><p:val>${till}</p:val></p:tav></p:tavLst></p:anim>`, str = (s: string) => `<p:strVal val="${/^#|^[01]/.test(s) ? s : '#' + s}"/>`, flt = (s: string) => (s === '0' ? '<p:fltVal val="0"/>' : `<p:strVal val="#${s}"/>`)
  const filter = (f: string) => `<p:animEffect transition="${out ? 'out' : 'in'}" filter="${f}">${plainTo}</p:cBhvr></p:animEffect>`, way = (x: string, y: string) => (out ? [y, x] : [x, y]), [sx, sy] = SIDES[S] ?? SIDES[4]
  const body = n === 10 ? filter('fade') : n === 22 ? filter(`wipe(${{ 1: 'up', 2: 'right', 4: 'down', 8: 'left' }[S] ?? 'left'})`)
    : n === 2 ? anim('ppt_x', ...(way(str(sx), str('ppt_x')) as [string, string])) + anim('ppt_y', ...(way(str(sy), str('ppt_y')) as [string, string]))
    : n === 23 ? anim('ppt_w', ...(way(flt('0'), flt('ppt_w')) as [string, string])) + anim('ppt_h', ...(way(flt('0'), flt('ppt_h')) as [string, string]))
    : cls === 'emph' && n === 6 ? `<p:animScale>${to()}</p:cBhvr><p:by x="150000" y="150000"/></p:animScale>` : cls === 'emph' ? `<p:animRot by="21600000">${to()}<p:attrNameLst><p:attrName>r</p:attrName></p:attrNameLst></p:cBhvr></p:animRot>` : ''
  const e = piece(d, `<p:par><p:cTn id="0" presetID="${n}" presetClass="${cls}" presetSubtype="${S}" fill="hold" grpId="0" nodeType="clickEffect"><p:stCondLst><p:cond delay="${delay}"/></p:stCondLst><p:childTnLst>${out ? body + vis('hidden', Math.max(0, ms - 1)) : cls === 'entr' ? vis('visible') + body : body}</p:childTnLst></p:cTn></p:par>`)
  return { el: e, spid, cls, preset: n, sub: S, start, ms: n === 1 ? 1 : ms, delay }
}
void NS; void P
