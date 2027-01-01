/** Rich Text as it is written: groups, words and letters, each with the place in the file where it stands. */

/** A word with a backslash, and its number. A star before a group's name is a word as well. */
export interface Word { k: 'w'; w: string; n: number | null; at: number; end: number }
/** Letters, one sign for each byte. */
export interface Text { k: 't'; s: string; at: number; end: number }
/** Bytes that are no letters. */
export interface Data { k: 'b'; from: number; at: number; end: number }
export interface Group { k: 'g'; l: Tok[]; at: number; end: number }
export type Tok = Word | Text | Data | Group

export const latin = (b: Uint8Array): string => { let t = ''; for (let i = 0; i < b.length; i += 32768) t += String.fromCharCode(...b.subarray(i, i + 32768)); return t }
export const bytesOf = (s: string): Uint8Array<ArrayBuffer> => { const b = new Uint8Array(s.length); for (let i = 0; i < s.length; i++) b[i] = s.charCodeAt(i); return b }

const LETTER = (c: number) => (c >= 97 && c <= 122) || (c >= 65 && c <= 90), DIGIT = (c: number) => c >= 48 && c <= 57
/** The whole file as one group. Files that stop too early are read as if they were complete. */
export function parse(t: string): Group {
  const first = t.indexOf('{'), root: Group = { k: 'g', l: [], at: first, end: t.length }, stack = [root]; let now = root, i = first + 1, said = null as Text | null
  // Two bytes may make one letter, and the second of them may look like a bracket or a backslash.
  const wide = /[\x81-\xfe][\\{}]/.test(t) ? new Set([...t.slice(0, 200000).matchAll(/\\f(\d+)(?:\\[a-eg-z]\w*|\\fnil|\\f[a-z]{4,}|\\fprq\d|[\r\n {]|\\\*)*?\\fcharset(128|129|134|136)\b/g)].map((m) => Number(m[1]))) : null, held: number[] = []; let font = -1
  const letters = (s: string, at: number, end: number) => { if (said && said.end === at) { said.s += s; said.end = end } else now.l.push((said = { k: 't', s, at, end })) }
  while (i < t.length) {
    const c = t.charCodeAt(i)
    if (c === 0x7b) { const g: Group = { k: 'g', l: [], at: i++, end: t.length }; now.l.push(g); stack.push((now = g)); said = null; if (wide) held.push(font); continue }
    if (c === 0x7d) { now.end = ++i; said = null; if (wide) font = held.pop() ?? -1; stack.pop(); if (!stack.length) break; now = stack[stack.length - 1]; continue }
    if (c === 0x0d || c === 0x0a || c === 0) { if (said && said.end === i) said.end++; i++; continue }
    if (wide?.has(font) && c >= 0x81) { letters(t.slice(i, i + 2), i, Math.min(t.length, i + 2)); i += 2; continue }
    if (c !== 0x5c) { let j = i + 1; for (let d; j < t.length && (d = t.charCodeAt(j)) !== 0x5c && d !== 0x7b && d !== 0x7d && d !== 0x0d && d !== 0x0a && d && !(wide?.has(font) && d >= 0x81); ) j++; letters(t.slice(i, j), i, j); i = j; continue }
    const at = i, d = t.charCodeAt(++i)
    if (d === 0x27) { const b = parseInt(t.substr(i + 1, 2), 16); i = Math.min(t.length, i + 3); if (!Number.isNaN(b)) letters(String.fromCharCode(b), at, i); continue }
    if (d === 0x5c || d === 0x7b || d === 0x7d) { letters(t[i++], at, i); continue }
    said = null
    if (!LETTER(d)) { if (i < t.length) now.l.push({ k: 'w', w: d === 0x0d || d === 0x0a ? 'par' : t[i], n: null, at, end: ++i }); continue }
    let j = i + 1; while (j < t.length && LETTER(t.charCodeAt(j)) && j - i < 40) j++
    const w = t.slice(i, j); let n: number | null = null, k = j
    if (t[k] === '-' && DIGIT(t.charCodeAt(k + 1))) k++
    if (DIGIT(t.charCodeAt(k))) { while (DIGIT(t.charCodeAt(k))) k++; n = Math.max(-2147483648, Math.min(2147483647, Number(t.slice(j, k)))); j = k }
    if (t[j] === ' ') j++
    if (wide && (w === 'f' || w === 'af') && n !== null) font = n
    if (w === 'bin') { const from = j; j = Math.min(t.length, j + Math.max(0, n ?? 0)); now.l.push({ k: 'b', from, at, end: j }) } else now.l.push({ k: 'w', w, n, at, end: j })
    i = j
  }
  return root
}

/** What a group is for: its first word. */
export const nameOf = (g: Group): string => { let i = 0; while (i < 3 && g.l[i]?.k === 'w' && (g.l[i] as Word).w === '*') i++; const e = g.l[i]; return e?.k === 'w' ? e.w : '' }
export const starred = (g: Group): boolean => g.l[0]?.k === 'w' && g.l[0].w === '*'
export const groups = (g: Group | undefined, name?: string): Group[] => (g?.l.filter((e) => e.k === 'g' && (name === undefined || nameOf(e) === name)) ?? []) as Group[]
export const numOf = (g: Group | undefined, w: string): number | null => { for (const e of g?.l ?? []) if (e.k === 'w' && e.w === w) return e.n ?? 1; return null }
export const has = (g: Group | undefined, w: string): boolean => !!g?.l.some((e) => e.k === 'w' && e.w === w)

const CHARSET: Record<number, string> = { 77: 'macintosh', 78: 'shift_jis', 128: 'shift_jis', 129: 'euc-kr', 130: 'euc-kr', 134: 'gb18030', 136: 'big5', 161: 'windows-1253', 162: 'windows-1254', 163: 'windows-1258', 177: 'windows-1255', 178: 'windows-1256', 186: 'windows-1257', 204: 'windows-1251', 222: 'windows-874', 238: 'windows-1250' }
const DOS: Record<string, string> = {
  cp437: 'ÇüéâäàåçêëèïîìÄÅÉæÆôöòûùÿÖÜ¢£¥₧ƒáíóúñÑªº¿⌐¬½¼¡«»░▒▓│┤╡╢╖╕╣║╗╝╜╛┐└┴┬├─┼╞╟╚╔╩╦╠═╬╧╨╤╥╙╘╒╓╫╪┘┌█▄▌▐▀αßΓπΣσµτΦΘΩδ∞φε∩≡±≥≤⌠⌡÷≈°∙·√ⁿ²■\u00a0',
  cp850: 'ÇüéâäàåçêëèïîìÄÅÉæÆôöòûùÿÖÜø£Ø×ƒáíóúñÑªº¿®¬½¼¡«»░▒▓│┤ÁÂÀ©╣║╗╝¢¥┐└┴┬├─┼ãÃ╚╔╩╦╠═╬¤ðÐÊËÈıÍÎÏ┘┌█▄¦Ì▀ÓßÔÒõÕµþÞÚÛÙýÝ¯´\u00ad±‗¾¶§÷¸°¨·¹³²■\u00a0',
}
const PAGE: Record<number, string> = { 437: 'cp437', 850: 'cp850', 866: 'ibm866', 874: 'windows-874', 932: 'shift_jis', 936: 'gb18030', 949: 'euc-kr', 950: 'big5', 10000: 'macintosh', 65001: 'utf-8' }
export const pageOf = (n: number): string => PAGE[n] ?? (n >= 1250 && n <= 1258 ? `windows-${n}` : 'windows-1252')
export const SYMBOL = 'symbol'
export const setOf = (n: number | null): string | null => (n === 2 ? SYMBOL : n === null ? null : CHARSET[n] ?? null)
const readers = new Map<string, TextDecoder>()
/** Bytes as letters. Fonts of signs keep their signs in a place of their own. */
export function decode(s: string, page: string): string {
  if (page === SYMBOL) return s.replace(/[\x20-\xff]/g, (c) => String.fromCharCode(0xf000 + c.charCodeAt(0)))
  if (page === 'windows-1252' ? !/[\x80-\x9f]/.test(s) : !/[\x80-\xff]/.test(s)) return s
  const dos = DOS[page]; if (dos) return s.replace(/[\x80-\xff]/g, (c) => dos[c.charCodeAt(0) - 128])
  let d = readers.get(page); if (!d) readers.set(page, (d = new TextDecoder(page))); return d.decode(bytesOf(s))
}

/** The letters of a group and of all in it, without what hides in groups with a star. */
export function plain(g: Group, page: string, skip = 1): string {
  let s = '', eat = 0, uc = skip
  for (const e of g.l) {
    if (e.k === 't') { const t = e.s.slice(eat); eat = Math.max(0, eat - e.s.length); s += decode(t, page) } else if (e.k === 'g') { eat = 0; if (!starred(e)) s += plain(e, page, uc) } else if (e.k === 'w') { if (e.w === 'uc') uc = e.n ?? 1; else if (e.w === 'u') { s += String.fromCharCode((e.n ?? 63) & 0xffff); eat = uc } else if (SIGNS[e.w] !== undefined) s += SIGNS[e.w]; else if (e.w === 'par' || e.w === 'line') s += '\n'; else if (e.w === 'tab') s += '\t' }
  }
  return s
}
/** Words that are one letter each. */
export const SIGNS: Record<string, string> = { emdash: '—', endash: '–', emspace: '\u2003', enspace: '\u2002', qmspace: '\u2005', bullet: '•', lquote: '‘', rquote: '’', ldblquote: '“', rdblquote: '”', '~': '\u00a0', zwj: '\u200d', zwnj: '\u200c', zwbo: '\u200b', zwnbo: '\u2060', ltrmark: '\u200e', rtlmark: '\u200f' }
/** Letters as any reader takes them: what is not plain ASCII by its number, with a question mark for old readers. */
export function write(s: string): string {
  return s.replace(/[\\{}]|[^\x20-\x7e]/g, (c) => { const n = c.charCodeAt(0); return n > 126 ? `\\u${n > 32767 ? n - 65536 : n}?` : n >= 32 ? '\\' + c : n === 9 ? '\\tab ' : n === 10 ? '\\line ' : '' })
}
