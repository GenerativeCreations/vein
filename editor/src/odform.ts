/** Formulas and places of OpenDocument tables in Excel's words, and back. */

/** What a sheet is called in the other file. Excel allows 31 letters and not all of them. */
export type Called = (name: string) => string
export const same: Called = (n) => n

const ADDR = String.raw`\$?[A-Za-z]{1,3}\$?\d+|\$?[A-Za-z]{1,3}|\$?\d+|#REF!`
const SHEET = String.raw`\$?(?:'(?:[^']|'')*'|[^\s.:'\[\]#$]+)`
const PLACE = new RegExp(String.raw`^(?:('(?:[^']|'')*'|[^\s'#\[\]]+)#)?(${SHEET})?\.(${ADDR})(?::(${SHEET})?\.(${ADDR}))?$`, 'u')
const bare = (s: string | undefined) => { const t = (s ?? '').replace(/^\$/, ''); return t.startsWith("'") ? t.slice(1, -1).replace(/''/g, "'") : t }
/** A name as Excel writes it before the exclamation mark. */
export const quoted = (n: string) => (/^[\p{L}_][\p{L}\p{N}_]*$/u.test(n) && !/^(\$?[A-Za-z]{1,3}\$?\d+|[rRcC]\d*|[rR]\d+[cC]\d+|true|false)$/i.test(n) ? n : `'${n.replace(/'/g, "''")}'`)
const dotted = (n: string) => '$' + (/^[\p{L}_][\p{L}\p{N}_]*$/u.test(n) && !/^[A-Za-z]{1,3}\d+$/.test(n) ? n : `'${n.replace(/'/g, "''")}'`)
/** `Sheet1.A1:Sheet1.B2`, with or without dollars, as `Sheet1!A1:B2`. `home`: a place on the sheet it stands on goes without the name. */
export function placeIn(s: string, called: Called = same): string | null {
  const m = PLACE.exec(s.trim())
  if (!m) return /^\.?#REF!$/.test(s.trim()) ? '#REF!' : null
  const [, file, a, x, b, y] = m, n1 = a ? called(bare(a)) : '', n2 = b ? called(bare(b)) : n1, up = (t: string) => t.toUpperCase()
  if (/#REF!/.test(x + (y ?? ''))) return '#REF!'
  if (file) files.set(bare(file).replace(/^.*\//, ''), bare(file))
  const word = file ? `'[${bare(file).replace(/^.*\//, '')}]${n1.replace(/'/g, "''")}'!` : n1 && n2 !== n1 ? quoted3(n1, n2) : n1 ? quoted(n1) + '!' : ''
  return word + up(x) + (y && !(n2 !== n1 && up(x) === up(y)) ? ':' + up(y) : '')
}
const quoted3 = (a: string, b: string) => (quoted(a) === a && quoted(b) === b ? `${a}:${b}!` : `'${(a + ':' + b).replace(/'/g, "''")}'!`)

/** Where the other workbooks lie that formulas speak of. Excel's way to write them has only the name. */
const files = new Map<string, string>()
const far = (a: string) => { const m = /^\$?([A-Z]{1,3})\$?\d/i.exec(a); return !!m && (m[1].length > 3 || (m[1].length === 3 && m[1].toUpperCase() > 'XFD')) }
const LEGACY = new Set('CHIDIST CHIINV CHITEST FDIST FINV NORMSDIST NORMSINV TDIST'.split(' ')), OTHER: Record<string, string> = { FORMULATEXT: 'FORMULA', 'SKEW.P': 'SKEWP', TABLE: 'MULTIPLE.OPERATIONS' }, BACK = Object.fromEntries(Object.entries(OTHER).map(([a, b]) => [b, a]))
const MS = new Set('AGGREGATE CEILING FLOOR CONCAT ENCODEURL FILTERXML IFS MAXIFS MINIFS SWITCH TEXTJOIN WEBSERVICE FILTER SORT SORTBY UNIQUE LET LAMBDA XLOOKUP XMATCH RANDARRAY SEQUENCE VSTACK HSTACK TOCOL TOROW WRAPROWS WRAPCOLS TAKE DROP CHOOSECOLS CHOOSEROWS EXPAND TEXTSPLIT TEXTBEFORE TEXTAFTER'.split(' '))

/** `of:=SUM([.A1:.B2];1)` as `SUM(A1:B2,1)`, without the equals sign. */
export function formulaIn(f: string, called: Called = same): string {
  const m = /^(?:([\w-]+):)?=?/.exec(f)!, s = f.slice(m[0].length); if (m[1] === 'msoxl') return s
  let out = '', depth = 0
  for (let i = 0; i < s.length;) {
    const c = s[i], rest = s.slice(i)
    if (c === '"') { const q = /^"(?:[^"]|"")*"?/.exec(rest)![0]; out += q; i += q.length; continue }
    if (c === '[') {
      let k = i + 1, q = false; for (; k < s.length && (q || s[k] !== ']'); k++) if (s[k] === "'") q = !q
      const p = placeIn(s.slice(i + 1, k), called); out += p ?? s.slice(i, k + 1); i = k + 1; continue
    }
    if (c === '{') depth++; if (c === '}') depth--
    if (c === ';') { out += ','; i++; continue }
    if (c === '|' && depth) { out += ';'; i++; continue }
    if (c === '~') { out += ','; i++; continue }
    // Two places that cross: a space in Excel.
    if (c === '!' && out && s[i + 1] === '[') { out += ' '; i++; continue }
    const w = /^[\p{L}_][\p{L}\p{N}_.]*/u.exec(rest)?.[0]
    if (w) { if (/^\s*\(/.test(rest.slice(w.length))) { const n = w.toUpperCase().replace(/^(COM\.MICROSOFT|LEGACY|ORG\.(OPENOFFICE|LIBREOFFICE)|_XLFN(\._XLWS)?)\./, ''); out += BACK[n] ?? n } else out += w; i += w.length; continue }
    const e = /^#[A-Z/0]+[!?]?/.exec(rest)?.[0]; if (e) { out += e; i += e.length; continue }
    const n = /^[\d.]+([eE][+-]?\d+)?/.exec(rest)?.[0]; if (n) { out += n; i += n.length; continue }
    out += c === '\n' || c === '\r' || c === '\t' ? ' ' : c; i++
  }
  return out
}

const REF = new RegExp(String.raw`^(?:('(?:[^']|'')+'|(?:\[\d+\])?[\p{L}_][\p{L}\p{N}_.]*(?::[\p{L}_][\p{L}\p{N}_.]*)?)!)?(#REF!|\$?[A-Za-z]{1,3}\$?\d{1,7}(?::\$?[A-Za-z]{1,3}\$?\d{1,7})?|\$?[A-Za-z]{1,3}:\$?[A-Za-z]{1,3}|\$?\d{1,7}:\$?\d{1,7})(?![\p{L}\p{N}_(.!])`, 'u')
/** A place such as `'My sheet'!$A$1:$B$2` in the words of OpenDocument, without the brackets. */
export function placeOut(s: string, called: Called = same, full = false): string | null {
  const m = REF.exec(s.trim()); if (!m || m[0].length !== s.trim().length) return null
  return place(m, called, full)
}
function place(m: RegExpExecArray, called: Called, full: boolean): string {
  const at = bare(m[1]); if (m[2] === '#REF!') return '#REF!'
  const [x, y] = m[2].toUpperCase().split(':'), book = /^(?:\[([^\]]+)\])(.*)$/.exec(at), two = !book && at.includes(':') ? at.split(':') : null, name = book ? book[2] : two ? two[0] : at, w = name ? dotted(called(name)) : '', w2 = two ? dotted(called(two[1])) : ''
  return (book ? `'${(files.get(book[1]) ?? book[1]).replace(/'/g, "''")}'#` : '') + w + '.' + x + (y || two ? ':' + (w2 || (full ? w : '')) + '.' + (y ?? x) : '')
}
/** `SUM(A1:B2,1)` as `SUM([.A1:.B2];1)`. */
export function formulaOut(f: string, called: Called = same): string {
  const s = f.replace(/^=/, ''); let out = ''; const open: string[] = []
  const ended = () => /[\])]$/.test(out)
  for (let i = 0; i < s.length;) {
    const c = s[i], rest = s.slice(i), before = s[i - 1] ?? ''
    if (c === '"') { const q = /^"(?:[^"]|"")*"?/.exec(rest)![0]; out += q; i += q.length; continue }
    if (!/[\p{L}\p{N}_.]/u.test(before)) {
      const m = REF.exec(rest); if (m && !(far(m[2]) && !m[1])) { out += `[${place(m, called, false)}]`; i += m[0].length; continue }
    }
    const w = /^[\p{L}_\\][\p{L}\p{N}_.?\\]*/u.exec(rest)?.[0]
    if (w) {
      i += w.length
      if (/^\s*\(/.test(s.slice(i))) { const n = w.toUpperCase().replace(/^_XLFN\.(_XLWS\.)?/, ''), q = s.slice(i).search(/\(/); out += OTHER[n] ?? (LEGACY.has(n) ? 'LEGACY.' + n : MS.has(n) || (n.includes('.') && n !== 'ERROR.TYPE') ? 'COM.MICROSOFT.' + n : n); out += '('; i += q + 1; open.push('f'); continue }
      out += /^(TRUE|FALSE)$/i.test(w) ? w.toUpperCase() + '()' : w; continue
    }
    const e = /^#(N\/A|[A-Z/0]+[!?])/.exec(rest)?.[0]; if (e) { out += e; i += e.length; continue }
    const n = /^(\d+\.?\d*|\.\d+)([eE][+-]?\d+)?/.exec(rest)?.[0]; if (n) { out += n; i += n.length; continue }
    if (c === '{') open.push('{'); else if (c === '(') open.push('('); else if (c === '}' || c === ')') open.pop()
    if (c === ',') out += open.at(-1) === '(' || !open.length ? '~' : ';'
    else if (c === ';' && open.at(-1) === '{') out += '|'
    else if (c === '@') { /* only a value of its own row: OpenDocument does that without being told */ }
    else if (c === ' ' && ended() && /^ +('|\$?[A-Za-z]{1,3}\$?\d|[\p{L}_][\p{L}\p{N}_.]*!)/u.test(rest)) { out += '!'; while (s[i + 1] === ' ') i++ }
    else out += c
    i++
  }
  return out
}
