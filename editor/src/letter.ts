/** E-mail to write in. Only what was changed is written anew; attachments, other parts and every other line stay as they came. */
import { h, type Ask, type Bytes, type Frame, type Surface } from './kit'
import { keys, live, OWN, Past, SRC, type Live } from './live'
import { eml, header, msg, param, split, decode, latin, bytesOf, partBytes, type Mail } from './mail'
import { sort } from './meta'

// ---- the parts of a letter, each with its place in the file

interface Node { from: number; body: number; to: number; /** With the line that leads to it. */ line: number; head: Map<string, string>; kids: Node[]; type: string; edge: string; /** Where the last line of a letter in parts begins. */ end: number }
function tree(s: string, from: number, to: number, line = from, deep = 0): Node {
  const own = s.slice(from, to), m = /^\r?\n/.exec(own) ?? /\r?\n\r?\n/.exec(own), body = m ? from + m.index + m[0].length : to, [head] = split(own), kind = head.get('content-type') ?? 'text/plain', n: Node = { from, body, to, line, head, kids: [], type: kind.split(';')[0].trim().toLowerCase(), edge: '', end: to }
  if (n.type.startsWith('multipart/') && deep < 20 && (n.edge = param(kind, 'boundary'))) {
    const re = new RegExp(`(^|\\r?\\n)--${n.edge.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}(--)?[ \\t]*(?=\\r?\\n|$)`, 'g'), text = s.slice(body, to)
    let was: { start: number; line: number } | null = null
    for (const x of text.matchAll(re)) { const at = body + x.index; if (was) n.kids.push(tree(s, was.start, at, was.line, deep + 1)); if (x[2]) { n.end = at; was = null; break } const e = /^\r?\n/.exec(s.slice(at + x[0].length, at + x[0].length + 2)); was = { start: at + x[0].length + (e?.[0].length ?? 0), line: at } }
    if (was) { n.kids.push(tree(s, was.start, to, was.line, deep + 1)); n.end = to }
  }
  return n
}
const attached = (n: Node) => /^attachment/i.test(n.head.get('content-disposition') ?? '') || !!(param(n.head.get('content-disposition') ?? '', 'filename') || param(n.head.get('content-type') ?? '', 'name'))
function* all(n: Node): Generator<Node> { yield n; for (const k of n.kids) yield* all(k) }

// ---- writing

