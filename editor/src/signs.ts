/** Letters of fonts that hold signs (Wingdings and its like), as signs of their own, because few computers have those fonts. */
const pairs = (s: string) => new Map(s.trim().split(/\s+/).map((x) => [parseInt(x.slice(0, 2), 16), x.slice(2)] as [number, string]))
const WINGS = pairs('21✎ 22✂ 23✁ 28☎ 29✆ 2A✉ 36⌛ 37⌨ 3E✇ 3F✍ 41✌ 45☜ 46☞ 47☝ 48☟ 4A☺ 4C☹ 4E☠ 51✈ 52☼ 54❄ 58✠ 59✡ 5A☪ 5B☯ 6C● 6D❍ 6E■ 6F□ 70□ 71❑ 72❒ 73◆ 74◆ 75◆ 76❖ 77◆ 78☒ 7A⌘ 7B❀ 7C✿ 80⓪ 8B⓿ 9E· 9F• A0▪ A1○ A2○ A3◉ A4◉ A5◎ A7▪ A8◻ AA✦ AB★ AC✶ AD✴ AE✹ AF✵ D8➢ DF← E0→ E1↑ E2↓ E3↖ E4↗ E5↙ E6↘ E8➔ EF⇦ F0⇨ F1⇧ F2⇩ F3⇔ F4⇳ FB✗ FC✓ FD☒ FE☑')
const WEBS = pairs('33◀ 34▶ 35▲ 36▼ 59♥ 61✓ 63□ 67■ 6E● 72✗ 3D● 7C|'), SORTS = pairs('25☎ 2A☛ 2B☞ 48★ 6C● 6E■ 73▲ 74▼ 75◆ 77◗ A8♣ A9♦ AA♥ AB♠ D5→ D6↔ D7↕')
const SYMBOL = pairs('22∀ 24∃ 2A∗ 2D− 40≅ A3≤ A5∞ A7♣ A8♦ A9♥ AA♠ AB↔ AC← AD↑ AE→ AF↓ B0° B1± B3≥ B4× B7• B8÷ B9≠ BB≈ BC… D0∠ D1∇ D7⋅ D8¬ DB⇔ DC⇐ DD⇑ DE⇒ DF⇓ E0◊ A2′ B2″ B5∝ B6∂ BA≡ CE∈ CF∉ D5∏ D6√ D9∧ DA∨ E5∑ F2∫')
const GREEK = 'ΑΒΧΔΕΦΓΗΙϑΚΛΜΝΟΠΘΡΣΤΥςΩΞΨΖ[∴]⊥_‾αβχδεφγηιϕκλμνοπθρστυϖωξψζ{|}∼'
const AS: Record<string, string> = { '•': '9F', '→': '', '–': '96', '—': '97', '…': '85', '‘': '91', '’': '92', '“': '93', '”': '94', '€': '80' }
/** Whether a font holds signs in the place of letters. */
export const signs = (font: string) => /wingding|webding|monotype sorts|dingbat|^symbol$/i.test(font)
/** The sign that `c` is in `font`, or `c` itself when the font holds letters. */
export function signOf(font: string, c: string): string {
  if (!signs(font) || [...c].length !== 1) return c
  let k = c.codePointAt(0)!; if (k >= 0xf000 && k < 0xf100) k -= 0xf000; else if (k > 255) { const was = AS[c]; if (!was) return c; k = parseInt(was, 16) }
  if (/sorts|dingbat/i.test(font)) return SORTS.get(k) ?? (k > 0x20 && k < 0x7f ? String.fromCharCode(0x2700 + k - 0x20) : k >= 0xac && k <= 0xb5 ? String.fromCharCode(0x2460 + k - 0xac) : k > 0xa0 && k < 0xff ? String.fromCharCode(0x2700 + k - 0x40) : '•')
  if (/^symbol$/i.test(font)) return SYMBOL.get(k) ?? (k > 64 && k < 127 ? GREEK[k - 65] : k < 127 ? String.fromCharCode(k) : c)
  if (/webding/i.test(font)) return WEBS.get(k) ?? '•'
  return WINGS.get(k) ?? (k > 0x80 && k < 0x8b ? String.fromCharCode(0x2460 + k - 0x81) : k > 0x8b && k < 0x96 ? String.fromCharCode(0x2776 + k - 0x8c) : '•')
}
