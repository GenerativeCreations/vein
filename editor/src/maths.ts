/** Formulas of Word files, as the kind browsers draw. */
import { att, kid, kids } from './ooxml'

const M = 'http://www.w3.org/1998/Math/MathML'
const m = (name: string, at: Record<string, string>, ...sub: (Element | string)[]): Element => { const e = document.createElementNS(M, name); for (const [k, v] of Object.entries(at)) if (v) e.setAttribute(k, v); e.append(...sub); return e }
const val = (e: Element | null, name: string) => { const k = kid(e, name); return k ? att(k, 'val') ?? '' : null }
const on = (e: Element | null, name: string) => { const v = val(e, name); return v !== null && !/^(0|off|false)$/.test(v) }
const row = (e: Element | null): Element => { const all = kids(e).flatMap(one); return all.length === 1 ? all[0] : m('mrow', {}, ...all) }
const OP = /^[+\-−=<>≤≥≠±×÷·∙∗*/|,;:!()[\]{}∈∉⊂⊆∪∩→←↔⇒⇔∀∃∧∨≈≡∼∝∑∏∫∂∇∣∥⟨⟩…⋯∘]$/
const VAR: Record<string, string> = { script: 'script', fraktur: 'fraktur', 'double-struck': 'double-struck', 'sans-serif': 'sans-serif', monospace: 'monospace' }
const SHIFT: Record<string, [number, number]> = { 'double-struck': [0x1d538, 0x1d552], script: [0x1d49c, 0x1d4b6], fraktur: [0x1d504, 0x1d51e], monospace: [0x1d670, 0x1d68a], 'sans-serif': [0x1d5a0, 0x1d5ba] }
const HOLES: Record<string, string> = { '𝔺': 'ℂ', '𝔿': 'ℍ', '𝕅': 'ℕ', '𝕇': 'ℙ', '𝕈': 'ℚ', '𝕉': 'ℝ', '𝕑': 'ℤ', '𝒝': 'ℬ', '𝒠': 'ℰ', '𝒡': 'ℱ', '𝒣': 'ℋ', '𝒤': 'ℐ', '𝒧': 'ℒ', '𝒨': 'ℳ', '𝒭': 'ℛ', '𝔆': 'ℭ', '𝔋': 'ℌ', '𝔌': 'ℑ', '𝔕': 'ℜ', '𝔝': 'ℨ' }
function letters(e: Element): Element[] {
  const p = kid(e, 'rPr'), sty = val(p, 'sty'), scr = VAR[val(p, 'scr') ?? ''], text = kids(e).filter((k) => k.localName === 't').map((k) => k.textContent).join('')
  if (on(p, 'nor')) return [m('mtext', {}, text)]
  const up = sty === 'p' || sty === 'b', bold = sty === 'b' || sty === 'bi' ? 'font-weight:bold' : ''
  return (text.match(/\d+(?:[.,]\d+)*|\s+|[a-zA-Z]+|./gsu) ?? []).flatMap((s): Element[] => {
    if (/^\d/.test(s)) return [m('mn', { style: bold }, s)]
    if (/^\s/.test(s)) return [m('mspace', { width: `${s.length * 0.25}em` })]
    if (OP.test(s)) return [m('mo', { style: bold }, s === '-' ? '−' : s)]
    if (/^[a-z]/i.test(s)) {
      if (up && !scr) return [m('mi', { mathvariant: 'normal', style: bold }, s)]
      return [...s].map((c) => { const k = c.charCodeAt(0), t = SHIFT[scr]; if (t) { const g = String.fromCodePoint(k < 97 ? t[0] + k - 65 : t[1] + k - 97); return m('mi', {}, HOLES[g] ?? g) } return m('mi', { style: bold }, c) })
    }
    return [m(/\p{L}/u.test(s) ? 'mi' : 'mo', { style: bold }, s)]
  })
}
const under = (base: Element, low: Element | null, high: Element | null, beside: boolean) => (low && high ? m(beside ? 'msubsup' : 'munderover', {}, base, low, high) : low ? m(beside ? 'msub' : 'munder', {}, base, low) : high ? m(beside ? 'msup' : 'mover', {}, base, high) : base)
function one(e: Element): Element[] {
  const p = kid(e, e.localName + 'Pr'), k = (n: string) => row(kid(e, n))
  switch (e.localName) {
    case 'r': return letters(e)
    case 'f': { const t = val(p, 'type'); return [t === 'lin' || t === 'skw' ? m('mrow', {}, k('num'), m('mo', {}, '/'), k('den')) : m('mfrac', t === 'noBar' ? { linethickness: '0' } : {}, k('num'), k('den'))] }
    case 'sSup': return [m('msup', {}, k('e'), k('sup'))]
    case 'sSub': return [m('msub', {}, k('e'), k('sub'))]
    case 'sSubSup': return [m('msubsup', {}, k('e'), k('sub'), k('sup'))]
    case 'sPre': return [m('mmultiscripts', {}, k('e'), m('mprescripts', {}), k('sub'), k('sup'))]
    case 'rad': return [on(p, 'degHide') || !kids(kid(e, 'deg')).length ? m('msqrt', {}, k('e')) : m('mroot', {}, k('e'), k('deg'))]
    case 'nary': {
      const c = val(p, 'chr') || '∫', lim = val(p, 'limLoc') ?? (/[∫∬∭∮∯∰]/.test(c) ? 'subSup' : 'undOvr'), low = on(p, 'subHide') ? null : k('sub'), high = on(p, 'supHide') ? null : k('sup')
      return [under(m('mo', { largeop: 'true', movablelimits: 'false' }, c), low, high, lim === 'subSup'), k('e')]
    }
    case 'd': {
      const a = val(p, 'begChr') ?? '(', z = val(p, 'endChr') ?? ')', s = val(p, 'sepChr') ?? '|', all = kids(e).filter((q) => q.localName === 'e'), out: Element[] = []
      if (a) out.push(m('mo', { stretchy: 'true', fence: 'true' }, a)); all.forEach((q, i) => { if (i && s) out.push(m('mo', { stretchy: 'true', separator: 'true' }, s)); out.push(row(q)) }); if (z) out.push(m('mo', { stretchy: 'true', fence: 'true' }, z))
      return [m('mrow', {}, ...out)]
    }
    case 'func': return [m('mrow', {}, k('fName'), m('mo', {}, '\u2061'), m('mspace', { width: '.17em' }), k('e'))]
    case 'limLow': return [m('munder', {}, k('e'), k('lim'))]
    case 'limUpp': return [m('mover', {}, k('e'), k('lim'))]
    case 'acc': return [m('mover', { accent: 'true' }, k('e'), m('mo', { stretchy: 'false' }, { '\u0302': '^', '\u0303': '~', '\u0304': '¯', '\u0305': '¯', '\u0307': '˙', '\u0308': '¨', '\u030c': 'ˇ', '\u0301': '´', '\u0300': '`', '\u20d7': '→', '\u20d6': '←' }[val(p, 'chr') ?? '\u0302'] ?? val(p, 'chr')!))]
    case 'bar': return [val(p, 'pos') === 'top' ? m('mover', {}, k('e'), m('mo', { stretchy: 'true' }, '‾')) : m('munder', {}, k('e'), m('mo', { stretchy: 'true' }, '_'))]
    case 'groupChr': { const c = m('mo', { stretchy: 'true' }, val(p, 'chr') || '⏟'); return [val(p, 'pos') === 'top' ? m('mover', {}, k('e'), c) : m('munder', {}, k('e'), c)] }
    case 'eqArr': return [m('mtable', { style: 'text-align:left' }, ...kids(e).filter((q) => q.localName === 'e').map((q) => m('mtr', {}, m('mtd', {}, row(q)))))]
    case 'm': return [m('mtable', {}, ...kids(e).filter((q) => q.localName === 'mr').map((r) => m('mtr', {}, ...kids(r).map((q) => m('mtd', {}, row(q))))))]
    case 'box': case 'phant': return [k('e')]
    case 'borderBox': return [m('mrow', { style: 'border:1px solid;padding:2px' }, k('e'))]
    case 'oMath': return [row(e)]
    case 'ins': case 'del': case 'hyperlink': case 'smartTag': return kids(e).flatMap(one)
    default: return /Pr$/.test(e.localName) ? [] : kids(e).flatMap(one)
  }
}
/** An oMath or an oMathPara. */
export function formula(e: Element): Element {
  const all = e.localName === 'oMathPara' ? kids(e).filter((k) => k.localName === 'oMath') : [e]
  return m('math', all.length > 1 || e.localName === 'oMathPara' ? { display: 'block' } : {}, ...(all.length > 1 ? [m('mtable', {}, ...all.map((k) => m('mtr', {}, m('mtd', {}, row(k)))))] : [row(all[0])]))
}
