/**
 * Kinds of files that are only shown, never changed: old Office files, OpenDocument, e-mail, fonts, drawings and newer
 * pictures. The system has programs for some of these on one computer and not on the next, so here they look the same everywhere.
 */
import { h, extOf, type Ask, type Bytes, type Find, type Frame, type Surface } from './kit'
import { rtf } from './rtf'
import { doc, ppt } from './legacy'
import { eml, letter, msg } from './mail'
import { odp, odt } from './open'
import { vsdx } from './visio'
import { toXlsx } from './oldtables'
import { EXRLoader } from 'three/examples/jsm/loaders/EXRLoader.js'
import { FloatType } from 'three'
import init, { JxlImage } from 'jxl-oxide-wasm'
import { decompress as unbrotli } from 'brotli/decompress'
import { unzlibSync } from 'fflate'

declare global { interface Window { VeinTables: (name: string, bytes: Bytes) => Bytes } }

/** What every one of them can do: be read, be searched, be shown larger. */
function surface(frame: Frame, el: HTMLElement, what: string, zoom: (z: number) => void, more: { w?: number; h?: number; pages?: number; close?(): void } = {}): Surface {
  let z = 1; const to = (n: number) => { z = Math.min(16, Math.max(0.1, n)); zoom(z); frame.touch() }
  el.addEventListener('wheel', (e) => { if (!(e.ctrlKey || e.metaKey)) return; e.preventDefault(); to(z * Math.exp(-e.deltaY / 300)) }, { passive: false })
  el.addEventListener('keydown', (e) => { if (!(e.ctrlKey || e.metaKey)) return; if (e.key === '=' || e.key === '+') to(z * 1.25); else if (e.key === '-') to(z / 1.25); else if (e.key === '0') to(1); else return; e.preventDefault() })
  let hits: Range[] = [], at = -1, was = ''
  return {
    el, state: () => undefined, run() {}, save: async () => { throw new Error('This kind of file can only be shown.') }, revision: () => 0, status: () => what, close() { more.close?.() },
    focus() { (el.querySelector<HTMLElement>('[tabindex]') ?? el).focus({ preventScroll: true }) },
    find(q: Find, step) {
      const key = JSON.stringify(q)
      if (key !== was) { was = key; hits = []; at = -1
        const nodes: [Text, number][] = []; let all = ''; const walk = document.createTreeWalker(el, NodeFilter.SHOW_TEXT); while (q.text && walk.nextNode()) { const t = walk.currentNode as Text; nodes.push([t, all.length]); all += t.data; if (t.parentElement?.lastChild === t && /^(P|DIV|TD|H\d)$/.test(t.parentElement.tagName)) all += '\n' }
        const re = q.text ? new RegExp((q.word ? '(?<![\\p{L}\\p{N}])' : '') + q.text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + (q.word ? '(?![\\p{L}\\p{N}])' : ''), q.exact ? 'gu' : 'giu') : null
        const where = (n: number): [Text, number] => { let a = 0, b = nodes.length - 1; while (a < b) { const m = (a + b + 1) >> 1; if (nodes[m][1] <= n) a = m; else b = m - 1 } return [nodes[a][0], Math.min(n - nodes[a][1], nodes[a][0].length)] }
        if (re) for (const m of all.matchAll(re)) { const r = new Range(), s = where(m.index), e = where(m.index + m[0].length - 1); r.setStart(...s); r.setEnd(e[0], Math.min(e[1] + 1, e[0].length)); hits.push(r); if (hits.length >= 5000) break } }
      if (!hits.length) return { at: 0, of: 0 }; at = step === 0 ? Math.max(0, at) : (at + step + hits.length) % hits.length; const s = getSelection(); s?.removeAllRanges(); s?.addRange(hits[at]); hits[at].startContainer.parentElement?.scrollIntoView({ block: 'center' }); return { at: at + 1, of: hits.length }
    },
    async agent(q: Ask) { if (q.do !== 'read') throw new Error('This kind of file can only be read in Vein.'); const f = el.querySelector('iframe'); return { text: [el.innerText, f?.contentDocument?.body?.innerText].filter(Boolean).join('\n').slice(0, 400000), pages: more.pages, width: more.w, height: more.h } },
  }
}

