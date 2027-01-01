/**
 * Rich Text there and back, in a browser: node test/openrich.mjs FILE.rtf…
 * `same`: a file saved untouched is the same to the letter, and a word typed in any paragraph changes only the place of that paragraph.
 * `fz`: after random edits, the letter that is read back from the saved file looks as it did in the editor.
 */
import { rtfToDocx } from '../src/rtfin'
import { docxToRtf, newRtf } from '../src/rtfout'
import { Docx } from '../src/docx'
import { EditorState } from 'prosemirror-state'
import { b64, differ, edit, view } from './letters'
const bytes = (s: string) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0)), latin = (b: Uint8Array) => { let s = ''; for (let i = 0; i < b.length; i += 30000) s += String.fromCharCode(...b.subarray(i, i + 30000)); return s }
;(globalThis as any).fz = (s: string, from: number, n: number) => {
  const o = rtfToDocx(bytes(s)), bad: any[] = []; let ok = 0
  for (let seed = from; seed < from + n; seed++) {
    const d = new Docx(o.docx), log: string[] = []; let rtf: Uint8Array | null = null
    try { const docx = d.save(edit(d, seed, log)), want = view(new Docx(docx)); rtf = docxToRtf(o, docx); const diffs = differ(want, view(new Docx(rtfToDocx(rtf).docx))); if (diffs.length) bad.push({ seed, log, diffs, rtf: b64(rtf) }); else ok++ }
    catch (e) { bad.push({ seed, log, diffs: [(e as Error).stack?.slice(0, 600)], rtf: rtf && b64(rtf) }) }
  }
  return { ok, bad }
}
;(globalThis as any).same = (s: string, most = 60) => {
  const b = bytes(s), o = rtfToDocx(b), d = new Docx(o.docx), out: any = { bad: [], spots: 0 }, was = latin(b), t0 = performance.now()
  const diff = (x: Uint8Array) => { const now = latin(x); let i = 0, j = 0; const n = Math.min(was.length, now.length); while (i < n && was[i] === now[i]) i++; while (j < n - i && was[was.length - 1 - j] === now[now.length - 1 - j]) j++; return { at: i, end: was.length - j, old: was.slice(i, was.length - j), now: now.slice(i, now.length - j) } }
  const say = (what: string, q: ReturnType<typeof diff>) => out.bad.push(`${what}\n  - ${q.old.slice(0, 700)}\n  + ${q.now.slice(0, 700)}`)
  const r0 = diff(docxToRtf(o, d.save(d.doc))); out.ms = Math.round(performance.now() - t0); if (r0.old || r0.now) say('untouched', r0)
  const spots: number[] = []; d.doc.descendants((n, p) => { if (n.isTextblock) spots.push(p + n.nodeSize - 1); return true }); out.spots = spots.length
  const step = Math.max(1, Math.floor(spots.length / most)), places = [...o.src.filter(Boolean), ...o.parts.values()]
  for (let k = 0; k < spots.length; k += step) try { const q = diff(docxToRtf(o, d.save(EditorState.create({ doc: d.doc }).tr.insertText(' zebra', spots[k]).doc))); if (!q.now.includes('zebra')) out.bad.push('no zebra at ' + k); else if (!places.some((r) => r.at <= q.at && r.end >= q.end)) say('word at ' + k, q) } catch (e) { out.bad.push(`word at ${k}: ${(e as Error).stack?.slice(0, 500)}`) }
  return out
}
/** A Word file as new Rich Text, read back. */
;(globalThis as any).anew = (s: string) => { const b = bytes(s), lost = new Set<string>(); const rtf = newRtf(b, lost); return { rtf: b64(rtf), lost: [...lost], diffs: differ(view(new Docx(b)), view(new Docx(rtfToDocx(rtf).docx))) } }