const B64 = (b: Uint8Array) => { let s = ''; for (let i = 0; i < b.length; i += 57) s += btoa(latin(b.subarray(i, i + 57))) + '\r\n'; return s }
const utf = (s: string) => new TextEncoder().encode(s)
/** Words in a line at the top, in letters every post office knows. */
function inHead(s: string): string {
  if (/^[\x20-\x7e]*$/.test(s) && !/=\?/.test(s)) return s
  const out: string[] = []; let now = ''
  for (const c of s) { if (utf(now + c).length > 42) { out.push(now); now = '' } now += c }
  return [...out, now].map((x) => `=?utf-8?B?${btoa(latin(utf(x)))}?=`).join('\r\n ')
}
/** Names and addresses: only the names may need other letters. */
function people(s: string): string {
  const out: string[] = []
  for (const m of s.matchAll(/(?:"(?:[^"\\]|\\.)*"|<[^>]*>|[^,;"<])+/g)) { const t = m[0].trim(), a = /^(.*?)\s*<([^<>]*)>$/s.exec(t); if (!t) continue; if (!a) { out.push(inHead(t)); continue } const n = a[1].replace(/^"(.*)"$/s, '$1').replace(/\\(.)/g, '$1'); out.push(n ? `${/[^\x20-\x7e]/.test(n) ? inHead(n) : /[()<>[\]:;@\\,."]/.test(n) ? `"${n.replace(/["\\]/g, '\\$&')}"` : n} <${a[2]}>` : `<${a[2]}>`) }
  return out.join(',\r\n ')
}
function soft(s: string): string {
  const b = utf(s.replace(/\r\n?/g, '\n')); let out = '', line = ''
  const put = (x: string) => { if (line.length + x.length > 75) { out += line + '=\r\n'; line = '' } line += x }
  for (let i = 0; i < b.length; i++) { const c = b[i]; if (c === 10) { if (/[ \t]$/.test(line)) line = line.slice(0, -1) + (line.endsWith(' ') ? '=20' : '=09'); out += line + '\r\n'; line = '' } else put((c > 32 && c < 127 && c !== 61) || c === 32 || c === 9 ? String.fromCharCode(c) : '=' + c.toString(16).toUpperCase().padStart(2, '0')) }
  return out + line.replace(/[ \t]$/, (c) => (c === ' ' ? '=20' : '=09'))
}
/** One line of the top, put in the place of the old one. */
function setHead(top: string, name: string, v: string | null): string {
  const re = new RegExp(`(^|\\r?\\n)${name}[ \\t]*:[^\\r\\n]*(?:\\r?\\n[ \\t]+[^\\r\\n]*)*`, 'i'), m = re.exec(top)
  if (v === null) return m ? (m[1] ? top.slice(0, m.index) + top.slice(m.index + m[0].length) : top.slice(m[0].length).replace(/^\r?\n/, '')) : top
  const l = `${name}: ${v}`
  return m ? top.slice(0, m.index) + m[1] + l + top.slice(m.index + m[0].length) : top.replace(/(\r?\n)*$/, '') + (top.trim() ? '\r\n' : '') + l + '\r\n'
}
const edge = () => '=_vein_' + Array.from(crypto.getRandomValues(new Uint8Array(12)), (x) => x.toString(16).padStart(2, '0')).join('')
const textPart = (kind: string, s: string) => `Content-Type: text/${kind}; charset=utf-8\r\nContent-Transfer-Encoding: quoted-printable\r\n\r\n${soft(s)}`
export interface File { name: string; type: string; bytes: Uint8Array; id?: string }
const filePart = (f: File) => `Content-Type: ${f.type}; name="${inHead(f.name).replace(/"/g, '')}"\r\nContent-Transfer-Encoding: base64\r\nContent-Disposition: ${f.id ? 'inline' : 'attachment'}; filename${/^[\x20-\x7e]*$/.test(f.name) ? `="${f.name.replace(/["\\]/g, '_')}"` : `*=utf-8''${encodeURIComponent(f.name).replace(/['()*]/g, (c) => '%' + c.charCodeAt(0).toString(16))}`}\r\n${f.id ? `Content-ID: <${f.id}>\r\n` : ''}\r\n${B64(f.bytes)}`
const several = (kind: string, list: string[]) => { const e = edge(); return { type: `multipart/${kind}; boundary="${e}"`, body: list.map((p) => `--${e}\r\n${p.replace(/\r?\n$/, '')}\r\n`).join('') + `--${e}--\r\n` } }