function paper(frame: Frame, page: HTMLElement, what: string): Surface {
  const desk = h('div', { class: 'desk', tabindex: '0' }, page); return surface(frame, desk, what, (z) => page.style.setProperty('zoom', String(z)))
}
function deck(frame: Frame, d: { w: number; h: number; slides: HTMLElement[] }, what: string): Surface {
  if (!d.slides.length) throw new Error('There is nothing in this file to show.')
  const roll = h('div', { class: 'roll', tabindex: '0' }, ...d.slides); let z = 1; const fit = () => { const w = roll.clientWidth - 48; if (w > 0) for (const s of d.slides) s.style.setProperty('zoom', String(Math.min(1.6, w / parseFloat(s.style.width), Math.max(0.3, (roll.clientHeight - 40) / parseFloat(s.style.height)) * (d.slides.length > 1 ? 1.15 : 1)) * z)) }, o = new ResizeObserver(fit); o.observe(roll); const n = d.slides.length
  return surface(frame, roll, `${n} ${what}${n > 1 ? 's' : ''}`, (v) => { z = v; fit() }, { pages: n, close: () => o.disconnect() })
}
async function picture(frame: Frame, list: { src: string | HTMLCanvasElement; name?: string }[], what: string, said?: [number, number]): Promise<Surface> {
  const pics = await Promise.all(list.map(async (p) => { if (typeof p.src !== 'string') return p.src; const i = h('img', { src: p.src, alt: '' }); await i.decode().catch(() => { if (!i.complete || !i.naturalWidth) throw new Error('This picture is damaged, or this computer cannot draw it.') }); return i }))
  const first = pics[0], size = (e: HTMLCanvasElement | HTMLImageElement): [number, number] => (e instanceof HTMLCanvasElement ? [e.width, e.height] : [e.naturalWidth || 300, e.naturalHeight || 150]), [w, hh] = said ?? size(first), one = pics.length === 1, drawn = what.startsWith('Drawing')
  const hang = h('div', { class: one ? 'hang' : 'hang many', tabindex: '0' }, ...pics.map((e, i) => (one ? e : h('figure', {}, e, h('figcaption', {}, list[i].name ?? ''))))); let z = 1
  const fit = () => { if (!one) { pics.forEach((e) => { e.style.width = size(e)[0] * z + 'px' }); return } const s = Math.min((hang.clientWidth - 32) / w, (hang.clientHeight - 32) / hh, drawn ? Infinity : 1) * z; if (s > 0) { first.style.width = w * s + 'px'; first.style.height = hh * s + 'px' } }, o = new ResizeObserver(fit); o.observe(hang)
  return surface(frame, hang, `${what}, ${w} × ${hh}`, (v) => { z = v; fit() }, { w, h: hh, close: () => { o.disconnect(); for (const p of list) if (typeof p.src === 'string' && p.src.startsWith('blob:')) URL.revokeObjectURL(p.src) } })
}
const url = (b: BlobPart, type: string) => URL.createObjectURL(new Blob([b], { type }))

/** A drawing that names no size of its own has the size of its view box. The browser would make one up. */
function svgSize(b: Bytes): [number, number] | undefined {
  const r = new DOMParser().parseFromString(new TextDecoder().decode(b), 'image/svg+xml').documentElement, own = (k: string) => /^\s*[\d.]+\s*(?!%)[a-z]*\s*$/i.test(r.getAttribute(k) ?? ''), box = (r.getAttribute('viewBox') ?? '').trim().split(/[\s,]+/).map(Number)
  return !own('width') && !own('height') && box.length === 4 && box[2] > 0 && box[3] > 0 ? [Math.round(box[2]) || 1, Math.round(box[3]) || 1] : undefined
}

