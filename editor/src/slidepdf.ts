/** Slides as a PDF or a picture: each is drawn the way it is shown, and a PDF gets the words behind it to search. */
import { h, toBase64, utf8, type Bytes } from './kit'
import { drawSlide } from './slidedraw'
import type { Desk } from './slides'
import css from './look.css'

const asUrl = async (u: string) => { const b = await (await fetch(u)).blob(); return `data:${b.type};base64,${toBase64(new Uint8Array(await b.arrayBuffer()))}` }
/** One slide on a canvas, `k` times its size. */
export async function shot(D: Desk, path: string, k: number): Promise<{ canvas: HTMLCanvasElement; words: { t: string; x: number; y: number; w: number; h: number }[] }> {
  const { w, h: H } = D.deck.size, p = drawSlide(D.deck, path, { live: true }), hold = h('div', { style: `position:fixed;left:-99999px;top:0;width:${w}px;height:${H}px` }, p); document.body.append(hold)
  try {
    for (const v of p.querySelectorAll('video,audio')) v.remove()
    const words: { t: string; x: number; y: number; w: number; h: number }[] = [], o = p.getBoundingClientRect(), walk = document.createTreeWalker(p, NodeFilter.SHOW_TEXT)
    for (let n = walk.nextNode(); n; n = walk.nextNode()) for (const m of (n.textContent ?? '').matchAll(/\S+\s*/g)) { const r = document.createRange(); r.setStart(n, m.index); r.setEnd(n, m.index + m[0].trimEnd().length); const b = r.getClientRects()[0]; if (b?.width) words.push({ t: m[0].trimEnd(), x: b.left - o.left, y: b.top - o.top, w: b.width, h: b.height }) }
    // A picture of the page may only hold what is inside it, so every picture goes in as text.
    const seen = new Map<string, string>(), use = async (u: string) => { if (!seen.has(u)) seen.set(u, await asUrl(u)); return seen.get(u)! }
    for (const i of p.querySelectorAll('image')) { const u = i.getAttribute('href') ?? ''; if (u.startsWith('blob:')) i.setAttribute('href', await use(u)) }
    for (const e of p.querySelectorAll<HTMLElement>('[style*="blob:"]')) { let s = e.getAttribute('style')!; for (const u of s.match(/blob:[^"')\s&]+/g) ?? []) s = s.replaceAll(u, await use(u)); e.setAttribute('style', s) }
    const x = new XMLSerializer().serializeToString(p), svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${w * k}" height="${H * k}" viewBox="0 0 ${w} ${H}"><foreignObject width="${w}" height="${H}"><style xmlns="http://www.w3.org/1999/xhtml">${css.replace(/&/g, '&amp;').replace(/</g, '&lt;')}</style>${x}</foreignObject></svg>`
    const i = new Image(); i.src = 'data:image/svg+xml;base64,' + toBase64(utf8(svg)); await i.decode()
    const c = h('canvas', { width: Math.round(w * k), height: Math.round(H * k) }) as HTMLCanvasElement, g = c.getContext('2d')!; g.fillStyle = '#fff'; g.fillRect(0, 0, c.width, c.height); g.drawImage(i, 0, 0, c.width, c.height)
    return { canvas: c, words }
  } finally { hold.remove() }
}
const bytesOf = (c: HTMLCanvasElement, type: string, q?: number) => new Promise<Bytes>((ok, no) => { try { c.toBlob((b) => (b ? void b.arrayBuffer().then((a) => ok(new Uint8Array(a))) : no(new Error('This computer cannot turn slides into pictures.'))), type, q) } catch { no(new Error('This computer cannot turn slides into pictures.')) } })
export async function pdfOf(D: Desk, as: 'pdf' | 'png'): Promise<Bytes> {
  if (as === 'png') return bytesOf((await shot(D, D.at, Math.min(3, 1920 / D.deck.size.w * 1.5))).canvas, 'image/png')
  D.stop(); const { w, h: H } = D.deck.size, W = w * 0.75, HH = H * 0.75, out: Bytes[] = [], at: number[] = []; let len = 0
  const put = (b: Bytes | string) => { const x = typeof b === 'string' ? Uint8Array.from(b, (c) => c.charCodeAt(0) & 255) : b; out.push(x as Bytes); len += x.length }, obj = (n: number, body: string, data?: Bytes) => { at[n] = len; put(`${n} 0 obj\n${body}`); if (data) { put('\nstream\n'); put(data); put('\nendstream') } put('\nendobj\n') }
  const pages = D.deck.now.slides.filter((s) => !D.deck.hidden(s.path)); put('%PDF-1.4\n%\xe2\xe3\xcf\xd3\n')
  obj(1, '<</Type/Catalog/Pages 2 0 R>>'); obj(2, `<</Type/Pages/Count ${pages.length}/Kids[${pages.map((_, i) => `${4 + i * 3} 0 R`).join(' ')}]>>`); obj(3, '<</Type/Font/Subtype/Type1/BaseFont/Helvetica/Encoding/WinAnsiEncoding>>')
  for (const [i, s] of pages.entries()) {
    const { canvas, words } = await shot(D, s.path, Math.min(3, 2400 / w)), j = await bytesOf(canvas, 'image/jpeg', 0.92), n = 4 + i * 3, f = (v: number) => v.toFixed(2)
    // The words stand invisibly over the picture, so the PDF can be searched and copied from.
    const t = words.map((q) => { const s1 = q.t.replace(/[^\x20-\x7e\xa0-\xff]/g, '?').replace(/[\\()]/g, '\\$&'), z = q.h * 0.75 * 0.8, wide = q.t.length * z * 0.5; return `BT /F ${f(z)} Tf 3 Tr ${f((q.w * 0.75 * 100) / (wide || 1))} Tz ${f(q.x * 0.75)} ${f(HH - (q.y + q.h * 0.8) * 0.75)} Td (${s1} ) Tj ET` }).join('\n'), c = Uint8Array.from(`q ${f(W)} 0 0 ${f(HH)} 0 0 cm /I Do Q\n${t}`, (q) => q.charCodeAt(0) & 255) as Bytes
    obj(n, `<</Type/Page/Parent 2 0 R/MediaBox[0 0 ${f(W)} ${f(HH)}]/Contents ${n + 1} 0 R/Resources<</Font<</F 3 0 R>>/XObject<</I ${n + 2} 0 R>>>>>>`); obj(n + 1, `<</Length ${c.length}>>`, c); obj(n + 2, `<</Type/XObject/Subtype/Image/Width ${canvas.width}/Height ${canvas.height}/ColorSpace/DeviceRGB/BitsPerComponent 8/Filter/DCTDecode/Length ${j.length}>>`, j)
  }
  const start = len, count = 4 + pages.length * 3; put(`xref\n0 ${count}\n0000000000 65535 f \n${Array.from({ length: count - 1 }, (_, i) => String(at[i + 1]).padStart(10, '0') + ' 00000 n \n').join('')}trailer\n<</Size ${count}/Root 1 0 R>>\nstartxref\n${start}\n%%EOF\n`)
  const all = new Uint8Array(len); let p = 0; for (const b of out) { all.set(b, p); p += b.length } return all as Bytes
}