/** What the file is to say now. Undefined means as it was. */
interface Now { head: Record<string, string>; body: string; rich: boolean; gone: number[]; fresh: File[] }
function write(s: string, root: Node, main: Node | null, plain: Node | null, was: Now, now: Now, words: string, shown: Map<string, File>): string {
  const pics = [...shown.values()].filter((f) => now.body.includes('cid:' + f.id)), touched = now.body !== was.body || now.rich !== was.rich
  const emit = (n: Node): { top: string; body: string } => {
    let top = s.slice(n.from, n.body), body = s.slice(n.body, n.to)
    const blank = /\r?\n$/.exec(top)?.[0] ?? ''; if (blank) top = top.slice(0, -blank.length)
    const become = (type: string, how: string | null, text: string) => { top = setHead(setHead(top, 'Content-Type', type), 'Content-Transfer-Encoding', how); body = text }
    if (n.kids.length) {
      const cuts: [number, number, string][] = []
      for (const k of n.kids) { if (now.gone.includes(k.from)) { cuts.push([k.line, k.to, '']); continue } const e = emit(k), t = e.top + (k.body > k.from ? blank || '\r\n' : '') + e.body; if (t !== s.slice(k.from, k.to)) cuts.push([k.from, k.to, t]) }
      const here: File[] = n.edge && n === root && n.type === 'multipart/mixed' ? now.fresh : [], extra = [...here.map(filePart), ...(touched && main && n.type === 'multipart/related' && n.kids.some((k) => [...all(k)].includes(main)) ? pics.map(filePart) : [])]
      if (extra.length) cuts.push([n.end, n.end, extra.map((p) => `\r\n--${n.edge}\r\n${p.replace(/\r?\n$/, '')}`).join('')])
      for (const [a, b, t] of cuts.sort((x, y) => y[0] - x[0])) body = body.slice(0, a - n.body) + t + body.slice(b - n.body)
    } else if (touched && n === main) {
      if (n.type !== 'text/html' && !now.rich) become('text/plain; charset=utf-8', 'quoted-printable', soft(words))
      else {
        const html = `Content-Type: text/html; charset=utf-8\r\nContent-Transfer-Encoding: quoted-printable\r\n\r\n${soft(now.body)}`, near = [...all(root)].some((x) => x.type === 'multipart/related' && x.kids.some((k) => [...all(k)].includes(main!)))
        const full = pics.length && !near ? several('related', [html, ...pics.map(filePart)]) : null
        if (n.type !== 'text/html') { const q = several('alternative', [textPart('plain', words), full ? `Content-Type: ${full.type}\r\n\r\n${full.body}` : html]); become(q.type, null, q.body) }
        else if (full) become(full.type, null, full.body)
        else become('text/html; charset=utf-8', 'quoted-printable', soft(now.body))
      }
    } else if (touched && n === plain) become('text/plain; charset=utf-8', 'quoted-printable', soft(words))
    if (n !== root) { return { top, body } }
    for (const k of Object.keys(now.head)) if (now.head[k] !== was.head[k]) top = setHead(top, k, now.head[k].trim() ? (k === 'Subject' ? inHead(now.head[k]) : people(now.head[k])) : null)
    if (now.fresh.length && n.type !== 'multipart/mixed') {
      const own = ['Content-Type', 'Content-Transfer-Encoding', 'Content-Disposition', 'Content-ID'].map((k) => { const m = new RegExp(`(?:^|\\n)(${k}[ \\t]*:[^\\r\\n]*(?:\\r?\\n[ \\t]+[^\\r\\n]*)*)`, 'i').exec(top); if (m) top = setHead(top, k, null); return m ? m[1] + '\r\n' : '' }).join('')
      const q = several('mixed', [`${own || 'Content-Type: text/plain\r\n'}\r\n${body}`, ...now.fresh.map(filePart)]); top = setHead(top, 'Content-Type', q.type); body = q.body
      if (!/(^|\n)MIME-Version:/i.test(top)) top = setHead(top, 'MIME-Version', '1.0')
    } else if (touched && !/(^|\n)MIME-Version:/i.test(top)) top = setHead(top, 'MIME-Version', '1.0')
    return { top: top.replace(/(\r?\n)*$/, '') + '\r\n' + (blank || '\r\n'), body }
  }
  const o = emit(root); return s.slice(0, root.from) + o.top + o.body
}
const kindOf = (b: Uint8Array, name: string) => sort(b, name) || ({ pdf: 'application/pdf', zip: 'application/zip', txt: 'text/plain', csv: 'text/csv', html: 'text/html', json: 'application/json', doc: 'application/msword', xls: 'application/vnd.ms-excel', ppt: 'application/vnd.ms-powerpoint', docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document', xlsx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', pptx: 'application/vnd.openxmlformats-officedocument.presentationml.presentation', mp3: 'audio/mpeg', mp4: 'video/mp4', ics: 'text/calendar', vcf: 'text/vcard' } as Record<string, string>)[name.split('.').pop()!.toLowerCase()] || 'application/octet-stream'
/** A letter of Outlook as one every program can read. */
function compose(m: Mail): string {
  const files = m.files.filter((f) => f.bytes.length).map((f): File => ({ name: f.name, type: /^(multipart|message)\//i.test(f.type ?? '') ? 'application/octet-stream' : f.type || kindOf(f.bytes, f.name), bytes: f.bytes, id: f.id && m.html.includes('cid:' + f.id) ? f.id : undefined })), near = files.filter((f) => f.id), far = files.filter((f) => !f.id)
  let body = m.html.trim() ? textPart('html', m.html) : textPart('plain', m.text)
  const wrap = (kind: string, list: string[]) => { const q = several(kind, list); body = `Content-Type: ${q.type}\r\n\r\n${q.body}` }
  if (m.html.trim() && m.text.trim()) wrap('alternative', [textPart('plain', m.text), body])
  if (near.length) wrap('related', [body, ...near.map(filePart)])
  if (far.length) wrap('mixed', [body, ...far.map(filePart)])
  const line = (k: string, v: string) => (v ? `${k}: ${v}\r\n` : '')
  return line('From', people(m.from)) + line('To', people(m.to)) + line('Cc', people(m.cc)) + line('Subject', inHead(m.subject)) + line('Date', (m.when ?? new Date(NaN)).getTime() ? m.when!.toUTCString().replace('GMT', '+0000') : '') + 'MIME-Version: 1.0\r\n' + body
}

// ---- the page

const esc = (s: string) => s.replace(/[&<>"]/g, (c) => `&#${c.charCodeAt(0)};`), size = (n: number) => (n < 1024 ? n + ' bytes' : n < 1048576 ? Math.round(n / 1024) + ' KB' : (n / 1048576).toFixed(1) + ' MB')
const FIELDS = ['Subject', 'From', 'To', 'Cc', 'Bcc']
export async function openLetter(name: string, bytes: Bytes, frame: Frame): Promise<Surface> {
  const outlook = bytes[0] === 0xd0 && bytes[1] === 0xcf, old = outlook ? msg(bytes) : null, raw = old ? compose(old) : latin(bytes), lead = /^(\xef\xbb\xbf)?\s*(From [^\n]*\n)?/.exec(raw)![0].length, root = tree(raw, lead, raw.length)
  eml(bytesOf(raw)) // says so when this is not a letter
  const leaves = [...all(root)].filter((n) => !n.kids.length && !n.type.startsWith('multipart/')), texts = leaves.filter((n) => n.type.startsWith('text/') && !attached(n)), main = texts.find((n) => n.type === 'text/html') ?? texts[0] ?? null
  const mother = main && [...all(root)].find((n) => n.type === 'multipart/alternative' && [...all(n)].includes(main)), plain = main?.type === 'text/html' ? texts.find((n) => n.type === 'text/plain' && mother && [...all(mother)].includes(n)) ?? null : null
  const said = (n: Node) => { const b = partBytes(n.head.get('content-transfer-encoding') ?? '', raw.slice(n.body, n.to)); return decode(b, param(n.head.get('content-type') ?? '', 'charset') || (n.type === 'text/html' && /charset=["']?([\w-]+)/i.exec(latin(b.subarray(0, 2048)))?.[1]) || 'utf-8') }
  const source = main ? said(main) : '', rich = main?.type === 'text/html', urls: string[] = [], shown = new Map<string, File>(), link = (b: Uint8Array, type: string) => { const u = URL.createObjectURL(new Blob([b as Bytes], { type })); urls.push(u); return u }
  const files = leaves.filter((n) => n !== main && n !== plain && (attached(n) || !n.type.startsWith('text/'))).map((n) => { const kind = n.head.get('content-type') ?? ''; return { n, id: (n.head.get('content-id') ?? '').replace(/^<|>$/g, ''), name: param(n.head.get('content-disposition') ?? '', 'filename') || param(kind, 'name') || (n.type === 'message/rfc822' ? 'message.eml' : n.type.replace('/', '.')), bytes: partBytes(n.head.get('content-transfer-encoding') ?? '', raw.slice(n.body, n.to)) } })
  const others = texts.filter((n) => n !== main && n !== plain && !(mother && [...all(mother)].includes(n)))
  const page = new DOMParser().parseFromString(rich ? source : '', 'text/html')
  /** What the page shows: pictures that came along in their places, nothing fetched. */
  const dress = (html: string): string => {
    const d = new DOMParser().parseFromString(html, 'text/html')
    for (const x of d.querySelectorAll<HTMLElement>('[src],[background],[srcset],[style*="url("]')) {
      const old: string[] = []
      for (const k of ['src', 'background', 'srcset', 'style']) { const v = x.getAttribute(k); if (v === null || (k === 'style' && !/url\(/i.test(v))) continue; const now = v.replace(/cid:([^"'\s)>]+)/gi, (a, id) => { let key = id; try { key = decodeURIComponent(id) } catch { /* as it is */ } const f = files.find((q) => q.id === key) ?? shown.get(key); return f ? link(f.bytes, sort(f.bytes, f.name) || 'image/png') : a }); if (now !== v) { old.push(`${k}=${v}`); x.setAttribute(k, now) } }
      if (old.length) x.setAttribute(SRC, old.join('\n'))
    }
    return d.body.innerHTML
  }
  const styles = [...page.querySelectorAll('style')].filter((x) => !page.body.contains(x)).map((x) => `<style ${OWN}>${x.textContent}</style>`).join(''), base = `<style ${OWN}>body{margin:0;padding:20px 32px 48px;font:14px/1.5 -apple-system,"Segoe UI",system-ui,sans-serif}${rich ? '' : 'body{white-space:pre-wrap}p{margin:0}'}</style>`
  const first: Now = { head: Object.fromEntries(FIELDS.map((k) => [k, header(root.head.get(k.toLowerCase()) ?? '')])), body: rich ? page.body.innerHTML : esc(source.replace(/\r\n?/g, '\n')), rich: !!rich, gone: [], fresh: [] }
  // The page goes back with everything around its body: what was above it, styles, and the marks other programs left.
  const past = new Past<Now>(first), cut = /<body\b[^>]*>/i.exec(source), shut = source.toLowerCase().lastIndexOf('</body'), whole = (b: string) => (!rich ? `<html><head><meta charset="utf-8"></head><body>${b}</body></html>` : cut ? source.slice(0, cut.index + cut[0].length) + b + (shut > cut.index ? source.slice(shut) : '') : b).replace(/(<meta[^>]*charset=["']?)[\w-]+/gi, '$1utf-8')
  let timer = 0, pend = false, warned = false, page1: Live
  const signed = [...all(root)].some((n) => /^multipart\/signed|pkcs7-signature/.test(n.type)) || root.head.has('dkim-signature'), locked = [...all(root)].some((n) => /^multipart\/encrypted|pkcs7-mime/.test(n.type))
  if (locked && !texts.length) throw new Error('This letter is encrypted. Only the program that has its key can open it.')
  const inputs = new Map<string, HTMLInputElement>(), row = (k: string) => { const i = h('input', { type: 'text', 'aria-label': k, value: '', spellcheck: k === 'Subject' ? 'true' : 'false', oninput: later, onfocus: () => frame.touch() }); inputs.set(k, i); return h('label', { class: 'line' + (k === 'Subject' ? ' first' : '') }, h('b', {}, k), i) }
  const list = h('div', { class: 'files' }), paper = h('div', { class: 'read letterhead' }), desk = h('div', { class: 'desk plainly' }, paper)
  function later() { pend = true; if (signed && !warned) { warned = true; frame.say('This letter carries a signature. It will no longer fit once the letter is changed.') } clearTimeout(timer); timer = window.setTimeout(commit, 700); frame.touch() }
  const isRich = (html: string) => /<(?!\/?(div|br|p)\b)[a-z]/i.test(html) || /<(div|p)[^>]*style/i.test(html)
  const read = (): Now => { const html = page1.html(), now = past.now; return { ...now, head: Object.fromEntries(FIELDS.map((k) => [k, inputs.get(k)!.value])), body: html, rich: !!rich || isRich(html) } }
  const alike = (a: Now, b: Now) => a.body === b.body && a.gone === b.gone && a.fresh === b.fresh && FIELDS.every((k) => a.head[k] === b.head[k])
  function commit() { clearTimeout(timer); pend = false; const n = read(); if (!alike(n, past.now)) past.put(n); frame.touch() }
  let base0 = ''
  const put = (n: Now, spot: number[] | null = null) => { for (const k of FIELDS) inputs.get(k)!.value = n.head[k]; page1.show(base + styles, dress(n.body), rich ? [...page.body.attributes].map((a): [string, string] => [a.name, a.value]) : []); page1.back(spot); chips() }
  const change = (p: Partial<Now>) => { commit(); past.put({ ...past.now, ...p }); chips(); frame.touch() }
  const chips = () => {
    const n = past.now, chip = (name: string, b: Uint8Array, drop: () => void) => h('span', { class: 'chip' }, h('button', { title: 'Save this file', onclick: () => frame.give(name.replace(/[/\\:]/g, '_'), b as Bytes) }, h('b', {}, name), ' ' + size(b.length)), !frame.looking && h('button', { title: 'Take it out', 'aria-label': `Take out ${name}`, onclick: drop }, '×'))
    list.replaceChildren(...[...files.filter((f) => !n.gone.includes(f.n.from) && !(f.id && source.includes('cid:' + f.id))).map((f) => chip(f.name, f.bytes, () => change({ gone: [...past.now.gone, f.n.from] }))), ...n.fresh.map((f) => chip(f.name, f.bytes, () => change({ fresh: past.now.fresh.filter((x) => x !== f) }))), !frame.looking && h('button', { class: 't', onclick: attach }, 'Attach a file')].filter(Boolean) as HTMLElement[])
  }
  const attach = () => void frame.pick('*/*').then((f) => { if (f) change({ fresh: [...past.now.fresh, { name: f.name, type: kindOf(f.bytes, f.name), bytes: f.bytes }] }) })
  page1 = await live(frame, later, (b, n) => { const id = `vein${Date.now().toString(36)}${shown.size}@letter`, type = sort(b, n) || 'image/png'; shown.set(id, { name: n, type, bytes: b, id }); return { show: link(b, type), say: 'cid:' + id } }, () => {})
  paper.append(h('div', { class: 'heads' }, ...FIELDS.filter((k) => k !== 'Bcc' || first.head.Bcc).map(row), row0('Date', outlook ? root.head.get('date') ?? '' : root.head.get('date') ?? '')), list, page1.el, ...others.map((n) => h('div', { class: 'plain rest' }, n.type === 'text/html' ? new DOMParser().parseFromString(said(n), 'text/html').body.textContent ?? '' : said(n))))
  function row0(k: string, v: string) { const d = new Date(v); return v ? h('div', { class: 'line' }, h('b', {}, k), h('span', {}, Number.isNaN(+d) ? v : d.toLocaleString())) : null }
  if (!inputs.has('Bcc')) row('Bcc')
  // The browser writes the same page in its own way. That is what later states are compared with.
  await new Promise((ok) => { page1.el.addEventListener('load', () => setTimeout(ok), { once: true }); document.body.append(Object.assign(h('div', { style: 'position:absolute;visibility:hidden;width:800px' }), { id: 'v-letter' })); document.getElementById('v-letter')!.append(desk) })
  put(first); base0 = page1.html(); first.body = base0
  document.getElementById('v-letter')!.remove()
  let zoom = 1
  const zooms = () => [50, 75, 100, 125, 150, 200].map((z) => ({ group: 'View', name: `Zoom to ${z}%`, run: () => { zoom = z / 100; paper.style.setProperty('zoom', String(zoom)) } }))
  const go = (by: number) => { commit(); const n = past.go(by); if (n) put(n, page1.place()); frame.touch() }, inBody = () => document.activeElement === page1.el
  /** Messages attached to an Outlook message do not fit into the new file. Said once. */
  const lost = (old?.files ?? []).filter((f) => !f.bytes.length).map((f) => f.name)
  const surface: Surface = {
    el: desk, formats: outlook ? ['eml'] : [],
    saves: () => (outlook && /\.msg$/i.test(frame.name) && (pend || past.id) ? 'eml' : undefined),
    state(id) { if (id === 'undo' || id === 'redo') return { able: past.able[id] || (id === 'undo' && pend) }; if (id === 'zoom') return { value: Math.round(zoom * 100) + '%' }; const s = page1.state(id); return s && { ...s, able: !document.activeElement || inBody() || document.activeElement === document.body ? s.able : false } },
    run(id, v) { if (id === 'undo') return go(-1); if (id === 'redo') return go(1); page1.run(id, v) },
    more: () => [{ name: 'Attach a file', group: 'Letter', run: attach }, ...page1.more(), ...zooms()],
    async save(as) { commit(); if (lost.length) frame.say(`Stays behind in the old file: ${lost.splice(0).join(', ')}.`); if (!past.id && !(outlook && as === 'eml')) return bytes; const n = past.now; return bytesOf(past.id ? write(raw, root, main, plain, first, { ...n, body: n.body === first.body && n.rich === first.rich ? n.body : n.rich ? whole(n.body) : n.body }, page1.text().replace(/\u00a0/g, ' '), shown) : raw) as Bytes },
    revision: () => (pend ? -1 : past.id), status: () => `E-mail  ·  ${page1.text().split(/\s+/).filter((x) => /[\p{L}\p{N}]/u.test(x)).length} words`,
    find: page1.find, replace: page1.replace,
    async agent(q: Ask) {
      if (q.do === 'read') { commit(); return { kind: 'e-mail', ...Object.fromEntries(Object.entries(past.now.head).map(([k, v]) => [k.toLowerCase(), v])), text: page1.text(), files: [...files.filter((f) => !past.now.gone.includes(f.n.from)).map((f) => f.name), ...past.now.fresh.map((f) => f.name)] } }
      if (q.do === 'pick') { if (!q.text || !page1.pick(q.text, q.nth)) throw new Error('Those words are not in the letter.'); return { picked: page1.picked() } }
      let did = false
      for (const k of FIELDS) { const v = q.set?.[k.toLowerCase()]; if (v !== undefined) { inputs.get(k)!.value = String(v); did = true } }
      if (q.text !== undefined) { if (!page1.place()) { const s = page1.doc.getSelection()!; s.selectAllChildren(page1.doc.body); s.collapseToEnd() } page1.el.focus(); page1.doc.execCommand('insertText', false, q.text); did = true }
      if (!did) throw new Error('Say what to write: text, or set with subject, from, to or cc.')
      commit(); return { kind: 'e-mail', subject: past.now.head.Subject }
    },
    look: () => { page1.doc.body.contentEditable = String(!frame.looking); chips() },
    focus: () => { page1.el.focus(); page1.doc.body?.focus() },
    close: () => { clearTimeout(timer); for (const u of urls) URL.revokeObjectURL(u) },
  }
  keys(desk, (id) => { if (!frame.looking) surface.run(id) })
  return surface
}
