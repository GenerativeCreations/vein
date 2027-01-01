/** E-books (EPUB) to write in, chapter by chapter. Chapters nobody touched, and everything else in the book, stay as they came. */
import { strFromU8, strToU8, unzipSync, zipSync } from 'fflate'
import { h, type Ask, type Bytes, type Field, type Frame, type More, type Surface } from './kit'
import { keys, live, OWN, Past, SRC } from './live'
import { sort } from './meta'

const XHTML = 'http://www.w3.org/1999/xhtml', DC = 'http://purl.org/dc/elements/1.1/', MOST = 1.5e9
const bad = (why = 'This book is damaged and did not open.') => new Error(why)
/** Where `to` leads from the file `from`. */
const join = (from: string, to: string) => { const out = from.split('/').slice(0, -1); for (const p of to.split('/')) { if (p === '..') out.pop(); else if (p && p !== '.') out.push(p) } return out.join('/') }
const plainly = (s: string) => { try { return decodeURIComponent(s) } catch { return s } }
const way = (from: string, to: string) => { const a = from.split('/').slice(0, -1), b = to.split('/'); while (a.length && b.length > 1 && a[0] === b[0]) { a.shift(); b.shift() } return [...a.map(() => '..'), ...b].map(encodeURIComponent).join('/').replace(/%2E/g, '.') }
const kids = (e: Element | null | undefined) => (e ? [...e.children] : []), named = (d: Document | Element, n: string) => [...d.getElementsByTagName('*')].filter((e) => e.localName === n)
const esc = (s: string) => s.replace(/[&<>"]/g, (c) => `&#${c.charCodeAt(0)};`)
const text = (b: Uint8Array) => (b[0] === 0xff && b[1] === 0xfe ? new TextDecoder('utf-16le') : b[0] === 0xfe && b[1] === 0xff ? new TextDecoder('utf-16be') : new TextDecoder()).decode(b).replace(/^\ufeff/, '')
const xml = (s: string, soft = false): Document | null => { const d = new DOMParser().parseFromString(s, 'application/xml'); if (d.getElementsByTagName('parsererror').length) { if (soft) return null; throw bad() } return d }

interface Chapter { id: string; path: string; title: string; /** The body, once it was changed. */ body?: string; fresh?: boolean; /** A picture that is a page of its own. */ flat?: boolean }
interface Now { list: Chapter[]; at: number; info: Record<string, string>; files: Record<string, Uint8Array>; gone: string[] }

export async function openBook(_name: string, bytes: Bytes, frame: Frame): Promise<Surface> {
  let files: Record<string, Uint8Array>, sum = 0
  try { files = unzipSync(bytes, { filter: (f) => (sum += f.originalSize) < MOST }) } catch { throw bad() }
  const box = files['META-INF/container.xml'], opfAt = box && named(xml(text(box))!, 'rootfile')[0]?.getAttribute('full-path')
  if (!opfAt || !files[opfAt]) throw bad('This is not an e-book, or it is damaged.')
  const locks = files['META-INF/encryption.xml']
  if (locks && named(xml(text(locks))!, 'EncryptionMethod').some((e) => !/2008\/embedding|adobe\.com\/pdf\/enc|obfuscation/i.test(e.getAttribute('Algorithm') ?? '') && e.parentElement?.localName === 'EncryptedData')) throw new Error('This book is locked to the program it was bought for. Vein cannot open it.')
  const opf = xml(text(files[opfAt]))!, part = (n: string) => kids(opf.documentElement).find((e) => e.localName === n), manifest = part('manifest'), spine = part('spine'), meta = part('metadata')
  if (!manifest || !spine) throw bad()
  const items = new Map(kids(manifest).map((e) => [e.getAttribute('id') ?? '', { path: join(opfAt, plainly(e.getAttribute('href') ?? '')), type: e.getAttribute('media-type') ?? '', props: e.getAttribute('properties') ?? '', e }]))
  // Chapters have their names in one table of contents or two, an old one and a new one.
  const navAt = [...items.values()].find((i) => /\bnav\b/.test(i.props))?.path, ncxAt = (items.get(spine.getAttribute('toc') ?? '') ?? [...items.values()].find((i) => i.type === 'application/x-dtbncx+xml'))?.path
  const nav = navAt && files[navAt] ? xml(text(files[navAt]), true) : null, ncx = ncxAt && files[ncxAt] ? xml(text(files[ncxAt]), true) : null
  const names = new Map<string, string>(), name = (from: string, to: string | null, say: string | null | undefined) => { const p = to && join(from, plainly(to.split('#')[0])); if (p && say?.trim() && !names.has(p)) names.set(p, say.trim().replace(/\s+/g, ' ')) }
  const toc = nav && (named(nav, 'nav').find((e) => /\btoc\b/.test(e.getAttributeNS('http://www.idpf.org/2007/ops', 'type') ?? e.getAttribute('epub:type') ?? '')) ?? named(nav, 'nav')[0])
  if (toc) for (const a of named(toc, 'a')) name(navAt!, a.getAttribute('href'), a.textContent)
  if (ncx) for (const p of named(ncx, 'navPoint')) name(ncxAt!, kids(p).find((e) => e.localName === 'content')?.getAttribute('src') ?? null, kids(p).find((e) => e.localName === 'navLabel')?.textContent)
  const list: Chapter[] = []
  for (const r of kids(spine)) { const id = r.getAttribute('idref') ?? '', i = items.get(id); if (i && files[i.path] && /html|xml|^image\//.test(i.type)) list.push({ id, path: i.path, title: names.get(i.path) ?? '', flat: /^image\//.test(i.type) }) }
  if (!list.length) throw bad('This book has no pages that Vein can show.')
  for (const c of list) c.title ||= (!c.flat && /<h[1-6][^>]*>([\s\S]*?)<\/h[1-6]>/i.exec(text(files[c.path]))?.[1].replace(/<[^>]+>/g, '').trim().replace(/\s+/g, ' ').slice(0, 80)) || c.path.split('/').pop()!.replace(/\.\w+$/, '')
  const INFO: [string, string][] = [['title', 'Title'], ['creator', 'Author'], ['language', 'Language'], ['publisher', 'Publisher'], ['description', 'About']], tag = (n: string) => kids(meta).find((e) => e.localName === n && e.namespaceURI === DC)
  const first: Now = { list, at: 0, info: Object.fromEntries(INFO.map(([k]) => [k, tag(k)?.textContent ?? ''])), files: {}, gone: [] }, past = new Past<Now>(first)

  const urls = new Map<string, string>(), fetch = (p: string): string | null => { const b = past.now.files[p] ?? files[p]; if (!b) return null; let u = urls.get(p); if (!u) { const k = p.split('.').pop()!.toLowerCase(); u = URL.createObjectURL(new Blob([(/^css$/.test(k) ? strToU8(css(p)) : b) as Bytes], { type: k === 'svg' ? 'image/svg+xml' : k === 'css' ? 'text/css' : sort(b, p) || ({ ttf: 'font/ttf', otf: 'font/otf', woff: 'font/woff', woff2: 'font/woff2' } as Record<string, string>)[k] || '' })); urls.set(p, u) } return u }
  const bent = (s: string, from: string) => s.replace(/url\(\s*(["']?)([^"')]+)\1\s*\)/gi, (a, _q, to) => { const u = /^(data|blob|#)/.test(to) ? null : fetch(join(from, plainly(to.split('#')[0]))); return u ? `url("${u}")` : a })
  const css = (p: string, deep = 0): string => bent(text(past.now.files[p] ?? files[p] ?? new Uint8Array()).replace(/@import\s+(?:url\(\s*)?["']?([^"')\s;]+)["']?\s*\)?[^;]*;/gi, (_, to) => (deep < 5 ? css(join(p, plainly(to)), deep + 1) : '')), p)
  /** The parts of a chapter: what comes before the words, the words, and what comes after. */
  const source = (c: Chapter): { before: string; after: string; d: Document; body: Element | null; loose: boolean } => {
    const s = text(past.now.files[c.path] ?? files[c.path]), m = /<body\b(?:[^>"']|"[^"]*"|'[^']*')*>/i.exec(s), e = s.lastIndexOf('</body'), x = new DOMParser().parseFromString(s, 'application/xhtml+xml'), loose = x.getElementsByTagName('parsererror').length > 0, d = loose ? new DOMParser().parseFromString(s, 'text/html') : x
    return { before: m ? s.slice(0, m.index + m[0].length) : '', after: m && e > m.index ? s.slice(e) : '', d, body: named(d, 'body')[0] ?? null, loose }
  }
  /** XML as the HTML a page can hold. */
  const toHtml = (b: Element | null) => { const t = document.implementation.createHTMLDocument('').body; if (b) for (const n of b.childNodes) t.append(t.ownerDocument.importNode(n, true)); return t.innerHTML }
  /** And back. What is still the same keeps the words of the file: HTML knows less than XML, and would bend what nobody touched. */
  const toXml = (html: string, from: Element | null) => {
    const known = new Set([...(from?.attributes ?? []), ...(from?.ownerDocument.documentElement.attributes ?? [])].filter((a) => a.name.startsWith('xmlns:')).map((a) => ` ${a.name}="${a.value}"`))
    const parse = (t: string) => new DOMParser().parseFromString(`<body>${t}`, 'text/html').body, s = new XMLSerializer(), same = (a: Node, b: Node) => a.nodeType === b.nodeType && (a instanceof Element ? a.outerHTML === (b as Element).outerHTML : a.nodeValue === b.nodeValue)
    const put = (n: Node, home: string | null) => { let t = s.serializeToString(n); for (const k of known) t = t.split(k).join(''); return home === XHTML ? t.replace(/^<[^>]*/, (a) => a.replace(` xmlns="${XHTML}"`, '')) : t }, open = (e: Element, home: string | null) => { const t = put(e.cloneNode(false), home); return [t.replace(/\s*\/>$|><\/[^>]*>$/, '>'), `</${e.nodeName}>`] }
    /** `own`: the nodes of the file. `was`: the same as HTML. `now`: what the page says. */
    const melt = (own: Node[], was: Node[], now: Node[], home: string | null): string => {
      if (own.length !== was.length || own.some((o, i) => o.nodeType !== was[i].nodeType || o.nodeName.toLowerCase() !== was[i].nodeName.toLowerCase())) return now.map((n) => put(n, home)).join('')
      let a = 0, out = ''
      for (let k = 0; k < now.length; k++) {
        const n = now[k]; let at = a; while (at < was.length && !same(was[at], n)) at++
        if (at < was.length) { out += put(own[at], home); a = at + 1; continue }
        // Changed inside: what is around it stays when the one in its place has the same name and nothing later fits.
        const w = was[a], o = own[a]
        if (w instanceof Element && n instanceof Element && w.nodeName === n.nodeName && !now.slice(k + 1).some((x) => same(x, w))) { a++; if ((w.cloneNode(false) as Element).outerHTML === (n.cloneNode(false) as Element).outerHTML && o.childNodes.length) { const [x, y] = open(o as Element, home); out += x + melt([...o.childNodes], [...w.childNodes], [...n.childNodes], (o as Element).namespaceURI) + y } else out += put(n, home) } else { if (w && n.nodeType === 3 && w.nodeType === 3) a++; out += put(n, home) }
      }
      return out
    }
    const now = [...parse(html).childNodes]
    return (from ? melt([...from.childNodes], [...parse(toHtml(from)).childNodes], now, from.namespaceURI) : now.map((n) => put(n, XHTML)).join('')).replace(/&nbsp;/g, '&#160;')
  }
  const dress = (html: string, at: string) => {
    const d = new DOMParser().parseFromString(`<body>${html}`, 'text/html')
    for (const x of d.querySelectorAll('[src],[poster],[style*="url("],image')) {
      const old: string[] = []
      for (const k of ['src', 'poster', 'style', 'xlink:href', 'href']) { const v = x.getAttribute(k); if (v === null || (k.endsWith('href') && x.localName !== 'image')) continue; const now = k === 'style' ? bent(v, at) : /^(data|blob|https?):/.test(v) ? v : fetch(join(at, plainly(v.split('#')[0]))) ?? v; if (now !== v) { old.push(`${k}=${v}`); x.setAttribute(k, now) } }
      if (old.length) x.setAttribute(SRC, old.join('\n'))
    }
    return d.body.innerHTML
  }

  let timer = 0, pend = false, base = '', here = 0
  const later = () => { pend = true; clearTimeout(timer); timer = window.setTimeout(commit, 700); frame.touch() }
  const page = await live(frame, later, (b, n) => {
    const kind = sort(b, n) || 'image/png', ext = ({ 'image/jpeg': 'jpg', 'image/svg+xml': 'svg' } as Record<string, string>)[kind] ?? kind.split('/')[1], c = past.now.list[here]; let p = ''
    for (let i = 1; !p || files[p] || added[p]; i++) p = join(opfAt, `images/added-${i}.${ext}`)
    added[p] = b; return { show: fetch2(p, b, kind), say: way(c.path, p) }
  }, (to) => { const p = join(past.now.list[here].path, plainly(to.split('#')[0])), i = past.now.list.findIndex((c) => c.path === p); if (i >= 0) turn(i) })
  /** Pictures put in. Those still on a page when the book is saved go into it. */
  const added: Record<string, Uint8Array> = {}, fetch2 = (p: string, b: Uint8Array, type: string) => { const u = URL.createObjectURL(new Blob([b as Bytes], { type })); urls.set(p, u); return u }
  function commit() { clearTimeout(timer); if (!pend) return; pend = false; const html = page.html(), now = past.now; if (html !== base && !now.list[here].flat) { base = html; past.put({ ...now, at: here, list: now.list.map((c, i) => (i === here ? { ...c, body: html } : c)), files: Object.keys(added).length ? { ...now.files, ...added } : now.files }) } frame.touch() }
  const show = (spot: number[] | null = null) => {
    const c = past.now.list[here]
    if (c.flat) { page.show(`<style ${OWN}>body{margin:0;text-align:center}img{max-width:100%}</style>`, `<img alt="" src="${fetch(c.path)}">`, []); page.doc.body.contentEditable = 'false'; base = page.html(); pages(); frame.touch(); return }
    const s = source(c), head = named(s.d, 'head')[0], body = c.body ?? toHtml(s.body)
    const sheets = kids(head).map((e) => (e.localName === 'style' ? `<style ${OWN}>${bent(e.textContent ?? '', c.path)}</style>` : e.localName === 'link' && /stylesheet/i.test(e.getAttribute('rel') ?? '') ? `<style ${OWN}>${css(join(c.path, plainly(e.getAttribute('href') ?? '')))}</style>` : '')).join('')
    page.show(`<style ${OWN}>body{margin:0;padding:48px 56px;font:16px/1.6 Georgia,"Times New Roman",serif}</style>${sheets}<style ${OWN}>html{height:auto!important}body{min-height:200px;height:auto!important;max-width:none!important}aside[epub\\:type]{display:block!important}</style>`, dress(body, c.path), [...(s.body?.attributes ?? [])].map((a): [string, string] => [a.name, a.value]))
    base = page.html(); page.back(spot); pages(); frame.touch()
  }
  function turn(i: number) { commit(); here = Math.max(0, Math.min(i, past.now.list.length - 1)); desk.scrollTop = 0; show() }
  const side = h('div', { class: 'chapters', role: 'list' }), paper = h('div', { class: 'read bookpage' }, page.el), desk = h('div', { class: 'desk plainly' }, paper)
  const pages = () => { side.replaceChildren(h('h3', {}, 'Chapters'), ...past.now.list.map((c, i) => h('button', { class: 'chapter' + (i === here ? ' on' : ''), role: 'listitem', title: c.title, 'aria-current': i === here ? 'true' : undefined, onclick: () => turn(i), ondblclick: () => rename(i) }, c.title)), h('button', { class: 't', onclick: () => add() }, 'Add a chapter')); side.querySelector('.on')?.scrollIntoView({ block: 'nearest' }) }
  const change = (p: Partial<Now>, at = here) => { commit(); past.put({ ...past.now, ...p, at }); here = at; show() }
  const rename = (i: number) => { if (!frame.looking) void frame.ask('Chapter', [{ id: 'v', label: 'Name', value: past.now.list[i].title }]).then((a) => { if (a?.v.trim()) { commit(); change({ list: past.now.list.map((c, k) => (k === i ? { ...c, title: a.v.trim() } : c)) }) } }) }
  const add = (title = 'New chapter', i = here) => {
    commit(); const like = past.now.list.slice(0, i + 1).reverse().find((c) => !c.flat) ?? past.now.list.find((c) => !c.flat) ?? past.now.list[i], s = source(like), head = kids(named(s.d, 'head')[0]).filter((e) => e.localName === 'link' && /stylesheet/i.test(e.getAttribute('rel') ?? '')).map((e) => `<link rel="stylesheet" type="text/css" href="${esc(e.getAttribute('href') ?? '')}"/>`).join('')
    let n = 1, path = '', id = ''
    do { path = join(like.path, `chapter-added-${n}.xhtml`); id = `added-${n++}` } while (files[path] || past.now.files[path] || items.has(id) || past.now.list.some((c) => c.id === id))
    const page = `<?xml version="1.0" encoding="utf-8"?>\n<!DOCTYPE html>\n<html xmlns="${XHTML}" xmlns:epub="http://www.idpf.org/2007/ops">\n<head><title>${esc(title)}</title>${head}</head>\n<body><h1>${esc(title)}</h1><p><br/></p></body>\n</html>\n`
    change({ files: { ...past.now.files, [path]: strToU8(page) }, list: [...past.now.list.slice(0, i + 1), { id, path, title, fresh: true }, ...past.now.list.slice(i + 1)] }, i + 1)
  }
  const drop = (i: number) => { commit(); const l = past.now.list; if (l.length < 2) { frame.say('A book needs at least one chapter.'); return } change({ list: l.filter((_, k) => k !== i), gone: [...past.now.gone, l[i].path] }, Math.min(i, l.length - 2)) }
  const move = (i: number, by: number) => { commit(); const l = [...past.now.list], [c] = l.splice(i, 1); if (i + by < 0 || i + by > l.length) return; l.splice(i + by, 0, c); change({ list: l }, i + by) }
  const about = () => { commit(); void frame.ask('About this book', INFO.map(([id, label]): Field => ({ id, label, value: past.now.info[id], kind: id === 'description' ? 'area' : 'text' }))).then((a) => { if (a) change({ info: { ...a } }) }) }

  function write(): Bytes {
    const now = past.now, out: Record<string, Uint8Array> = { ...files }, o = opf.cloneNode(true) as Document, el = (n: string) => kids(o.documentElement).find((e) => e.localName === n)!, man = el('manifest'), sp = el('spine'), md = el('metadata'), ns = o.documentElement.namespaceURI, put = (p: string, d: Document, s: string) => { out[p] = strToU8((/^\s*<\?xml[^>]*>\s*(<!DOCTYPE[^>[]*>\s*)?/.exec(s)?.[0].replace(/encoding=["'][^"']*["']/, 'encoding="utf-8"') ?? '') + new XMLSerializer().serializeToString(d.documentElement) + '\n') }
    const make = (parent: Element, n: string, a: Record<string, string>) => { const e = o.createElementNS(ns, n); for (const k in a) e.setAttribute(k, a[k]); parent.append(e); return e }
    const used = now.list.map((c) => c.body ?? '').join('')
    for (const c of now.list) {
      if (c.fresh) { out[c.path] = now.files[c.path]; make(man, 'item', { id: c.id, href: way(opfAt!, c.path), 'media-type': 'application/xhtml+xml' }) }
      if (c.body === undefined) continue
      const s = source(c), x = toXml(c.body, s.loose ? null : s.body), head = s.before || `<?xml version="1.0" encoding="utf-8"?>\n<html xmlns="${XHTML}"><head><title>${esc(c.title)}</title></head><body>`
      out[c.path] = strToU8(head.replace(/^(\s*<\?xml[^>]*encoding=["'])[^"']*/, '$1utf-8') + x + (s.after || '</body></html>'))
    }
    let n = 0
    for (const p in now.files) if (!now.list.some((c) => c.path === p) && !/chapter-added-\d+\.xhtml$/.test(p) && used.includes(p.split('/').pop()!)) { out[p] = now.files[p]; while (items.has(`picture-added-${++n}`)); make(man, 'item', { id: `picture-added-${n}`, href: way(opfAt!, p), 'media-type': sort(now.files[p], p) || 'image/png' }) }
    const gone = new Set(now.gone.filter((p) => !now.list.some((c) => c.path === p)))
    for (const e of kids(man)) if (gone.has(join(opfAt!, plainly(e.getAttribute('href') ?? '')))) e.remove()
    for (const p of gone) delete out[p]
    // The order of reading. What is no page of its own, such as a cover made elsewhere, keeps its place at the front.
    const refs = new Map(kids(sp).map((r) => [r.getAttribute('idref') ?? '', r])), order = now.list.map((c) => c.id), before = first.list.map((c) => c.id)
    if (order.join('\n') !== before.join('\n')) { for (const id of before) refs.get(id)?.remove(); for (const id of order) { const r = refs.get(id); if (r) sp.append(r); else make(sp, 'itemref', { idref: id }) } }
    for (const [k] of INFO) if (now.info[k] !== first.info[k]) { let e = kids(md).find((x) => x.localName === k && x.namespaceURI === DC); if (!now.info[k].trim()) { if (k !== 'title' && k !== 'language') e?.remove(); continue } if (!e) { e = o.createElementNS(DC, 'dc:' + k); md.append(e) } e.textContent = now.info[k] }
    const when = kids(md).find((e) => e.getAttribute('property') === 'dcterms:modified'); if (when) when.textContent = new Date().toISOString().replace(/\.\d+/, '')
    put(opfAt!, o, text(files[opfAt!]))
    // Both tables of contents follow: names, new chapters, and those that are gone.
    const was = new Map(first.list.map((c) => [c.path, c.title])), moved = now.list.filter((c) => was.has(c.path)).map((c) => c.path).join('\n') !== first.list.filter((c) => now.list.some((x) => x.path === c.path)).map((c) => c.path).join('\n')
    const news = now.list.some((c) => c.fresh || was.get(c.path) !== c.title) || gone.size || moved
    const table = (d: Document, at: string, entry: string, link: (e: Element) => string | null, say: (e: Element, s: string) => void, fresh: (c: Chapter, like: Element | null) => Element, top: Element) => {
      const to = (e: Element) => { const l = link(e); return l ? join(at, plainly(l.split('#')[0])) : '' }, own = () => kids(top).filter((e) => e.localName === entry)
      for (const e of [...top.getElementsByTagName('*')].filter((e) => e.localName === entry)) if (gone.has(to(e))) { const inner = [...e.children].flatMap((x) => (x.localName === entry ? [x] : x.localName === 'ol' ? [...x.children] : [])); e.replaceWith(...inner) }
      for (const c of now.list) { const e = [...top.getElementsByTagName('*')].find((x) => x.localName === entry && to(x) === c.path); if (e && was.get(c.path) !== c.title) say(e, c.title) }
      now.list.forEach((c, i) => { if (!c.fresh) return; const prior = now.list.slice(0, i).reverse().map((q) => own().find((e) => to(e) === q.path)).find(Boolean) ?? null, e = fresh(c, prior ?? own()[0] ?? null); if (prior) prior.after(e); else top.prepend(...kids(top).filter((x) => x.localName !== entry), e) })
      if (moved && own().length === top.children.length - kids(top).filter((x) => x.localName !== entry).length) { const at2 = (e: Element) => { const k = now.list.findIndex((c) => c.path === to(e)); return k < 0 ? 1e9 : k }; const l = own(), sorted = [...l].sort((x, y) => at2(x) - at2(y)); for (const n of [...top.childNodes]) if (n.nodeType === 3 && !n.nodeValue!.trim()) n.remove(); for (const e of sorted) top.append('\n', e); top.append('\n') }
    }
    if (news && nav && toc) { const d = nav.cloneNode(true) as Document, all = named(nav, 'nav'), t = named(d, 'nav')[all.indexOf(toc)], ol = kids(t).find((e) => e.localName === 'ol'); if (ol) { const a = (e: Element) => kids(e).find((x) => x.localName === 'a'); table(d, navAt!, 'li', (e) => a(e)?.getAttribute('href') ?? null, (e, s) => { a(e)!.textContent = s }, (c) => { const li = d.createElementNS(XHTML, 'li'), q = d.createElementNS(XHTML, 'a'); q.setAttribute('href', way(navAt!, c.path)); q.textContent = c.title; li.append(q); return li }, ol); if (!now.list.some((c) => c.path === navAt && c.body !== undefined)) put(navAt!, d, text(files[navAt!])) } }
    if (news && ncx) {
      const d = ncx.cloneNode(true) as Document, top = named(d, 'navMap')[0], N = d.documentElement.namespaceURI, kid = (e: Element, n: string) => kids(e).find((x) => x.localName === n); let k = 0
      if (top) { table(d, ncxAt!, 'navPoint', (e) => kid(e, 'content')?.getAttribute('src') ?? null, (e, s) => { const t = kid(e, 'navLabel'); const q = t && kid(t, 'text'); if (q) q.textContent = s }, (c) => { const e = d.createElementNS(N, 'navPoint'), l = d.createElementNS(N, 'navLabel'), t = d.createElementNS(N, 'text'), q = d.createElementNS(N, 'content'); e.setAttribute('id', 'nav-' + c.id); t.textContent = c.title; l.append(t); q.setAttribute('src', way(ncxAt!, c.path)); e.append(l, q); return e }, top); for (const e of named(d, 'navPoint')) e.setAttribute('playOrder', String(++k)); put(ncxAt!, d, text(files[ncxAt!])) }
    }
    const zip: Record<string, [Uint8Array, { level: 0 | 6 }]> = { mimetype: [strToU8('application/epub+zip'), { level: 0 }] }
    for (const p in out) if (p !== 'mimetype' && !p.endsWith('/')) zip[p] = [out[p], { level: /\.(jpe?g|png|gif|webp|mp3|m4a|mp4|woff2?)$/i.test(p) ? 0 : 6 }]
    return zipSync(zip) as Bytes
  }
  let zoom = 1
  const zooms = () => [50, 75, 100, 125, 150, 200].map((z) => ({ group: 'View', name: `Zoom to ${z}%`, run: () => { zoom = z / 100; paper.style.setProperty('zoom', String(zoom)) } }))
  const go = (by: number) => { commit(); const was = past.now, n = past.go(by); if (!n) return; const spot = was.at === n.at ? page.place() : null; here = Math.min(n.at, n.list.length - 1); if (by < 0 && was.at !== n.at && was.at < n.list.length) here = was.at; show(spot) }
  await new Promise((ok) => { const t = h('div', { style: 'position:absolute;visibility:hidden;width:800px' }); page.el.addEventListener('load', () => setTimeout(() => { show(); t.remove(); ok(0) }), { once: true }); document.body.append(t); t.append(desk) })
  const surface: Surface = {
    el: desk, side,
    state(id) { if (id === 'undo' || id === 'redo') return { able: past.able[id] || (id === 'undo' && pend) }; if (id === 'zoom') return { value: Math.round(zoom * 100) + '%' }; return page.state(id) },
    run(id, v) { if (id === 'undo') return go(-1); if (id === 'redo') return go(1); page.run(id, v) },
    more: (): More[] => [{ name: 'Title, author and language of the book…', group: 'Book', run: about }, { name: 'Add a chapter after this one', group: 'Chapter', run: () => add() }, { name: 'Rename this chapter…', group: 'Chapter', run: () => rename(here) }, ...(here ? [{ name: 'Move this chapter up', group: 'Chapter', run: () => move(here, -1) }] : []), ...(here < past.now.list.length - 1 ? [{ name: 'Move this chapter down', group: 'Chapter', run: () => move(here, 1) }] : []), { name: 'Delete this chapter', group: 'Chapter', run: () => drop(here) }, ...page.more(), ...zooms()],
    async save() { commit(); return past.id ? write() : bytes },
    revision: () => (pend ? -1 : past.id), status: () => `Chapter ${here + 1} of ${past.now.list.length}  ·  ${page.text().split(/\s+/).filter((x) => /[\p{L}\p{N}]/u.test(x)).length} words here`,
    find(q, step) {
      // On to the next chapter that has it, and around.
      const r = page.find(q, step); if (!q.text || (r.of && step === 0)) return r
      const n = past.now.list.length, like = (c: Chapter) => { const s = c.body ?? toHtml(source(c).body), t = new DOMParser().parseFromString(s, 'text/html').body.textContent ?? ''; return q.exact ? t.includes(q.text) : t.toLowerCase().includes(q.text.toLowerCase()) }
      if (r.of && !(step > 0 && r.at === 1) && !(step < 0 && r.at === r.of)) return r
      for (let k = 1; k < n; k++) { const i = (here + (step < 0 ? -k : k) + n * k) % n; if (like(past.now.list[i])) { turn(i); const s = page.find(q, 0); return step < 0 ? page.find(q, -1) : s } }
      return r
    },
    replace(q, by, all) {
      if (!all) return page.replace(q, by, false)
      commit(); const back = here; let n = 0
      for (let i = 0; i < past.now.list.length; i++) { if (past.now.list[i].flat) continue; const s = past.now.list[i].body ?? toHtml(source(past.now.list[i]).body); if (!(q.exact ? s.includes(q.text) : s.toLowerCase().includes(q.text.toLowerCase())) && !/ /.test(q.text)) continue; turn(i); const k = page.replace(q, by, true); if (k) { n += k; pend = true; commit() } }
      turn(back); return n
    },
    async agent(q: Ask) {
      if (q.page) turn(q.page - 1)
      if (q.do === 'read') { commit(); return { kind: 'book', ...past.now.info, chapters: past.now.list.map((c) => c.title), chapter: here + 1, text: page.text() } }
      if (q.do === 'pick') { if (!q.text || !page.pick(q.text, q.nth)) throw new Error('Those words are not in this chapter.'); return { picked: page.picked() } }
      const s = q.set ?? {}, info = Object.fromEntries(INFO.filter(([k]) => s[k] !== undefined).map(([k]) => [k, String(s[k])]))
      if (Object.keys(info).length) change({ info: { ...past.now.info, ...info } })
      if (s.add) add(String(s.add)); if (s.name) { commit(); change({ list: past.now.list.map((c, i) => (i === here ? { ...c, title: String(s.name) } : c)) }) } if (s.move) move(here, +s.move); if (s.delete) drop(here)
      if (q.text !== undefined) { if (past.now.list[here].flat) throw new Error('This page of the book is a picture.'); if (!page.place()) { const t = page.doc.getSelection()!; t.selectAllChildren(page.doc.body); t.collapseToEnd() } page.el.focus(); page.doc.execCommand('insertText', false, q.text); pend = true }
      commit(); return { kind: 'book', chapter: here + 1, chapters: past.now.list.map((c) => c.title) }
    },
    look: () => { page.doc.body.contentEditable = String(!frame.looking && !past.now.list[here].flat) },
    focus: () => { page.el.focus(); page.doc.body?.focus() },
    close: () => { clearTimeout(timer); for (const u of urls.values()) URL.revokeObjectURL(u) },
  }
  keys(desk, (id) => { if (!frame.looking) surface.run(id) })
  return surface
}