/** Every size in an icon file, the largest first. */
function ico(b: Bytes): { src: string; name: string }[] {
  const v = new DataView(b.buffer, b.byteOffset, b.byteLength), out: { src: string; name: string; n: number }[] = []; if (b.length < 22 || v.getUint16(0, true) !== 0) throw new Error('This icon is damaged.')
  for (let i = 0; i < Math.min(64, v.getUint16(4, true)) && 22 + i * 16 <= b.length; i++) { const e = 6 + i * 16, w = b[e] || 256, hh = b[e + 1] || 256, n = v.getUint32(e + 8, true), at = v.getUint32(e + 12, true); if (at + n > b.length || n < 8) continue; const d = b.slice(at, at + n); let src: string; if (d[0] === 0x89) src = url(d, 'image/png'); else { const o = new Uint8Array(22 + n), q = new DataView(o.buffer); o.set(b.subarray(0, 4)); q.setUint16(4, 1, true); o.set(b.subarray(e, e + 12), 6); q.setUint32(18, 22, true); o.set(d, 22); src = url(o, 'image/x-icon') } out.push({ src, name: `${w} × ${hh}`, n: w * 1e9 + n }) }
  if (!out.length) throw new Error('This icon is damaged.'); return out.sort((x, y) => y.n - x.n)
}
/** Light beyond white is bent back softly, so lamps and skies keep their shape. */
function exr(b: Bytes): HTMLCanvasElement {
  const l = new EXRLoader(); l.setDataType(FloatType); const t = l.parse(b.slice().buffer) as unknown as { data: Float32Array; width: number; height: number }, { width: w, height: hh, data } = t, n = data.length / (w * hh), c = h('canvas', {}); c.width = w; c.height = hh; const x = c.getContext('2d')!, img = x.createImageData(w, hh), o = img.data
  const tone = (v: number) => { if (!(v > 0)) return 0; const s = v > 0.8 ? 0.8 + 0.2 * (1 - 0.2 / (v - 0.6)) : v; return 255 * (s <= 0.0031308 ? s * 12.92 : 1.055 * s ** (1 / 2.4) - 0.055) }
  for (let y = 0; y < hh; y++) for (let i = 0; i < w; i++) { const p = ((hh - 1 - y) * w + i) * n, q = (y * w + i) * 4; if (n >= 3) { o[q] = tone(data[p]); o[q + 1] = tone(data[p + 1]); o[q + 2] = tone(data[p + 2]); o[q + 3] = n > 3 ? 255 * Math.min(1, Math.max(0, data[p + 3])) : 255 } else { o[q] = o[q + 1] = o[q + 2] = tone(data[p]); o[q + 3] = 255 } }
  x.putImageData(img, 0, 0); return c
}
let ready: Promise<unknown> | null = null
async function jxl(b: Bytes): Promise<string> {
  ready ??= window.VeinData('jxldata').then((s) => init({ module_or_path: Uint8Array.from(atob(s), (c) => c.charCodeAt(0)) })); await ready
  const i = new JxlImage(); try { i.forceSrgb = true; i.feedBytes(b); if (!i.tryInit() || !i.loaded && !i.numLoadedKeyframes) throw new Error('damaged'); const r = i.render(0), png = r.encodeToPng(); return url(png as Bytes, 'image/png') } catch (x) { console.warn('jxl', x); throw new Error('This picture is damaged.') } finally { i.free() }
}

