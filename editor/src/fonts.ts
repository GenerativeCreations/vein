/** What to draw with when a file's font is not on this computer: one of the same kind, and of the same width where there is one. */
const SAME: Record<string, string> = { calibri: 'Carlito', 'calibri light': 'Carlito', aptos: 'Calibri, Carlito', 'aptos narrow': '"Arial Narrow", Calibri, Carlito', 'aptos display': 'Calibri, Carlito', cambria: 'Caladea', arial: '"Liberation Sans"', helvetica: 'Arial, "Liberation Sans"', 'times new roman': '"Liberation Serif"', times: '"Times New Roman", "Liberation Serif"', 'courier new': '"Liberation Mono"', verdana: '"DejaVu Sans"', tahoma: 'Verdana' }
export function fontsLike(name: string): string {
  const n = name.trim().toLowerCase(), own = SAME[n]
  const kind = /mono|consol|courier|menlo|typewriter|\bcode\b/.test(n) ? '"Courier New", monospace'
    : /times|serif(?!.*sans)|roman|georgia|garamond|cambria|book ?(man|antiqua)|palatino|century(?! gothic)|didot|baskerville|bodoni|caslon|minion|song|宋|mincho|明朝|ming|batang|바탕/.test(n) && !/sans/.test(n) ? '"Times New Roman", serif'
      : 'Arial, sans-serif'
  return (own ? ', ' + own : '') + ', ' + kind
}
