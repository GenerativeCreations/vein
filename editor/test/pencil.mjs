// The way people get to the editor: the page shows a file, the pencil turns the same page into the editor, a change is made and
// saved. For every kind: the change is there, a file of the kind comes out of it, and a kind the editor cannot write gets a new file
// beside it instead. Then the same from a draft, as after a crash.
// node test/pencil.mjs FILE…   (one or more of every kind in EDITS; a kind without a file is named)
import { start, stop } from './drive.mjs'
import { readFileSync, writeFileSync, mkdtempSync } from 'node:fs'
import { basename, join } from 'node:path'
import { tmpdir } from 'node:os'
const files = process.argv.slice(2), dir = mkdtempSync(join(tmpdir(), 'pencil-')); let bad = 0, n = 0
const ext = (f) => f.replace(/.*\./, '').toLowerCase(), list = (s) => s.split(' ')
const OLD = { doc: 'docx', dot: 'docx', xls: 'xlsx', xlt: 'xlsx', ppt: 'pptx', pps: 'pptx', pot: 'pptx', msg: 'eml', cr2: 'jpg', nef: 'jpg', x3f: 'jpg', heic: 'jpg', heif: 'jpg', obj: 'glb', stl: 'glb', ply: 'glb', fbx: 'glb', blend: 'glb' }
const SHEETS = list('xlsx xlsm xltx xls xlt ods ots csv tsv'), DECKS = list('pptx pptm potx ppsx ppt pps pot odp otp'), SCENES = list('glb gltf vrm obj stl ply fbx blend'), WORDS = list('docx docm dotx doc dot odt ott rtf md markdown mdx eml msg epub svg')
/** What a file is, by its first bytes. Text is nothing of these. */
const magic = (b) => { const s = b.subarray(0, 16).toString('latin1'); for (const [k, v] of Object.entries({ zip: 'PK\x03\x04', old: '\xd0\xcf\x11\xe0', jpg: '\xff\xd8\xff', png: '\x89PNG', pdf: '%PDF', gif: 'GIF8', rtf: '{\\rtf', psd: '8BPS', tif: 'II*\0', tifm: 'MM\0*', glb: 'glTF', webp: 'RIFF', exr: 'v/1\x01', dds: 'DDS ', qoi: 'qoif', hdr: '#?', bmp: 'BM', jxl: '\0\0\0\x0cJXL', jxl2: '\xff\x0a' })) if (s.startsWith(v)) return k.replace(/[m2]$/, ''); return s.slice(4, 8) === 'ftyp' ? 'ftyp' : '' }
async function change(p, e) {
  if (SHEETS.includes(e)) return p.order({ do: 'write', range: 'B2', values: [['Typed here']] })
  if (DECKS.includes(e)) return p.order({ do: 'write', page: 1, set: { add: 'text', x: 100, y: 100 }, text: 'Typed here' })
  if (SCENES.includes(e)) return p.order({ do: 'write', set: { add: 'box' } })
  if (/^(ttf|otf|woff2?)$/.test(e)) return p.order({ do: 'write', set: { family: 'Typed here' } })
  if (e === 'vsdx' || e === 'vstx') return p.order({ do: 'write', text: 'Typed here', set: { add: 'rect' } })
  if (e === 'eml' || e === 'msg' || e === 'epub') return p.order({ do: 'write', text: 'Typed here' })
  if (WORDS.includes(e)) { await p.order({ do: 'pick', end: true }); return p.keyboard.type('Typed here') }
  return p.order({ do: 'write', text: 'Typed here', x: 1, y: 1 })
}
const one = async (p) => {
  for (let f; (f = files.shift());) {
    const name = basename(f), e = ext(f), was = readFileSync(f), want = OLD[e]
    try {
      await p.load(f, name, true, true, 50); if (!(await p.news()).open || (await p.news()).open === 2) { if (/^(heic|heif)$/.test(e)) { console.log('only a Mac can read', name); continue } throw new Error('did not open to look at') }
      if ((await p.news()).dirty) throw new Error('changed while it was only looked at')
      await p.tell({ look: false }); for (let i = 0; i < 200 && (await p.news()).open !== 1; i++) await p.waitForTimeout(50)
      await p.waitForTimeout(100)
      if (!(await p.store()).equals(was)) throw new Error('not the same when nothing was changed')
      await change(p, e); let to = ''
      if (!(await p.news()).dirty) { await p.waitForTimeout(200); if (!(await p.news()).dirty) throw new Error('the change did not arrive') }
      const check = (b, to) => { if (want ? to !== '/' + name.replace(/\.[^.]+$/, '.' + want) : to) throw new Error(`goes to ${to || 'the file itself'}`); const k = magic(b), like = want ? { docx: 'zip', xlsx: 'zip', pptx: 'zip', eml: '', jpg: 'jpg', glb: 'glb' }[want] : magic(was); if (k !== like) throw new Error(`is ${k || 'text'} and should be ${like || 'text'}`); if (b.equals(was)) throw new Error('has no change in it') }
      const store = () => p.store(async () => { const was = (await p.news()).save; await p.tell({ save: 1 }); for (let i = 0; i < 400 && (await p.news()).save === was; i++) await p.waitForTimeout(25); to = await p.tell({ to: 1 }) })
      const b = await store(); check(b, to)
      // The draft Vein keeps is what `save` would have written. After a crash it comes back under the old name.
      const d = join(dir, n + name); writeFileSync(d, b)
      await p.tell({ open: { name, light: true, look: false, back: true } }); const t = b.toString('base64'); for (let i = 0; i < t.length; i += 900000) await p.tell({ part: t.slice(i, i + 900000) }); await p.tell({ done: 1 })
      for (let i = 0; i < 200 && !(await p.news()).open; i++) await p.waitForTimeout(50)
      if (!(await p.news()).dirty) throw new Error('a draft counts as saved')
      const c = await store(); if (want !== 'glb') { try { check(c, to) } catch (x) { throw new Error('from a draft: ' + x.message) } }
      n++
    } catch (x) { bad++; console.log('FAIL', name, String(x).split('\n')[0].slice(0, 200)); p = await p.again() }
  }
}
const fresh = async () => { const p = await start(); p.again = async () => { await p.close(); return fresh() }; return p }
const edits = /const EDITS: str = "([^"]*)"/.exec(readFileSync(new URL('../../edit.blood', import.meta.url), 'utf8'))[1].split(' ').filter((x) => x[0] !== '$').concat(SCENES), none = edits.filter((x) => !files.some((f) => ext(f) === x))
if (none.length) console.log('without a file:', none.join(' '))
try { await Promise.all([0, 1, 2, 3].map(async () => one(await fresh()))) } finally { await stop() }
console.log(n, 'fine,', bad, 'not'); process.exit(bad ? 1 : 0)
