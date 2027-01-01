/** Tables kept as plain text. A field nobody touched is written back letter for letter. */
import type { ICellData } from '@univerjs/core'
import { extOf, readPlain, writePlain, type Bytes, type Plain } from './kit'

export class Csv {
  plain: Plain
  cells: Record<number, Record<number, ICellData>> = {}
  rows = 0
  cols = 0
  private by: string
  private end: boolean
  constructor(b: Bytes, name: string) {
    this.plain = readPlain(b)
    const t = this.plain.text
    this.by = extOf(name) === 'tsv' ? '\t' : guess(t)
    this.end = !t
    let i = 0, r = 0, c = 0
    while (i < t.length) {
      const from = i
      let v = ''
      if (t[i] === '"') {
        i++
        for (;;) { const q = t.indexOf('"', i); if (q < 0) { v += t.slice(i); i = t.length; break } v += t.slice(i, q); i = q + 1; if (t[i] !== '"') break; v += '"'; i++ }
      }
      while (i < t.length && t[i] !== this.by && t[i] !== '\n') v += t[i++]
      const raw = t.slice(from, i), n = v !== '' && String(Number(v)) === v
      // 1.030 is a number that keeps its last zero.
      const z = !n && /^-?(0|[1-9]\d*)\.\d*0$/.test(v) && v.length < 17
      ;(this.cells[r] ??= {})[c] = { v: n || z ? Number(v) : v, t: n || z ? 2 : 1, custom: { r: raw, v, ...(z && { z: 1 }) } }
      this.cols = Math.max(this.cols, c + 1)
      if (t[i] === '\n') { i++; r++; c = 0; this.end = i === t.length } else if (i < t.length) { i++; c++; if (i === t.length) this.cells[r][c] = { v: '', t: 1, custom: { r: '', v: '' } } }
    }
    this.rows = Object.keys(this.cells).length
  }
  /** `shown` gives what a cell looks like, which is what a date or a sum becomes in plain text. */
  save(cells: Record<number, Record<number, ICellData>>, shown: (r: number, c: number) => string, by = this.by): Bytes {
    const full = (x?: ICellData) => !!x && ((x.custom as { r?: string } | null)?.r !== undefined || (x.v !== null && x.v !== undefined && x.v !== '') || !!x.f)
    const rows = Object.keys(cells).map(Number).filter((r) => Object.values(cells[r] ?? {}).some(full)), last = Math.max(-1, ...rows.slice(-1), ...rows.slice(0, 1))
    const out: string[] = []
    for (let r = 0; r <= last; r++) {
      const row = cells[r] ?? {}, cs = Object.keys(row).map(Number).filter((c) => full(row[c])), n = cs.length ? Math.max(...cs) : -1
      const line: string[] = []
      for (let c = 0; c <= n; c++) {
        const x = row[c], was = x?.custom as { r: string; v: string; z?: number } | null | undefined
        const now = !x ? '' : x.s || x.f || x.t === 3 ? shown(r, c) : x.p?.body ? x.p.body.dataStream.replace(/\r\n$/, '').replace(/\r/g, '\n') : String(x.v ?? '')
        line.push(was && by === this.by && (now === was.v || String(x!.v ?? '') === was.v || (was.z && x!.t === 2 && x!.v === Number(was.v))) ? was.r : /["\n\r]/.test(now) || now.includes(by) ? `"${now.replace(/"/g, '""')}"` : now)
      }
      out.push(line.join(by))
    }
    return writePlain(this.plain, out.join('\n') + (this.end && out.length ? '\n' : ''))
  }
}
function guess(t: string): string {
  const head = t.slice(0, 20000).replace(/"(?:[^"]|"")*"/g, '').split('\n').slice(0, 20).filter(Boolean)
  let best = ',', most = 0
  for (const d of [',', ';', '\t', '|']) { const n = head.map((l) => l.split(d).length - 1), low = Math.min(...n), s = low * 10 + (new Set(n).size === 1 ? 5 : 0); if (low > 0 && s > most) { most = s; best = d } }
  return best
}
