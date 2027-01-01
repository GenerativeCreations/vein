/**
 * OpenDocument letters there and back, in a browser: node test/opendoc.mjs FILE.odt…
 * `same`: a file saved untouched keeps every piece, and a word typed in any paragraph changes that piece alone.
 * `fz`: after random edits, the letter that is read back from the saved file looks as it did in the editor.
 */
import { odtToDocx } from '../src/odtin'
import { docxToOdt } from '../src/odtout'
import { Package, kids } from '../src/ooxml'
import { Docx } from '../src/docx'
import { EditorState } from 'prosemirror-state'
import { b64, differ, edit, view } from './letters'
;(globalThis as any).fz = (s: string, from: number, n: number) => {
  const b = Uint8Array.from(atob(s), (c) => c.charCodeAt(0)), o = odtToDocx(b), bad: any[] = []; let ok = 0
  for (let seed = from; seed < from + n; seed++) {
    const d = new Docx(o.docx), log: string[] = []; let odt: Uint8Array | null = null
    try { const doc = edit(d, seed, log), docx = d.save(doc), want = view(new Docx(docx)); odt = docxToOdt(o, docx); const got = view(new Docx(odtToDocx(odt).docx)); const diffs = differ(want, got); if (diffs.length) bad.push({ seed, log, diffs, odt: b64(odt) }); else ok++ }
    catch (e) { bad.push({ seed, log, diffs: [(e as Error).stack?.slice(0, 600)], odt: odt && b64(odt) }) }
  }
  return { ok, bad }
}
const top = (b: Uint8Array) => { const d = new Package(b).xml('content.xml')!, body = d.getElementsByTagName('office:body')[0].firstElementChild!, ser = (e: Element) => new XMLSerializer().serializeToString(e).replace(/ xmlns:\w+="[^"]*"/g, ''); return { body: kids(body).map(ser), auto: kids(d.getElementsByTagName('office:automatic-styles')[0]).map(ser) } }
;(globalThis as any).same = (s: string) => {
  const b = Uint8Array.from(atob(s), (c) => c.charCodeAt(0)), o = odtToDocx(b), d = new Docx(o.docx), out: any = { bad: [] }, was = top(b)
  const diff = (x: Uint8Array, what: string, most: number) => { const n = top(x), A = was.body, B = n.body; let i = 0, j = 0; while (i < A.length && i < B.length && A[i] === B[i]) i++; while (j < A.length - i && j < B.length - i && A[A.length - 1 - j] === B[B.length - 1 - j]) j++; const a = A.slice(i, A.length - j), c = B.slice(i, B.length - j); if (a.length > most || c.length > most + 1) out.bad.push(`${what}: ${a.length} -> ${c.length} pieces\n  - ${a.join('\n  - ').slice(0, 500)}\n  + ${c.join('\n  + ').slice(0, 500)}`); return { a, c, auto: n.auto.length - was.auto.length } }
  const r0 = docxToOdt(o, d.save(d.doc)); diff(r0, 'untouched', 0); out.same = new Package(r0).text('styles.xml') === new Package(b).text('styles.xml')
  // every paragraph in turn gets a word at its end
  const spots: number[] = []; d.doc.descendants((n, p) => { if (n.isTextblock) spots.push(p + n.nodeSize - 1); return true }); out.spots = spots.length
  const step = Math.max(1, Math.floor(spots.length / 60))
  for (let k = 0; k < spots.length; k += step) { try { const e = EditorState.create({ doc: d.doc }).tr.insertText(' zebra', spots[k]) ; const x = docxToOdt(o, d.save(e.doc)), q = diff(x, 'word at ' + k, 1); if (!q.c.join('').includes('zebra')) out.bad.push('no zebra at ' + k) } catch (e) { out.bad.push(`word at ${k}: ${(e as Error).stack?.slice(0, 500)}`) } }
  return out
}
