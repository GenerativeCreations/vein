/** Random work on a Visio drawing, checked after every step: see opendraw.mjs. */
import { Board } from '../src/flow'
import { kids } from '../src/ooxml'
import { Visio, type Page } from '../src/visiofile'
import { copies, routed } from '../src/visioedit'
import type { Frame } from '../src/kit'
import { MENU } from '../src/shapes'

const draw = (seed: number) => { let s = seed * 7919 + 13; return () => ((s = (Math.imul(s, 1103515245) + 12345) >>> 0) / 2 ** 32) }
const frame = (said: string[]): Frame => ({ looking: false, say: (t: string) => said.push(t), ask: async () => null, pick: async () => null, touch() {} }) as unknown as Frame
const xml = (f: Visio) => f.pages().map((p) => new XMLSerializer().serializeToString(p.doc) + new XMLSerializer().serializeToString(p.el)).join('\n'), tidy = (t: string) => t.replace(/vf\d+/g, 'vf')
const sum = (f: Visio) => f.pages().map((p) => [f.nameOf(p), f.size(p).map((n) => +n.toFixed(5)), f.all(p).map((s) => [s.id, s.text, ...s.place().map((n) => +n.toFixed(4)), +s.w.toFixed(4), +s.h.toFixed(4), s.v('FillForegnd'), s.v('LinePattern')].join())])
/** What no reader of these files would take. */
function wrong(f: Visio): string[] {
  const out: string[] = [], order = ['Cell', 'Trigger', 'Section', 'Text', 'Data1', 'Data2', 'Data3', 'ForeignData', 'Shapes'], masters = new Set(f.masters().map((m) => m.id)); const ids = f.pages().map((p) => p.id); if (new Set(ids).size < ids.length) out.push('page numbers twice')
  for (const p of f.pages()) {
    const all = [...p.doc.getElementsByTagNameNS('*', 'Shape')], seen = new Set<string>(); for (const s of all) { const i = s.getAttribute('ID')!; if (seen.has(i)) out.push(`shape ${i} twice`); seen.add(i); const m = s.getAttribute('Master'); if (m && !masters.has(m)) out.push(`shape ${i}: no master ${m}`); const o = kids(s).map((c) => order.indexOf(c.localName)); if (o.some((x, k) => k && x < o[k - 1])) out.push(`shape ${i}: parts out of order`); for (const c of s.getElementsByTagNameNS('*', 'Cell')) if (/NaN|Infinity|undefined/.test(c.getAttribute('V') ?? '')) out.push(`shape ${i}: ${c.getAttribute('N')}=${c.getAttribute('V')}`); for (const sec of kids(s).filter((c) => c.localName === 'Section')) { const r = kids(sec).filter((c) => c.localName === 'Row').map((c) => c.getAttribute('IX') ?? c.getAttribute('N')); if (new Set(r).size < r.length) out.push(`shape ${i}: rows twice in ${sec.getAttribute('N')}`) } const ms = s.getAttribute('MasterShape'); if (ms) { let q = s.parentElement; while (q && !q.getAttribute('Master')) q = q.parentElement; if (!q) out.push(`shape ${i}: a part of no master`) } }
    for (const c of f.connects(p)) if (!seen.has(c.from) || !seen.has(c.to)) out.push(`a line hangs on nothing: ${c.from}-${c.to}`)
  } return out
}
function work(B: Board, r: () => number, kinds: number[] | null): string {
  const f = B.file, int = (n: number) => Math.floor(r() * n), some = <T,>(l: T[]): T => l[int(l.length)], all = f.tops(B.page), deep = f.all(B.page), k = f.scale(B.page), pick = (n: number, from = all) => B.pick(Array.from({ length: n }, () => some(from)?.id).filter((x): x is string => !!x)), [w, h] = B.size; let n = kinds ? some(kinds) : int(26); if (!all.length && n !== 17) n = 1
  switch (n) {
    case 0: pick(1 + int(3)); B.edit('', () => B.shift(B.shapes, (r() - 0.5) * 3 * k, (r() - 0.5) * 3 * k)); return `move ${B.picked}`
    case 1: { const v = some(MENU.flatMap(([, l]) => l))[0]; B.addAt(v, [r() * w, r() * h], undefined, r() < 0.5 ? 'New words' : ''); return 'add ' + v }
    case 2: { pick(1, deep); const s = B.shapes[0]; if (!s) return ''; B.edit('', () => f.setRuns(f.real(s), [{ t: 'Said ' + int(99), c: 0, p: 0 }])); return 'say ' + B.picked }
    case 3: { pick(2); const q = B.shapes.filter((s) => !s.one); B.pick(q.map((s) => s.id)); B.join(some(['right', 'straight', 'curved'] as const)); return 'join ' + q.map((s) => s.id) }
    case 4: pick(1 + int(3)); B.remove(); return 'remove'
    case 5: pick(1 + int(2)); B.duplicate(); return 'duplicate ' + B.picked
    case 6: pick(2 + int(3)); B.group(); return 'group ' + B.picked
    case 7: { const g = all.filter((s) => s.kids.length); if (!g.length) return ''; pick(1, g); const i = B.picked + ''; B.ungroup(); return 'ungroup ' + i }
    case 8: pick(1 + int(2)); B.turn(some([90, -90, 180, 37])); return 'turn ' + B.picked
    case 9: pick(1 + int(2)); B.flip(r() < 0.5); return 'flip ' + B.picked
    case 10: { pick(1, deep); const a = some([0.5, 1.5, 2]), b = some([0.6, 1, 1.7]); B.edit('', () => B.scaleAll(B.picked, [1, 1], a, b)); return `scale ${B.picked} ${a} ${b}` }
    case 11: pick(1, deep); B.run('fill', some(['#ff8800', '', '#123456'])); return 'fill ' + B.picked
    case 12: pick(1, deep); B.cells('', () => ({ LineWeight: 2 / 72, LinePattern: int(5), LineColor: '#aa0000', Rounding: 0.1 })); return 'line ' + B.picked
    case 13: pick(1, deep); B.run(some(['bold', 'italic', 'underline'] as const)); B.run('size', '14'); B.run(some(['left', 'center'] as const)); return 'dress ' + B.picked
    case 14: pick(3); B.align(some(['left', 'middle', 'right', 'top'] as const)); return 'align ' + B.picked
    case 15: pick(1); { const o = some(['front', 'back', 'up', 'down'] as const); B.arrange(o); return `${o} ${B.picked}` }
    case 16: { const m = f.masters(); if (!m.length) return ''; const q = some(m); if (!f.tops(q).length) return ''; B.addAt('master:' + q.id, [r() * w, r() * h]); return 'master ' + q.id }
    case 17: B.newPage(r() < 0.5); return 'page'
    case 18: if (f.pages().length < 2) return ''; B.removePage(); return 'remove page'
    case 19: B.go(some(f.pages())); return 'go'
    case 20: { const l = all.filter((s) => routed(s)); if (!l.length) return ''; pick(1, l); B.run('area', some(['right', 'straight', 'curved'])); return 'reroute ' + B.picked }
    case 21: pick(1); B.setLink('https://example.com/?a=1&b=<2>', 'There'); return 'link ' + B.picked
    case 22: { const l = deep.filter((s) => s.rows('Property').length); if (!l.length) return ''; const s = some(l), q = some(s.rows('Property')).id; B.datum(s, q, 'Known ' + int(9)); return `data ${s.id} ${q}` }
    case 23: { const q: Page = B.page; B.edit('', () => { const c = copies(f, q, [some(all)]); B.shift(c, 0.3, 0.3) }); return 'copy' }
    case 24: pick(4); B.spread(r() < 0.5); return 'spread ' + B.picked
    default: B.setSize(w * 1.1, h * 1.1); return 'size'
  }
}
export async function one(b64: string, seed: number, edits: number, kinds: number[] | null) {
  const bytes = Uint8Array.from(atob(b64), (c) => c.charCodeAt(0)), said: string[] = [], B = new Board(bytes, frame(said)), bad: string[] = [], done: string[] = [], r = draw(seed); document.body.replaceChildren(B.el); const first = xml(B.file), had = new Set(wrong(B.file)); let slow = 0, slowest = ''
  for (let i = 0; i < edits; i++) {
    const a = xml(B.file), n = B.rev, t0 = performance.now(), what = work(B, r, kinds); { const t = performance.now() - t0; if (t > slow) { slow = t; slowest = what } } if (!what) { i -= 0.5; continue } done.push(what); const b = xml(B.file); if (what.startsWith('go')) continue
    const live = tidy(B.desk.querySelector('.vpage')!.outerHTML); B.draw(); const whole = tidy(B.desk.querySelector('.vpage')!.outerHTML); if (live !== whole) { let k = 0; while (live[k] === whole[k]) k++; bad.push(`${what}: shown is not what is there: ${live.slice(k - 60, k + 60)} <> ${whole.slice(k - 60, k + 60)}`) }
    if (B.rev !== n && i % 3 < 1) { let m = 0; const steps = B.past.length; while (B.rev !== n && m++ < 6) B.step(true); if (xml(B.file) !== a) { const x = xml(B.file); let k = 0; while (x[k] === a[k]) k++; bad.push(`${what}: undo leaves ${x.slice(k - 80, k + 80)} instead of ${a.slice(k - 80, k + 80)}`) } while (B.past.length < steps && B.next.length) B.step(false); if (xml(B.file) !== b) { const x = xml(B.file); let k = 0; while (x[k] === b[k]) k++; bad.push(`${what}: redo leaves ${x.slice(k - 80, k + 80)} instead of ${b.slice(k - 80, k + 80)}`) } }
    const mixed = [...had].some((x) => /order$/.test(x)); for (const e of wrong(B.file)) if (!had.has(e) && !(mixed && /order$/.test(e))) { had.add(e); bad.push(`${what}: ${e}`) } if (bad.length > 4) break
  }
  const out = B.rev ? B.file.save() : bytes, again = new Visio(out), x = JSON.stringify(sum(B.file)), y = JSON.stringify(sum(again)); if (x !== y) { let k = 0; while (x[k] === y[k]) k++; bad.push(`opened again: ${y.slice(k - 90, k + 60)} instead of ${x.slice(k - 90, k + 60)}`) }
  while (B.past.length) B.step(true); if (xml(B.file) !== first) bad.push('all undone is not what it was'); B.closed = true; B.off(); let s = ''; for (let i = 0; i < out.length; i += 30000) s += String.fromCharCode(...out.subarray(i, i + 30000)); return { bad, done, slow: slowest + ' ' + Math.round(slow), out: btoa(s) }
}
Object.assign(window, { one })
