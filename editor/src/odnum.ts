/** How numbers are written: the styles OpenDocument builds them from, as Excel's patterns, and back. */
import { kids } from './ooxml'
import { esc, get } from './odf'

const INK: [string, string][] = [['#000000', 'Black'], ['#0000ff', 'Blue'], ['#00ff00', 'Green'], ['#00ffff', 'Cyan'], ['#ff0000', 'Red'], ['#ff00ff', 'Magenta'], ['#ffff00', 'Yellow'], ['#ffffff', 'White']]
const LANDS: Record<string, string> = { 'en-US': '409', 'en-GB': '809', 'en-AU': 'C09', 'en-CA': '1009', 'en-IE': '1809', 'en-NZ': '1409', 'en-ZA': '1C09', 'en-IN': '4009', 'de-DE': '407', 'de-AT': 'C07', 'de-CH': '807', 'fr-FR': '40C', 'fr-BE': '80C', 'fr-CA': 'C0C', 'fr-CH': '100C', 'it-IT': '410', 'es-ES': '40A', 'es-MX': '80A', 'es-AR': '2C0A', 'pt-PT': '816', 'pt-BR': '416', 'nl-NL': '413', 'nl-BE': '813', 'sv-SE': '41D', 'da-DK': '406', 'nb-NO': '414', 'nn-NO': '814', 'fi-FI': '40B', 'pl-PL': '415', 'cs-CZ': '405', 'sk-SK': '41B', 'hu-HU': '40E', 'ro-RO': '418', 'bg-BG': '402', 'el-GR': '408', 'tr-TR': '41F', 'ru-RU': '419', 'uk-UA': '422', 'he-IL': '40D', 'ar-SA': '401', 'ja-JP': '411', 'ko-KR': '412', 'zh-CN': '804', 'zh-TW': '404', 'zh-HK': 'C04', 'th-TH': '41E', 'vi-VN': '42A', 'id-ID': '421', 'hi-IN': '439' }
const LAND = Object.fromEntries(Object.entries(LANDS).map(([a, b]) => [b, a]))
const landOf = (e: Element) => { const l = get(e, 'number:language'), c = get(e, 'number:country'); return l ? LANDS[l + (c ? '-' + c : '')] ?? '' : '' }

export type Sort = 'number' | 'percentage' | 'currency' | 'date' | 'time' | 'text' | 'boolean'
export const sortOf = (e: Element | null | undefined): Sort => { const n = e?.localName.replace('-style', '') ?? 'number'; return (/^(percentage|currency|date|time|text|boolean)$/.test(n) ? n : 'number') as Sort }

