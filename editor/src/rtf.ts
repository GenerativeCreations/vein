/** Rich Text files as a page to read. Everything is built as nodes, so nothing in a file can run. */
import { h } from './kit'
import { shown } from './meta'

interface Ink { b: boolean; i: boolean; u: boolean; s: boolean; v: boolean; size: number; color: number; back: number; font: number; up: string; skip: boolean; uc: number; dest: string }
interface Par { al: string; left: number; right: number; first: number; before: number; after: number; table: boolean; page: boolean; edge: Record<string, string> }
const CHARSET: Record<number, string> = { 0: 'windows-1252', 77: 'macintosh', 128: 'shift_jis', 129: 'euc-kr', 134: 'gb18030', 136: 'big5', 161: 'windows-1253', 162: 'windows-1254', 163: 'windows-1258', 177: 'windows-1255', 178: 'windows-1256', 186: 'windows-1257', 204: 'windows-1251', 222: 'windows-874', 238: 'windows-1250' }
const PAGES: Record<number, string> = { 932: 'shift_jis', 936: 'gb18030', 949: 'euc-kr', 950: 'big5', 874: 'windows-874', 10000: 'macintosh', 65001: 'utf-8' }
const WORDS: Record<string, string> = { tab: '\t', line: '\n', emdash: '—', endash: '–', emspace: '\u2003', enspace: '\u2002', qmspace: '\u2005', bullet: '•', lquote: '‘', rquote: '’', ldblquote: '“', rdblquote: '”', '~': '\u00a0', _: '\u2011', '-': '' }
// Parts of the file that are no words of its own. What starts with \* and is not known is left out as well.
const SKIP = new Set('stylesheet info listtable listoverridetable rsidtbl generator themedata colorschememapping latentstyles datastore xmlnstbl header headerl headerr headerf footer footerl footerr footerf footnote annotation fldinst objdata objclass nonshppict filetbl revtbl pntext pntxta pntxtb mmathPr bkmkstart bkmkend atrfstart atrfend atnid atnauthor atndate shpinst'.split(' '))

