/** Excel's sparklines: a small line, columns, or won and lost, inside one cell. */
import type { Spark } from './xlsx'

export function drawSpark(ctx: CanvasRenderingContext2D, k: Spark, vals: (number | null)[], X: number, Y: number, W: number, H: number) {
  const v = (k.back ? [...vals].reverse() : vals).map((n) => (n === null && k.zero ? 0 : n)), ns = v.filter((n): n is number => n !== null)
  if (!ns.length || W < 8 || H < 6) return
  const x = X + 3, y = Y + 3, w = W - 6, h = H - 6, hi = Math.max(...ns), lo = Math.min(...ns), first = v.findIndex((n) => n !== null), last = v.length - 1 - [...v].reverse().findIndex((n) => n !== null)
  const tone = (n: number, i: number, d: string) => (i === first && k.first) || (i === last && k.last) || (n === hi && k.high) || (n === lo && k.low) || (n < 0 && k.negative) || d
  ctx.save(); ctx.beginPath(); ctx.rect(X + 1, Y + 1, W - 2, H - 2); ctx.clip()
  if (k.type === 'line') {
    const top = isNaN(k.max) ? hi : k.max, low = isNaN(k.min) ? lo : k.min, px = (i: number) => x + (v.length > 1 ? (i * w) / (v.length - 1) : w / 2), py = (n: number) => (top === low ? y + h / 2 : y + h - ((n - low) / (top - low)) * h)
    if (k.axis && low < 0 && top > 0) { ctx.strokeStyle = '#000'; ctx.lineWidth = 1; ctx.beginPath(); ctx.moveTo(x, py(0)); ctx.lineTo(x + w, py(0)); ctx.stroke() }
    ctx.strokeStyle = k.main; ctx.lineWidth = Math.max(1, k.width); ctx.lineJoin = 'round'; ctx.beginPath()
    let pen = false
    v.forEach((n, i) => { if (n === null) { pen = false; return } if (pen) ctx.lineTo(px(i), py(n)); else ctx.moveTo(px(i), py(n)); pen = true })
    ctx.stroke()
    v.forEach((n, i) => { const c = n === null ? '' : tone(n, i, k.markers); if (!c) return; ctx.fillStyle = c; ctx.beginPath(); ctx.arc(px(i), py(n!), Math.max(1.8, k.width + 0.8), 0, 7); ctx.fill() })
  } else {
    const flat = k.type === 'stacked', at = v.map((n) => (n === null ? null : flat ? Math.sign(n) : n)), all = at.filter((n): n is number => n !== null)
    let top = flat ? 1 : isNaN(k.max) ? Math.max(...all, 0) : k.max, low = flat ? -1 : isNaN(k.min) ? Math.min(...all) : k.min
    // The smallest column is still a little one.
    if (!flat && isNaN(k.min) && low >= 0) low = low === top ? 0 : low - (top - low) * 0.08
    if (!flat && low < 0 && top < 0) top = 0
    const step = w / v.length, py = (n: number) => y + h - ((Math.min(top, Math.max(low, n)) - low) / (top - low || 1)) * h, zero = py(low > 0 ? low : 0)
    at.forEach((n, i) => { if (n === null) return; ctx.fillStyle = tone(v[i]!, i, k.main); const p = py(n), g = Math.min(2, step * 0.2); ctx.fillRect(x + i * step + g / 2, Math.min(p, zero), Math.max(1, step - g), Math.max(n ? 1 : 0, Math.abs(p - zero))) })
    if (k.axis && low < 0 && top > 0) { ctx.strokeStyle = '#000'; ctx.lineWidth = 1; ctx.beginPath(); ctx.moveTo(x, zero); ctx.lineTo(x + w, zero); ctx.stroke() }
  }
  ctx.restore()
}