/** One data style as a pattern such as `#,##0.00;[Red]-#,##0.00`. Nothing for the plain one. */
export function patternIn(e: Element, find: (name: string) => Element | undefined): string {
  const maps = kids(e).filter((m) => m.nodeName === 'style:map').map((m) => ({ c: get(m, 'style:condition').replace(/^value\(\)/, '').replace(/\s/g, ''), e: find(get(m, 'style:apply-style-name')) })).filter((m) => m.e && m.e !== e).slice(0, 3), own = section(e)
  if (!maps.length) return own
  const usual = maps.length === 1 ? ['>=0'] : maps.length === 2 ? ['>0', '<0'] : ['>0', '<0', '=0'], plain = maps.every((m, i) => m.c === usual[i])
  return [...maps.map((m) => (plain ? '' : `[${m.c.replace('!=', '<>')}]`) + (section(m.e!) || 'General')), own || 'General'].join(';')
}
const QUIET = /^[-+/():!^&'~{}<>=$ ,.]$/
const said = (t: string, day = false) => { let o = '', q = ''; const end = () => { if (q) o += `"${q}"`; q = '' }; for (const c of t) if (c === '"') { end(); o += '\\"' } else if (QUIET.test(c) && (day || !/[,.]/.test(c)) && !q) o += c; else q += c; end(); return o }
function section(e: Element): string {
  const sort = sortOf(e), day = sort === 'date' || sort === 'time', over = get(e, 'number:truncate-on-overflow') === 'false'
  let o = '', first = true, any = false, hours = false
  if (sort === 'boolean') return ''
  const two = (k: Element, a: string) => { const t = get(k, 'number:style') === 'long' ? a + a : a; if (over && first && /[hms]/.test(a)) { first = false; return `[${t}]` } return t }
  for (const k of kids(e)) switch (k.localName) {
    case 'text-properties': { const c = INK.find(([h]) => h === get(k, 'fo:color').toLowerCase()); if (c) o += `[${c[1]}]`; break }
    case 'text': { const t = k.textContent ?? '', b = get(k, 'loext:blank-width-char') || get(k, 'number:blank-width-char'); if (b && /^ *$/.test(t)) { o += '_' + b[0]; break } o += sort === 'percentage' ? t.split('%').map((x) => said(x)).join('%') : said(t, day); break }
    case 'fill-character': o += '*' + (k.textContent || ' '); break
    case 'currency-symbol': { const s = k.textContent ?? '', l = landOf(k); o += s === '$' && !l ? '$' : `[$${s}${l ? '-' + l : ''}]`; break }
    case 'text-content': o += '@'; any = true; break
    case 'boolean': break
    case 'day': o += two(k, 'd'); any = true; break
    case 'month': { const l = get(k, 'number:style') === 'long'; o += get(k, 'number:textual') === 'true' ? (l ? 'mmmm' : 'mmm') : l ? 'mm' : 'm'; any = true; break }
    case 'year': o += get(k, 'number:style') === 'long' ? 'yyyy' : 'yy'; any = true; break
    case 'day-of-week': o += get(k, 'number:style') === 'long' ? 'dddd' : 'ddd'; any = true; break
    case 'era': o += 'g'; break
    case 'quarter': o += '"Q"'; break
    case 'hours': o += two(k, 'h'); any = hours = true; break
    case 'minutes': o += two(k, 'm'); any = true; break
    case 'seconds': { o += two(k, 's'); const d = +get(k, 'number:decimal-places') || 0; if (d) o += '.' + '0'.repeat(d); any = true; break }
    case 'am-pm': o += 'AM/PM'; break
    case 'number': case 'scientific-number': case 'fraction': { any = true; o += digits(k); break }
  }
  void hours
  if (day && landOf(e) && /mmm|ddd/.test(o)) o = `[$-${landOf(e)}]` + o
  return any || o ? o : ''
}
function digits(k: Element): string {
  const n = (a: string) => +(get(k, a) || 0), least = n('number:min-integer-digits'), group = get(k, 'number:grouping') === 'true'
  if (k.localName === 'number' && !k.hasAttribute('number:decimal-places') && !group && least < 2 && !kids(k).length) return 'General'
  let whole = '0'.repeat(least); if (group) { whole = whole.padStart(4, '#'); whole = whole.replace(/\B(?=(.{3})+$)/g, ',') } else if (!whole) whole = '#'
  if (k.localName === 'fraction') { const d = get(k, 'number:denominator-value'), a = Math.max(1, n('number:min-numerator-digits')), b = Math.max(1, n('number:min-denominator-digits'), (get(k, 'number:max-denominator-value') || '').length); return (k.hasAttribute('number:min-integer-digits') ? (least ? '0' : '#') + ' ' : '') + '?'.repeat(a) + '/' + (d || '?'.repeat(b)) }
  // Words between the digits, as in phone numbers.
  const inner = kids(k).filter((x) => x.localName === 'embedded-text').map((x) => ({ at: +get(x, 'number:position'), t: x.textContent ?? '' })).sort((a, b) => a.at - b.at)
  for (const { at, t } of inner) { let c = 0, i = whole.length; while (i > 0 && c < at) if (/[0#]/.test(whole[--i])) c++; whole = whole.slice(0, i) + said(t) + whole.slice(i) }
  const dec = n('number:decimal-places'), some = k.getAttribute('number:min-decimal-places') ?? k.getAttribute('loext:min-decimal-places'), fix = Math.min(dec, some === null ? (k.getAttribute('number:decimal-replacement') === '' ? 0 : dec) : +some), by = n('number:display-factor'), thousands = by > 1 ? ','.repeat(Math.round(Math.log10(by) / 3)) : ''
  let o = whole + (dec ? '.' + '0'.repeat(fix) + '#'.repeat(dec - fix) : '') + thousands
  if (k.localName === 'scientific-number') o += 'E' + (get(k, 'number:forced-exponent-sign') === 'false' ? '-' : '+') + '0'.repeat(Math.max(1, n('number:min-exponent-digits')))
  return o
}

// ---- back

function cut(p: string): string[] { const o = ['']; for (let i = 0; i < p.length; i++) { const c = p[i]; if (c === ';') { o.push(''); continue } if (c === '"') { const e = p.indexOf('"', i + 1); const t = p.slice(i, e < 0 ? p.length : e + 1); o[o.length - 1] += t; i += t.length - 1; continue } if (c === '\\' || c === '_' || c === '*') { o[o.length - 1] += c + (p[++i] ?? ''); continue } o[o.length - 1] += c } return o.slice(0, 4) }
/** What a pattern writes: a date, a share, an amount of money. */
export function sortFor(p: string): Sort {
  const s = cut(p)[0].replace(/"[^"]*"|\\.|_.|\*./g, '').replace(/\[(?!h|m|s)[^\]]*\]/gi, (x) => (/^\[\$[^-\]]/.test(x) ? '¤' : ''))
  if (/^General$/i.test(s.trim())) return 'number'
  if (/[yd]|m{3}|^m+$/i.test(s.replace(/AM\/PM|General/gi, ''))) return 'date'
  if (/[hs]|\[m/i.test(s.replace(/General/gi, ''))) return 'time'
  return s.includes('%') ? 'percentage' : s.includes('@') && !/[0#?]/.test(s) ? 'text' : s.includes('¤') || /^[($\s-]*\$/.test(s) ? 'currency' : 'number'
}
const tag = (n: string, a: Record<string, string | number | undefined> = {}, t?: string) => `<number:${n}${Object.entries(a).filter(([, v]) => v !== undefined).map(([k, v]) => ` ${k}="${esc(String(v))}"`).join('')}${t === undefined ? '/>' : `>${esc(t)}</number:${n}>`}`
/** The styles for a pattern as XML: the ones for its parts first, its own last. */
export function patternOut(p: string, name: string): string[] {
  const parts = cut(p).map((s) => { let c = ''; const t = s.replace(/^((?:\[[^\]]*\])*)/, (x) => x.replace(/\[((?:<=|>=|<>|<|>|=)\s*-?[\d.]+)\]/, (_, q) => { c = q.replace(/\s/g, ''); return '' })); return { c, t } })
  const last = parts.length - 1, usual = last === 1 ? ['>=0'] : last === 2 ? ['>0', '<0'] : ['>0', '<0', '=0'], out: string[] = [], maps: string[] = []
  parts.forEach(({ c, t }, i) => { if (i === last) return; const n = `${name}P${i}`; out.push(one(t, n, '', true)); maps.push(`<style:map style:condition="value()${esc((c || usual[i]).replace('<>', '!='))}" style:apply-style-name="${n}"/>`) })
  // A last part that lets text through, as in accounting, belongs to a style for text.
  out.push(one(parts[last].t, name, maps.join(''), false, last === 3 ? 'text' : undefined)); return out
}
function one(p: string, name: string, maps: string, part: boolean, as?: Sort): string {
  const sort = as ?? sortFor(p), day = sort === 'date' || sort === 'time'
  let o = '', text = '', ink = '', land = '', over = false
  const end = () => { if (text) o += tag('text', {}, text); text = '' }
  const T: RegExpExecArray[] = [...p.matchAll(/"([^"]*)"?|\\(.)|_(.)|\*(.)|\[([^\]]*)\]|General|AM\/PM|A\/P|y+|d+|h+|s+(?:\.0+)?|m+|[#0?][#0?,]*(?:\.[#0?]*)?(?:E[+-][0#?]+)?(?:,+)?(?:\s*\/\s*[#?0-9]+)?|\.[#0?]+|@|./gi)] as never
  let clock = ''
  for (let i = 0; i < T.length; i++) {
    const m = T[i], t = m[0], low = t.toLowerCase()
    if (m[1] !== undefined) { text += m[1]; continue }
    if (m[2] !== undefined) { text += m[2]; continue }
    if (m[3] !== undefined) { end(); o += `<number:text loext:blank-width-char="${esc(m[3])}"> </number:text>`; continue }
    if (m[4] !== undefined) { end(); o += tag('fill-character', {}, m[4]); continue }
    if (m[5] !== undefined) {
      const b = m[5], c = INK.find(([, n]) => n.toLowerCase() === b.toLowerCase()), cur = /^\$([^-]*)(?:-([0-9A-F]+))?$/i.exec(b)
      if (c) ink = `<style:text-properties fo:color="${c[0]}"/>`
      else if (cur) { const l = LAND[(cur[2] ?? '').toUpperCase().replace(/^0+/, '')]; if (cur[1]) { end(); const [x, y] = (l ?? '').split('-'); o += tag('currency-symbol', { 'number:language': x || undefined, 'number:country': y }, cur[1]) } else if (l) land = ` number:language="${l.split('-')[0]}" number:country="${l.split('-')[1] ?? ''}"` }
      else if (/^(h+|m+|s+)$/i.test(b)) { end(); over = true; o += tag({ h: 'hours', m: 'minutes', s: 'seconds' }[b[0].toLowerCase()]!, b.length > 1 ? { 'number:style': 'long' } : {}); clock = b[0].toLowerCase() }
      continue
    }
    if (day && /^[ydhsm]/.test(low) || low === 'am/pm' || low === 'a/p') {
      end(); const long = (n: number) => (low.length >= n ? { 'number:style': 'long' } : {})
      if (low[0] === 'y') o += tag('year', long(3)); else if (low[0] === 'a') o += tag('am-pm')
      else if (low[0] === 'd') o += low.length > 2 ? tag('day-of-week', long(4)) : tag('day', long(2))
      else if (low[0] === 'h') { o += tag('hours', long(2)); clock = 'h' }
      else if (low[0] === 's') { const d = low.split('.')[1]?.length; o += tag('seconds', { ...(low.startsWith('ss') ? { 'number:style': 'long' } : {}), 'number:decimal-places': d }); clock = 's' }
      // The letter m stands for minutes beside hours or seconds, else for months.
      else { const next = T.slice(i + 1).find((x) => /^[ydhsm]/i.test(x[0]) || (x[5] !== undefined && /^[hms]+$/i.test(x[5])))?.[0].toLowerCase(); if (low.length < 3 && (clock === 'h' || next?.replace('[', '')[0] === 's')) { o += tag('minutes', long(2)); clock = 'm' } else o += tag('month', { ...(low.length === 4 || low.length === 2 ? { 'number:style': 'long' } : {}), ...(low.length > 2 ? { 'number:textual': 'true' } : {}) }) }
      if (/[yd]/.test(low[0])) clock = ''
      continue
    }
    if (low === 'general') { end(); o += tag('number', { 'number:min-integer-digits': 1 }); continue }
    if (t === '@') { end(); o += '<number:text-content/>'; continue }
    if (/^[#0?.]/.test(t) && t !== '.' && !day) {
      let body = t
      // Digits with words between them belong to one number.
      const inner: { at: number; t: string }[] = []
      if (!/[.E/]/.test(body)) for (;;) { let k = i + 1, w = ''; while (T[k] && (T[k][1] !== undefined || T[k][2] !== undefined || /^[-() /]$/.test(T[k][0]))) { w += T[k][1] ?? T[k][2] ?? T[k][0]; k++ } if (w && T[k] && /^[#0?]/.test(T[k][0]) && !T[k][0].includes('/')) { inner.push({ at: body.replace(/[^#0?]/g, '').length, t: w }); body += T[k][0]; i = k; if (/[.E]/.test(T[k][0])) break } else break }
      end(); const f = /^(.*?)\s*\/\s*([#?0-9]+)$/.exec(body)
      if (f) { const d = /^[1-9]\d*$/.test(f[2]) ? f[2] : undefined, prev = /<number:number number:decimal-places="0" number:min-decimal-places="0" number:min-integer-digits="(\d)"\/>(?:<number:text> <\/number:text>)?$/.exec(o); if (prev) o = o.slice(0, prev.index); o += tag('fraction', { 'number:min-integer-digits': prev ? prev[1] : undefined, 'number:min-numerator-digits': f[1].length, 'number:min-denominator-digits': d ? d.length : f[2].length, 'number:denominator-value': d, 'loext:max-numerator-digits': f[1].length }); continue }
      const x = /^([#0?,]*)(?:\.([#0?]*))?(?:E([+-])([0#?]+))?(,*)$/i.exec(body); if (!x) { text += body; continue }
      let w = x[1], by = x[5].length; if (!x[2] && !x[3]) { const c = /,+$/.exec(w); if (c) { by += c[0].length; w = w.slice(0, -c[0].length) } }
      const all = w.replace(/,/g, ''), dec = x[2] ?? '', total = all.length, a = { 'number:decimal-places': dec.length, 'number:min-decimal-places': (/^0*/.exec(dec)![0] || '').length, 'number:min-integer-digits': all.replace(/[#?]/g, '').length, 'number:grouping': w.includes(',') ? 'true' : undefined, 'number:display-factor': by ? 1000 ** by : undefined }
      if (x[3]) o += tag('scientific-number', { ...a, 'number:min-exponent-digits': x[4].length, 'number:exponent-interval': Math.max(1, total), 'number:forced-exponent-sign': x[3] === '+' ? undefined : 'false' })
      else if (inner.length) o += tag('number', a).replace(/\/>$/, '>') + inner.map((q) => tag('embedded-text', { 'number:position': total - q.at }, q.t)).join('') + '</number:number>'
      else o += tag('number', a)
      continue
    }
    text += t
  }
  end()
  const kind = sort === 'text' ? 'text' : sort
  return `<number:${kind}-style style:name="${name}"${part ? ' style:volatile="true"' : ''}${land}${over ? ' number:truncate-on-overflow="false"' : ''}>${ink}${o}${maps}</number:${kind}-style>`
}