export function rtf(bytes: Uint8Array): HTMLElement {
  let t = ''; for (let i = 0; i < bytes.length; i += 32768) t += String.fromCharCode(...bytes.subarray(i, i + 32768))
  const out = h('div', { class: 'read' }), fonts = new Map<number, { name: string; set?: number }>(), colors: string[] = []
  let k: Ink = { b: false, i: false, u: false, s: false, v: false, size: 24, color: 0, back: 0, font: 0, up: '', skip: false, uc: 1, dest: '' }, page = 'windows-1252'
  const plainPar = (): Par => ({ al: '', left: 0, right: 0, first: 0, before: 0, after: 0, table: false, page: false, edge: {} })
  let side = '', p = plainPar(), line: (HTMLElement | Text)[] = [], raw: number[] = [], eat = 0, rgb = [0, 0, 0], colored = false, pic: { hex: string; w: number; h: number } | null = null, fontId = 0
  let cells: HTMLElement[] = [], cell: HTMLElement[] = [], edges: number[] = [], table: HTMLTableElement | null = null
  const stack: [Ink, string][] = [], decoders = new Map<string, TextDecoder>()
  const words = (s: string) => {
    // Signs of the old symbol fonts.
    s = s.replace(/[\uf000-\uf0ff]/g, (c) => ({ '\uf0b7': '•', '\uf0a7': '▪', '\uf0d8': '➢', '\uf0fc': '✓', '\uf0a8': '◆' }[c] ?? '•'))
    if (!s || k.skip || k.v) return
    if (k.dest === 'fonttbl') { const f = fonts.get(fontId); if (f) f.name += s; return }
    if (k.dest === 'colortbl') { for (const c of s) if (c === ';') { colors.push(colored ? `rgb(${rgb})` : ''); rgb = [0, 0, 0]; colored = false } return }
    if (k.dest === 'pict') { if (pic) pic.hex += s.replace(/[^0-9a-f]/gi, ''); return }
    const f = fonts.get(k.font)?.name.replace(/[;"]/g, '').trim(), css = [k.b && 'font-weight:bold', k.i && 'font-style:italic', (k.u || k.s) && `text-decoration:${k.u ? 'underline ' : ''}${k.s ? 'line-through' : ''}`, k.size !== 24 && `font-size:${k.size / 2}pt`, colors[k.color] && `color:${colors[k.color]}`, colors[k.back] && `background:${colors[k.back]}`, f && `font-family:"${f}",serif`, k.up && `vertical-align:${k.up};font-size:smaller`].filter(Boolean).join(';')
    line.push(css ? h('span', { style: css }, s) : document.createTextNode(s))
  }
  const flush = () => { if (!raw.length) return; const b = new Uint8Array(raw); raw = []; const set = fonts.get(k.font)?.set, name = (set !== undefined && set !== 0 && set !== 1 && CHARSET[set]) || page; let d = decoders.get(name); if (!d) { try { d = new TextDecoder(name) } catch { d = new TextDecoder('windows-1252') } decoders.set(name, d) } words(d.decode(b)) }
  const endPar = () => {
    const tw = (n: number) => n / 20 + 'pt', css = [p.al && `text-align:${p.al}`, p.left && `margin-left:${tw(p.left)}`, p.right && `margin-right:${tw(p.right)}`, p.first && `text-indent:${tw(p.first)}`, p.before && `margin-top:${tw(p.before)}`, p.after && `margin-bottom:${tw(p.after)}`, ...Object.entries(p.edge).map(([a, b]) => b && `border-${a}:${b}`)].filter(Boolean).join(';')
    const e = h('p', { style: css, class: p.page ? 'fresh' : undefined }, ...line); if (!line.length) e.append(h('br')); line = []; p.page = false
    if (p.table) cell.push(e); else { table = null; out.append(e) }
  }
  const endCell = () => { const e = h('p', { style: p.al ? `text-align:${p.al}` : '' }, ...line); line = []; cells.push(h('td', {}, ...cell, e)); cell = [] }
  const endRow = () => {
    if (!table) out.append(table = h('table')); let last = 0
    cells.forEach((c, i) => { const w = (edges[i] ?? last + 1440) - last; last = edges[i] ?? last + 1440; if (w > 0) c.style.width = w / 20 + 'pt' }); table.append(h('tr', {}, ...cells)); cells = []
  }
  const endPic = () => {
    if (!pic || pic.hex.length < 20) { pic = null; return }
    const b = new Uint8Array(pic.hex.length >> 1); for (let i = 0; i < b.length; i++) b[i] = parseInt(pic.hex.substr(i * 2, 2), 16)
    // A Windows metafile loses its first lines in here.
    let src = shown(b, ''); if (!src && b[0] === 1 && b[2] === 9) { const head = new Uint8Array(22 + b.length), v = new DataView(head.buffer); v.setUint32(0, 0x9ac6cdd7, true); v.setInt16(10, pic.w || 9600, true); v.setInt16(12, pic.h || 7200, true); v.setUint16(14, 1440, true); head.set(b, 22); src = shown(head, '') }
    if (src) line.push(h('img', { src, style: pic.w ? `width:${pic.w / 20}pt;height:${pic.h / 20}pt` : '' })); pic = null
  }
  const word = (w: string, n: number | undefined, star: boolean) => {
    const on = n !== 0
    if (k.dest === 'colortbl') { const at = { red: 0, green: 1, blue: 2 }[w]; if (at !== undefined) { rgb[at] = n ?? 0; colored = true } return }
    if (k.dest === 'fonttbl') { if (w === 'f') { fontId = n ?? 0; fonts.set(fontId, { name: '' }) } else if (w === 'fcharset') { const f = fonts.get(fontId); if (f) f.set = n } else if (star) k.skip = true; return }
    if (w === 'fonttbl' || w === 'colortbl') { k.dest = w; return }
    if (w === 'pict') { k.dest = 'pict'; pic = { hex: '', w: 0, h: 0 }; return }
    if (k.dest === 'pict' && pic) { if (w === 'picwgoal') pic.w = n ?? 0; else if (w === 'pichgoal') pic.h = n ?? 0; if (star) k.skip = true; return }
    if (w === 'shppict' || w === 'fldrslt' || w === 'field') return
    if (SKIP.has(w) || star) { k.skip = true; return }
    if (k.skip) return
    if (w in WORDS) { words(WORDS[w]); return }
    switch (w) {
      case 'ansicpg': page = PAGES[n ?? 1252] ?? `windows-${n}`; break
      case 'mac': page = 'macintosh'; break
      case 'deff': k.font = n ?? 0; break
      case 'par': case 'sect': endPar(); break
      case 'page': case 'pagebb': p.page = on; break
      case 'brdrt': case 'brdrb': case 'brdrl': case 'brdrr': side = { t: 'top', b: 'bottom', l: 'left', r: 'right' }[w[4]]!; break
      case 'brdrs': case 'brdrdb': case 'brdrdot': case 'brdrdash': case 'brdrth': if (side) p.edge[side] = `1px ${w === 'brdrdb' ? 'double' : w === 'brdrdot' ? 'dotted' : w === 'brdrdash' ? 'dashed' : 'solid'}`; break
      case 'brdrw': if (side && p.edge[side]) p.edge[side] = p.edge[side].replace(/^\S+/, Math.max(0.75, (n ?? 15) / 20) + 'pt'); break
      case 'brdrcf': if (side && p.edge[side]) p.edge[side] += ' ' + (colors[n ?? 0] || '#000'); break
      case 'trbrdrt': case 'trbrdrl': case 'trbrdrb': case 'trbrdrr': case 'trbrdrh': case 'trbrdrv': case 'clbrdrt': case 'clbrdrl': case 'clbrdrb': case 'clbrdrr': case 'box': side = ''; break
      case 'cell': endCell(); break
      case 'row': endRow(); break
      case 'nestcell': words('\t'); break
      case 'nestrow': endPar(); break
      case 'trowd': edges = []; break
      case 'cellx': edges.push(n ?? 0); break
      case 'intbl': p.table = true; break
      case 'pard': { const q = p.page; p = plainPar(); p.page = q; break }
      case 'plain': Object.assign(k, { b: false, i: false, u: false, s: false, v: false, size: 24, color: 0, back: 0, up: '' }); break
      case 'b': k.b = on; break
      case 'i': k.i = on; break
      case 'ul': k.u = on; break
      case 'ulnone': k.u = false; break
      case 'strike': k.s = on; break
      case 'v': k.v = on; break
      case 'fs': k.size = n ?? 24; break
      case 'cf': k.color = n ?? 0; break
      case 'cb': case 'highlight': case 'chcbpat': k.back = n ?? 0; break
      case 'f': k.font = n ?? 0; break
      case 'super': k.up = 'super'; break
      case 'sub': k.up = 'sub'; break
      case 'nosupersub': k.up = ''; break
      case 'qc': p.al = 'center'; break
      case 'qr': p.al = 'right'; break
      case 'qj': p.al = 'justify'; break
      case 'ql': p.al = ''; break
      case 'li': case 'lin': p.left = n ?? 0; break
      case 'ri': case 'rin': p.right = n ?? 0; break
      case 'fi': p.first = n ?? 0; break
      case 'sb': p.before = n ?? 0; break
      case 'sa': p.after = n ?? 0; break
      case 'uc': k.uc = n ?? 1; break
      case 'u': words(String.fromCharCode(((n ?? 63) + 65536) % 65536)); eat = k.uc; break
    }
  }
  for (let i = 0; i < t.length;) {
    const c = t[i]
    if (c === '{') { flush(); eat = 0; stack.push([{ ...k }, '']); i++; continue }
    if (c === '}') { flush(); eat = 0; if (k.dest === 'pict' && stack.length && stack[stack.length - 1][0].dest !== 'pict') endPic(); const s = stack.pop(); if (!s) break; k = s[0]; i++; if (!stack.length) break; continue }
    if (c === '\r' || c === '\n') { i++; continue }
    if (c !== '\\') { if (eat) { eat--; i++; continue } if (c > '\x7f') { raw.push(t.charCodeAt(i++)); continue } flush(); let j = i; while (j < t.length && !'\\{}\r\n'.includes(t[j]) && t[j] <= '\x7f') j++; words(t.slice(i, j)); i = j; continue }
    const d = t[i + 1]
    if (d === "'") { const b = parseInt(t.substr(i + 2, 2), 16); i += 4; if (eat) eat--; else if (!Number.isNaN(b)) raw.push(b); continue }
    flush()
    if (d === '\\' || d === '{' || d === '}') { if (eat) eat--; else words(d); i += 2; continue }
    if (d === '\n' || d === '\r') { endPar(); i += 2; continue }
    let star = false; if (d === '*') { star = true; i += 2; while (t[i] === ' ' || t[i] === '\r' || t[i] === '\n') i++; if (t[i] !== '\\') continue }
    const m = /^\\([a-z]+)(-?\d+)? ?/i.exec(t.substr(i, 48))
    if (!m) { word(t[i + 1] ?? '', undefined, false); i += 2; continue }
    i += m[0].length
    if (m[1] === 'bin') { i += Number(m[2] ?? 0); continue }
    word(m[1], m[2] === undefined ? undefined : Number(m[2]), star)
  }
  if (line.length) endPar(); if (cells.length) endRow()
  return out
}
