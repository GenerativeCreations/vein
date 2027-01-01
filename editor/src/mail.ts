/** E-mail as a page to read: .eml from most programs and .msg from Outlook. */
import { CFB } from '@e965/xlsx'
import { h, fromBase64, toBase64 } from './kit'
import { sort } from './meta'

interface Part { type: string; name: string; id: string; bytes: Uint8Array; set: string }
export interface Mail { when?: Date; from: string; to: string; cc: string; subject: string; date: string; html: string; text: string; files: { name: string; bytes: Uint8Array; id: string; type: string }[] }

export const decode = (b: Uint8Array, set: string) => { try { return new TextDecoder(set || 'utf-8').decode(b) } catch { return new TextDecoder('windows-1252').decode(b) } }
export const latin = (b: Uint8Array) => { let s = ''; for (let i = 0; i < b.length; i += 32768) s += String.fromCharCode(...b.subarray(i, i + 32768)); return s }
export const bytesOf = (s: string) => { const b = new Uint8Array(s.length); for (let i = 0; i < s.length; i++) b[i] = s.charCodeAt(i); return b }
const quoted = (s: string, head = false) => bytesOf((head ? s.replace(/_/g, ' ') : s.replace(/[ \t]+$/gm, '').replace(/=\r?\n/g, '')).replace(/=([0-9a-f]{2})/gi, (_, x) => String.fromCharCode(parseInt(x, 16))))
const base = (s: string) => { try { const t = s.replace(/[^A-Za-z0-9+/]/g, ''); return fromBase64(t.slice(0, t.length - (t.length % 4 === 1 ? 1 : 0))) } catch { return new Uint8Array() } }
export const partBytes = (how: string, body: string) => { how = how.toLowerCase().trim(); return how === 'base64' ? base(body) : how === 'quoted-printable' ? quoted(body) : bytesOf(body) }
/** "=?utf-8?B?…?=" and raw letters of other alphabets in a header. */
export function header(raw: string): string {
  // Letters as they are come first, and only then those packed in words of their own: "ü" from such a word is no raw byte.
  if (/[\x80-\xff]/.test(raw) && !/[^\x00-\xff]/.test(raw)) { const b = bytesOf(raw); try { raw = new TextDecoder('utf-8', { fatal: true }).decode(b) } catch { raw = decode(b, 'windows-1252') } }
  return raw.replace(/(=\?[^?]+\?[bq]\?[^?]*\?=)\s+(?==\?)/gi, '$1').replace(/=\?([^?*]+)(?:\*[^?]*)?\?([bq])\?([^?]*)\?=/gi, (_, set, how, t) => decode(/b/i.test(how) ? base(t) : quoted(t, true), set))
}
export function param(line: string, name: string): string {
  const all = [...line.matchAll(new RegExp(`;\\s*${name}(\\*\\d+)?(\\*)?\\s*=\\s*("((?:[^"\\\\]|\\\\.)*)"|[^;\\s]*)`, 'gi'))]; if (!all.length) return ''
  const v = all.map((m) => (m[4] !== undefined ? m[4].replace(/\\(.)/g, '$1') : m[3])).join(''), e = all.some((m) => m[2]) && /^([^']*)'[^']*'(.*)$/s.exec(v)
  return e ? decode(bytesOf(e[2].replace(/%([0-9a-f]{2})/gi, (_, x) => String.fromCharCode(parseInt(x, 16)))), e[1]) : header(v)
}
export function split(s: string): [Map<string, string>, string] {
  const m = /\r?\n\r?\n/.exec(s), top = m ? s.slice(0, m.index) : s, heads = new Map<string, string>()
  for (const l of top.replace(/\r?\n[ \t]+/g, ' ').split(/\r?\n/)) { const i = l.indexOf(':'); if (i > 0 && !heads.has(l.slice(0, i).toLowerCase())) heads.set(l.slice(0, i).toLowerCase(), l.slice(i + 1).trim()) }
  return [heads, m ? s.slice(m.index + m[0].length) : '']
}
function parts(s: string, out: { html: Part[]; text: Part[]; files: Part[] }, deep = 0) {
  const [heads, body] = split(s), kind = heads.get('content-type') ?? 'text/plain', type = kind.split(';')[0].trim().toLowerCase(), put = heads.get('content-disposition') ?? '', name = param(put, 'filename') || param(kind, 'name')
  if (type.startsWith('multipart/') && deep < 20) {
    const b = param(kind, 'boundary'); if (!b) return
    const cut = body.split(new RegExp(`(?:^|\\r?\\n)--${b.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}(--)?[ \\t]*(?=\\r?\\n|$)`)); for (let i = 2; i < cut.length; i += 2) { if (cut[i - 1]) break; parts(cut[i].replace(/^\r?\n/, ''), out, deep + 1) }
    return
  }
  const bytes = partBytes(heads.get('content-transfer-encoding') ?? '', body), p = { type, name, id: (heads.get('content-id') ?? '').replace(/^<|>$/g, ''), bytes, set: param(kind, 'charset') }
  if (/^attachment/i.test(put) || name || !type.startsWith('text/')) out.files.push({ ...p, name: name || (type === 'message/rfc822' ? 'message.eml' : type.replace('/', '.')) }); else (type === 'text/html' ? out.html : out.text).push(p)
}
export function eml(b: Uint8Array): Mail {
  const s = latin(b).replace(/^(\xef\xbb\xbf)?\s*(From [^\n]*\n)?/, ''), [heads] = split(s), out = { html: [], text: [], files: [] } as { html: Part[]; text: Part[]; files: Part[] }; parts(s, out)
  if (!heads.has('from') && !heads.has('subject') && !heads.has('content-type') && !heads.has('received')) throw new Error('This is not an e-mail, or it is damaged.')
  const g = (k: string) => header(heads.get(k) ?? ''), d = new Date(heads.get('date') ?? '')
  return { from: g('from'), to: g('to'), cc: g('cc'), subject: g('subject'), date: Number.isNaN(+d) ? g('date') : d.toLocaleString(), html: out.html.map((p) => decode(p.bytes, p.set || /charset=["']?([\w-]+)/i.exec(latin(p.bytes.subarray(0, 2048)))?.[1] || 'utf-8')).join('<hr>'), text: out.text.map((p) => decode(p.bytes, p.set)).join('\n\n'), files: out.files }
}
export function msg(b: Uint8Array): Mail {
  let c: ReturnType<typeof CFB.read>; try { c = CFB.read(b as never, { type: 'array' }) } catch { throw new Error('This is not an Outlook message, or it is damaged.') } const all = new Map<string, Uint8Array>(); c.FullPaths.forEach((p: string, i: number) => { const e = c.FileIndex[i]; if (e.type === 2) all.set(p.replace(/^[^/]*\//, '').toLowerCase(), new Uint8Array((e.content ?? []) as ArrayLike<number>)) })
  const page = (() => { const p = all.get('__properties_version1.0'); if (p) { const v = new DataView(p.buffer, p.byteOffset, p.byteLength); for (let o = 32; o + 16 <= p.length; o += 16) if (v.getUint32(o, true) === 0x3ffd0003 || v.getUint32(o, true) === 0x3fde0003) { const n = v.getUint32(o + 8, true); return n === 65001 ? 'utf-8' : n === 932 ? 'shift_jis' : n === 936 ? 'gb18030' : n === 949 ? 'euc-kr' : n === 950 ? 'big5' : n === 20866 ? 'koi8-r' : n > 28590 && n < 28606 ? 'iso-8859-' + (n - 28590) : n >= 1250 && n <= 1258 ? 'windows-' + n : 'utf-8' } } return 'windows-1252' })()
  const narrow = (a: Uint8Array) => { const t = decode(a, page); return page === 'utf-8' && t.includes('\ufffd') ? decode(a, 'windows-1252') : t }
  const str = (id: string, at = '') => { const w = all.get(`${at}__substg1.0_${id}001f`), a = all.get(`${at}__substg1.0_${id}001e`); return (w ? new TextDecoder('utf-16le').decode(w) : a ? narrow(a) : '').replace(/\0+$/, '') }
  const mail = (name: string, at: string) => (at && at !== name && at.includes('@') ? `${name} <${at}>` : name || at)
  let date = '', when: Date | undefined; const p = all.get('__properties_version1.0'); if (p) { const v = new DataView(p.buffer, p.byteOffset, p.byteLength); for (const want of [0x00390040, 0x0e060040]) for (let o = 32; o + 16 <= p.length && !date; o += 16) if (v.getUint32(o, true) === want) { const t = (v.getUint32(o + 12, true) * 4294967296 + v.getUint32(o + 8, true)) / 1e4 - 11644473600000; if (t > 0) { when = new Date(t); date = when.toLocaleString() } } }
  if (!all.size || (!p && !str('0037') && !str('1000'))) throw new Error('This is not an Outlook message, or it is damaged.')
  const files: Mail['files'] = [], seen = new Set<string>(); for (const k of all.keys()) { const m = /^(__attach_version1\.0_#[0-9a-f]+\/)/.exec(k); if (!m || seen.has(m[1])) continue; seen.add(m[1]); const d = all.get(m[1] + '__substg1.0_37010102'); files.push({ name: str('3707', m[1]) || str('3704', m[1]) || str('3001', m[1]) || 'Attachment', bytes: d ?? new Uint8Array(), id: str('3712', m[1]), type: str('370e', m[1]) }) }
  const raw = all.get('__substg1.0_10130102'), html = raw ? decode(raw, /charset=["']?([\w-]+)/i.exec(latin(raw.subarray(0, 2048)))?.[1] ?? page) : str('1013')
  return { from: mail(str('0c1a') || str('0042'), str('5d01') || str('0c1f')), when, to: str('0e04'), cc: str('0e03'), subject: str('0037'), date, html, text: str('1000'), files }
}

const big = (n: number) => (n < 1024 ? n + ' bytes' : n < 1048576 ? Math.round(n / 1024) + ' KB' : (n / 1048576).toFixed(1) + ' MB')
export function letter(m: Mail): HTMLElement {
  const row = (k: string, v: string) => v && h('div', {}, h('b', {}, k), h('span', {}, v)), used = new Set<unknown>()
  let body: HTMLElement
  if (m.html.trim()) {
    // A page inside the page, where no script runs and nothing is fetched. Pictures the letter brought along are put in place.
    const src = m.html.replace(/cid:([^"'\s)>]+)/gi, (all, id) => { let key = id; try { key = decodeURIComponent(id) } catch { /* as it is */ } const f = m.files.find((x) => x.id && x.id === key), t = f && sort(f.bytes, f.name); if (f) used.add(f); return f && t ? `data:${t};base64,${toBase64(f.bytes)}` : all })
    const box = h('iframe', { class: 'letter', title: 'Message', sandbox: 'allow-same-origin', srcdoc: `<!DOCTYPE html><meta charset="utf-8"><style>html{background:#fff;color:#111}body{margin:0;font:14px/1.5 -apple-system,"Segoe UI",system-ui,sans-serif;overflow-wrap:anywhere}img{max-width:100%}</style>${src}` })
    box.addEventListener('load', () => { const d = box.contentDocument; if (!d) return; const fit = () => { box.style.height = '0'; box.style.height = d.documentElement.scrollHeight + 'px' }; fit(); new ResizeObserver(fit).observe(box.parentElement!); for (const i of d.images) i.addEventListener('load', fit); d.addEventListener('click', (e) => e.preventDefault(), true) })
    body = box
  } else body = h('div', { class: 'plain' }, m.text || 'This message has no text.')
  const rest = m.files.filter((f) => !used.has(f))
  return h('div', { class: 'read mail' }, h('h1', {}, m.subject || 'No subject'), h('div', { class: 'heads' }, row('From', m.from), row('To', m.to), row('Cc', m.cc), row('Date', m.date)), rest.length > 0 && h('div', { class: 'files' }, ...rest.map((f) => h('span', {}, h('b', {}, f.name), ' ' + big(f.bytes.length)))), body)
}