/** A font as lines of writing in it, small to large, and the letters it has. */
/** The tables of a font and where each begins. Fonts for the web come packed and are unpacked first; only the lines themselves stay as they are. */
function tables(b: Bytes): { b: Bytes; at: Map<string, number> } {
  const v = new DataView(b.buffer, b.byteOffset, b.byteLength), tag = (o: number) => String.fromCharCode(b[o], b[o + 1], b[o + 2], b[o + 3]), at = new Map<string, number>(), kind = tag(0)
  if (kind === 'wOFF') {
    const parts: Bytes[] = []; let n = 0
    for (let i = 0; i < v.getUint16(12); i++) { const e = 44 + i * 20, o = v.getUint32(e + 4), packed = v.getUint32(e + 8), whole = v.getUint32(e + 12); if (!/name|cmap/.test(tag(e)) || whole > 3e7) continue; const d = b.subarray(o, o + packed), p = packed < whole ? unzlibSync(d) : d; at.set(tag(e), n); parts.push(p); n += p.length }
    const out = new Uint8Array(n); n = 0; for (const p of parts) { out.set(p, n); n += p.length } return { b: out, at }
  }
  if (kind === 'wOF2') {
    if (tag(4) === 'ttcf' || v.getUint32(16) > 6e7) return { b, at }
    let o = 48, n = 0; const size = () => { let x = 0; for (let i = 0; i < 5; i++) { const c = b[o++]; x = x * 128 + (c & 127); if (c < 128) break } return x }
    for (let i = 0; i < v.getUint16(12); i++) { const f = b[o++], k = f & 63; let name = k === 0 ? 'cmap' : k === 5 ? 'name' : String(k); if (k === 63) { name = tag(o); o += 4 } const whole = size(), changed = k === 10 || k === 11 ? f >> 6 !== 3 : f >> 6 !== 0; at.set(name, n); n += changed ? size() : whole }
    return { b: new Uint8Array(unbrotli(b.slice(o, o + v.getUint32(20)))), at }
  }
  for (let i = 0; i < v.getUint16(4); i++) at.set(tag(12 + i * 16), v.getUint32(20 + i * 16))
  return { b, at }
}
async function font(frame: Frame, file: Bytes): Promise<Surface> {
  const name = 'shown' + Date.now(); let f: FontFace; try { f = await new FontFace(name, file.slice().buffer).load() } catch { throw new Error('This font is damaged.') } document.fonts.add(f)
  const about = { family: '', style: '', by: '', version: '' }, chars: number[] = []
  try { const { b, at: t } = tables(file), v = new DataView(b.buffer, b.byteOffset, b.byteLength)
    const n = t.get('name'); if (n !== undefined) for (let i = 0; i < v.getUint16(n + 2); i++) { const r = n + 6 + i * 12, pl = v.getUint16(r), lang = v.getUint16(r + 4), id = v.getUint16(r + 6), at = n + v.getUint16(n + 4) + v.getUint16(r + 10), s = b.subarray(at, at + v.getUint16(r + 8)), k = ({ 1: 'family', 16: 'family', 2: 'style', 17: 'style', 5: 'version', 9: 'by' } as Record<number, keyof typeof about>)[id]; if (k && (pl === 1 || lang === 0x409 || !about[k])) { const x = pl === 1 ? new TextDecoder('macintosh').decode(s) : new TextDecoder('utf-16be').decode(s); if (!about[k] || id > 15 || pl === 3) about[k] = x } }
    const c = t.get('cmap'); if (c !== undefined) { let best = 0, rank = 0; for (let i = 0; i < v.getUint16(c + 2); i++) { const o = c + v.getUint32(c + 8 + i * 8), k = v.getUint16(o); if (k === 12 && rank < 2) { best = o; rank = 2 } else if (k === 4 && !rank) { best = o; rank = 1 } } const has = new Set<number>(); if (rank === 2) for (let i = 0; i < v.getUint32(best + 12); i++) { const o = best + 16 + i * 12; for (let q = v.getUint32(o); q <= v.getUint32(o + 4) && has.size < 70000; q++) has.add(q) } else if (rank) { const s = v.getUint16(best + 6) / 2; for (let i = 0; i < s; i++) for (let q = v.getUint16(best + 16 + s * 2 + i * 2); q <= v.getUint16(best + 14 + i * 2) && q < 0xffff; q++) has.add(q) } chars.push(...[...has].filter((x) => x > 32 && !(x > 126 && x < 161)).sort((x, y) => x - y)) } } catch { /* the lines still show it */ }
  const latin = !chars.length || [65, 97, 101].every((c) => chars.includes(c)), few = latin ? [] : chars.slice(0, 24).map((c) => String.fromCodePoint(c)), line = latin ? 'The quick brown fox jumps over the lazy dog' : few.join(' ')
  const page = h('div', { class: 'face' }, h('h1', { style: `font-family:${name}` }, latin ? about.family || 'Aa Bb Cc' : few.slice(0, 8).join(' ')), h('div', { class: 'about' }, [about.family, about.style, about.by && 'by ' + about.by, about.version].filter(Boolean).join(' · ')), latin && h('div', { class: 'abc', style: `font-family:${name}` }, 'ABCDEFGHIJKLMNOPQRSTUVWXYZ\nabcdefghijklmnopqrstuvwxyz\n0123456789 .,:;!?&@#%()*+-=/'), ...[12, 16, 20, 28, 40, 56, 72].map((s) => h('div', { class: 'line' }, h('span', {}, String(s)), h('p', { style: `font:${s}px/1.25 ${name}` }, line))), chars.length > 0 && h('div', { class: 'glyphs', style: `font-family:${name}` }, ...chars.slice(0, 1500).map((c) => h('span', { title: 'U+' + c.toString(16).toUpperCase().padStart(4, '0') }, String.fromCodePoint(c)))))
  const s = surface(frame, h('div', { class: 'desk plainly', tabindex: '0' }, page), chars.length ? `Font, ${chars.length} characters` : 'Font', (z) => page.style.setProperty('zoom', String(z))); s.close = () => { document.fonts.delete(f) }; return s
}

