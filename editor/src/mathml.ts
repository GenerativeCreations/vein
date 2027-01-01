/** Formulas of OpenDocument (MathML) as Word's. */
import { esc } from './odf'

const el = (e: Element) => [...e.children]
/** `mark`: the number of the piece in the file, for writing it back. */
export function mathIn(e: Element, mark: number): string {
  const top = e.localName === 'math' ? e : e.getElementsByTagNameNS('*', 'math')[0]
  if (!top) return ''
  const s = all(el(top))
  return s ? `<m:oMath xmlns:m="http://schemas.openxmlformats.org/officeDocument/2006/math" w:odf="${mark}">${s}</m:oMath>` : ''
}
const all = (l: Element[]): string => l.map(go).join('')
const run = (t: string, plain = false) => (t ? `<m:r>${plain ? '<m:rPr><m:sty m:val="p"/></m:rPr>' : ''}<m:t xml:space="preserve">${esc(t)}</m:t></m:r>` : '')
const BIG = /^[∑∏∫∬∭∮⋃⋂⋁⋀∐]$/
function go(e: Element): string {
  const k = el(e), a = (i: number, n: string) => `<m:${n}>${k[i] ? go(k[i]) : ''}</m:${n}>`, t = (e.textContent ?? '').trim()
  switch (e.localName) {
    case 'mi': return run(t, t.length > 1); case 'mn': return run(t, true); case 'mo': return run(t); case 'mtext': return run(e.textContent ?? '', true); case 'mspace': return run(' ')
    case 'mfrac': return `<m:f>${a(0, 'num')}${a(1, 'den')}</m:f>`
    case 'msqrt': return `<m:rad><m:radPr><m:degHide m:val="1"/></m:radPr><m:deg/><m:e>${all(k)}</m:e></m:rad>`
    case 'mroot': return `<m:rad>${a(1, 'deg')}${a(0, 'e')}</m:rad>`
    case 'msup': return `<m:sSup>${a(0, 'e')}${a(1, 'sup')}</m:sSup>`
    case 'msub': return `<m:sSub>${a(0, 'e')}${a(1, 'sub')}</m:sSub>`
    case 'msubsup': case 'munderover': { const b = (k[0]?.textContent ?? '').trim(); if (BIG.test(b)) return `<m:nary><m:naryPr><m:chr m:val="${b}"/><m:limLoc m:val="${e.localName === 'msubsup' ? 'subSup' : 'undOvr'}"/></m:naryPr>${a(1, 'sub')}${a(2, 'sup')}<m:e/></m:nary>`; return `<m:sSubSup>${a(0, 'e')}${a(1, 'sub')}${a(2, 'sup')}</m:sSubSup>` }
    case 'munder': { const b = (k[0]?.textContent ?? '').trim(); return BIG.test(b) ? `<m:nary><m:naryPr><m:chr m:val="${b}"/><m:limLoc m:val="undOvr"/><m:supHide m:val="1"/></m:naryPr>${a(1, 'sub')}<m:sup/><m:e/></m:nary>` : `<m:limLow>${a(0, 'e')}${a(1, 'lim')}</m:limLow>` }
    case 'mover': { const o = (k[1]?.textContent ?? '').trim(); return o.length === 1 && /[\u0300-\u036f¯^~˙¨ˇ→⃗‾ˉ]/.test(o) ? `<m:acc><m:accPr><m:chr m:val="${o}"/></m:accPr>${a(0, 'e')}</m:acc>` : `<m:limUpp>${a(0, 'e')}${a(1, 'lim')}</m:limUpp>` }
    case 'mfenced': return `<m:d><m:dPr><m:begChr m:val="${esc(e.getAttribute('open') ?? '(')}"/><m:endChr m:val="${esc(e.getAttribute('close') ?? ')')}"/></m:dPr>${k.map((c) => `<m:e>${go(c)}</m:e>`).join('')}</m:d>`
    case 'mtable': { const n = Math.max(1, ...k.map((r) => r.children.length)); return `<m:m><m:mPr><m:mcs><m:mc><m:mcPr><m:count m:val="${n}"/><m:mcJc m:val="center"/></m:mcPr></m:mc></m:mcs></m:mPr>${k.map((r) => `<m:mr>${el(r).map((c) => `<m:e>${all(el(c))}</m:e>`).join('')}</m:mr>`).join('')}</m:m>` }
    case 'annotation': case 'annotation-xml': case 'mphantom': return ''
    case 'semantics': return k[0] ? go(k[0]) : ''
    default: return k.length ? all(k) : run(t)
  }
}
