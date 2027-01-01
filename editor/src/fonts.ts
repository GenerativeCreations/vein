/** What to draw with when a file's font is not on this computer: one of the same kind, and of the same width where there is one. */
import { att, kid, kids } from './ooxml'
const SAME: Record<string, string> = { calibri: 'Carlito', 'calibri light': 'Carlito', aptos: 'Calibri, Carlito', 'aptos narrow': '"Arial Narrow", Calibri, Carlito', 'aptos display': 'Calibri, Carlito', cambria: 'Caladea', arial: '"Liberation Sans"', helvetica: 'Arial, "Liberation Sans"', 'times new roman': '"Liberation Serif"', times: '"Times New Roman", "Liberation Serif"', 'courier new': '"Liberation Mono"', verdana: '"DejaVu Sans"', tahoma: 'Verdana' }
export function fontsLike(name: string): string {
  const n = name.trim().toLowerCase(), own = SAME[n]
  const kind = /mono|consol|courier|menlo|typewriter|\bcode\b/.test(n) ? '"Courier New", monospace'
    : /times|serif(?!.*sans)|roman|georgia|garamond|cambria|book ?(man|antiqua)|palatino|century(?! gothic)|didot|baskerville|bodoni|caslon|minion|song|宋|mincho|明朝|ming|batang|바탕/.test(n) && !/sans/.test(n) ? '"Times New Roman", serif'
      : 'Arial, sans-serif'
  return (own ? ', ' + own : '') + ', ' + kind
}

/** The width of a digit in a workbook's plain font. */
export function digitOf(r: Element): number {
  const x = kids(kid(r, 'cellStyleXfs'))[0] ?? kids(kid(r, 'cellXfs'))[0], f = kids(kid(r, 'fonts'))[+(att(x ?? null, 'fontId') ?? 0)] ?? null, size = +(att(kid(f, 'sz'), 'val') ?? 11), name = att(kid(f, 'name'), 'val') ?? 'Calibri'
  const c = document.createElement('canvas').getContext('2d')!
  c.font = `${(size * 4) / 3}px "${name.replace(/["\\]/g, '')}"${fontsLike(name)}`
  return Math.max(4, Math.round(c.measureText('0').width)) || 7
}
/** A theme color made lighter or darker, as Excel does it. */
export function shade(c: string, t: number): string {
  let [r, g, b] = [0, 2, 4].map((i) => parseInt(c.slice(i, i + 2), 16) / 255)
  const hi = Math.max(r, g, b), lo = Math.min(r, g, b), d = hi - lo
  let l = (hi + lo) / 2
  const s = d ? d / (1 - Math.abs(2 * l - 1)) : 0, h = !d ? 0 : hi === r ? ((g - b) / d + 6) % 6 : hi === g ? (b - r) / d + 2 : (r - g) / d + 4
  l = t < 0 ? l * (1 + t) : l * (1 - t) + t
  const k = (1 - Math.abs(2 * l - 1)) * s, x = k * (1 - Math.abs((h % 2) - 1)), m = l - k / 2
  ;[r, g, b] = h < 1 ? [k, x, 0] : h < 2 ? [x, k, 0] : h < 3 ? [0, k, x] : h < 4 ? [0, x, k] : h < 5 ? [x, 0, k] : [k, 0, x]
  return [r, g, b].map((v) => Math.round((v + m) * 255).toString(16).padStart(2, '0')).join('')
}
