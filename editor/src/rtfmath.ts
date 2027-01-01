/** Formulas in Rich Text are those of Word, with groups in place of elements. */
import { esc } from './odf'
import { kids } from './ooxml'
import { groups, nameOf, plain, starred, write, type Group } from './rtftok'

const M = 'http://schemas.openxmlformats.org/officeDocument/2006/math'
const NAMES = new Set('acc accPr bar barPr box boxPr borderBox borderBoxPr d dPr e eqArr eqArrPr f fPr num den func funcPr fName groupChr groupChrPr limLow limLowPr limUpp limUppPr lim m mPr mcs mc mcPr mr nary naryPr phant phantPr rad radPr deg sPre sPrePr sSub sSubPr sSubSup sSubSupPr sSup sSupPr sub sup oMath oMathPara oMathParaPr r'.split(' '))
const SCR = ['roman', 'script', 'fraktur', 'double-struck', 'sans-serif', 'monospace'], STY = ['p', 'b', 'i', 'bi']
export function mathIn(g: Group, page: string, mark: number): string {
  const find = (q: Group): Group | null => { if (/^moMath(Para)?$/.test(nameOf(q))) return q; for (const c of groups(q)) { const r = find(c); if (r) return r } return null }, top = find(g); if (!top) return ''
  const go = (q: Group): string => {
    const name = nameOf(q).replace(/^m/, ''); if (/^(ctrlPr|mathPict|mathPr)$/.test(name)) return ''
    if (name === 'r') { let pr = ''; for (const e of q.l) if (e.k === 'w') { if (e.w === 'mnor' && e.n !== 0) pr += '<m:nor/>'; else if (e.w === 'mscr' && e.n) pr += `<m:scr m:val="${SCR[e.n] ?? 'roman'}"/>`; else if (e.w === 'msty' && e.n !== null && e.n !== 2) pr += `<m:sty m:val="${STY[e.n] ?? 'i'}"/>` } return `<m:r>${pr ? `<m:rPr>${pr}</m:rPr>` : ''}<m:t xml:space="preserve">${esc(plain({ ...q, l: q.l.filter((e) => e.k !== 'g' || !starred(e)) }, page))}</m:t></m:r>` }
    if (NAMES.has(name) && (groups(q).length || !/Pr$/.test(name))) return `<m:${name}>${groups(q).map((c) => (nameOf(c).startsWith('m') ? go(c) : groups(c).map(go).join(''))).join('')}</m:${name}>`
    if (/^[a-z]\w*$/i.test(name) && nameOf(q).startsWith('m')) { const v = plain(q, page).trim(); return NAMES.has(name) ? '' : `<m:${name} m:val="${esc(v)}"/>` }
    return groups(q).map(go).join('')
  }
  const s = go(top); return s ? s.replace(/^<m:(oMath|oMathPara)>/, `<m:$1 xmlns:m="${M}" xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main" w:odf="${mark}">`) : ''
}
export function mathOut(e: Element): string {
  const go = (q: Element): string => {
    const n = q.localName, v = q.getAttributeNS(M, 'val'); if (n === 'ctrlPr' || q.namespaceURI !== M) return ''
    if (n === 'r') { const p = kids(q).find((c) => c.localName === 'rPr' && c.namespaceURI === M), of = (k: string) => kids(p).find((c) => c.localName === k), sc = of('scr')?.getAttributeNS(M, 'val'), st = of('sty')?.getAttributeNS(M, 'val'); return `{\\mr${of('nor') ? '\\mnor' : ''}\\mscr${Math.max(0, SCR.indexOf(sc ?? 'roman'))}\\msty${Math.max(0, st ? STY.indexOf(st) : 2)} ${write(kids(q).filter((c) => c.localName === 't').map((c) => c.textContent).join(''))}}` }
    if (!kids(q).length) return v === null && !/Pr$/.test(n) ? (/^(e|num|den|sub|sup|deg|lim|fName)$/.test(n) ? `{\\m${n}}` : `{\\m${n} on}`) : v === null ? '' : `{\\m${n} ${write(v)}}`
    return `{\\m${n}${kids(q).map(go).join('')}}`
  }
  const para = e.localName === 'oMathPara', body = para ? kids(e).map((c) => (c.localName === 'oMath' ? '{\\*\\moMath' + kids(c).map(go).join('') + '}' : go(c))).join('') : '{\\*\\moMath' + kids(e).map(go).join('') + '}'
  return `{\\mmath${para ? `{\\*\\moMathPara${body}}` : body}}`
}