window.VeinPart.view = async (name, b, frame: Frame): Promise<Surface> => {
  const e = extOf(name), at = (...x: number[]) => x.every((y, i) => b[i] === y), count = (d: HTMLElement) => `${[...d.querySelectorAll('p,h1,h2,h3,h4,h5,h6')].reduce((n, e) => n + (e.textContent ?? '').split(/\s+/).filter((w) => /[\p{L}\p{N}]/u.test(w)).length, 0)} words`, old = at(0xd0, 0xcf, 0x11, 0xe0), write = (d: HTMLElement) => paper(frame, d, count(d))
  if (at(0x7b, 0x5c, 0x72, 0x74)) return write(rtf(b))
  switch (e) {
    case 'doc': case 'dot': { if (old) return write(doc(b)); const s = new TextDecoder().decode(b.subarray(0, 2000)); if (/<html|<body|mime-version/i.test(s)) return paper(frame, letter({ ...(/mime-version/i.test(s) ? eml(b) : { html: new TextDecoder().decode(b), text: '', files: [], from: '', to: '', cc: '', date: '' }), subject: name.replace(/^.*[\\/]/, '') }), 'Page'); throw new Error('This is not a Word file, or it is damaged.') }
    case 'rtf': throw new Error('This is not a Rich Text file, or it is damaged.')
    case 'odt': case 'ott': return write(odt(b))
    case 'odp': case 'otp': return deck(frame, odp(b), 'slide')
    case 'ppt': case 'pps': case 'pot': return deck(frame, ppt(b), 'slide')
    case 'vsdx': case 'vstx': return deck(frame, vsdx(b), 'page')
    case 'eml': return paper(frame, letter(eml(b)), 'E-mail')
    case 'msg': return paper(frame, letter(msg(b)), 'E-mail')
    case 'ttf': case 'otf': case 'woff': case 'woff2': return font(frame, b)
    case 'svg': return picture(frame, [{ src: url(b, 'image/svg+xml') }], 'Drawing', svgSize(b))
    case 'avif': return picture(frame, [{ src: url(b, 'image/avif') }], 'Picture')
    case 'ico': case 'cur': return picture(frame, ico(b), 'Icon')
    case 'exr': return picture(frame, [{ src: exr(b) }], 'Picture')
    case 'jxl': return picture(frame, [{ src: await jxl(b) }], 'Picture')
  }
  throw new Error('This kind of file cannot be shown in Vein yet.')
}
window.VeinTables = toXlsx
