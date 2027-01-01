/** How large a picture is, in points and in its own dots, from the first bytes of its file. */
export function sizeOf(b: Uint8Array): { w: number; h: number; px: number; py: number } | null {
  const v = new DataView(b.buffer, b.byteOffset, b.byteLength), made = (px: number, py: number, x = 0, y = 0) => (px && py ? { px, py, w: (px * 72) / (x > 1 ? x : 96), h: (py * 72) / (y > 1 ? y : 96) } : null)
  try {
    if (b[0] === 0x89 && b[1] === 0x50) { let x = 0, y = 0; for (let i = 8; i + 8 < b.length;) { const n = v.getUint32(i), t = String.fromCharCode(...b.subarray(i + 4, i + 8)); if (t === 'pHYs' && b[i + 16] === 1) { x = v.getUint32(i + 8) * 0.0254; y = v.getUint32(i + 12) * 0.0254 } if (t === 'IDAT') break; i += n + 12 } return made(v.getUint32(16), v.getUint32(20), x, y) }
    if (b[0] === 0xff && b[1] === 0xd8) { let x = 0, y = 0; for (let i = 2; i + 9 < b.length;) { if (b[i] !== 0xff) { i++; continue } const m = b[i + 1]; if (m === 0xff || (m >= 0xd0 && m <= 0xd8)) { i++; if (m !== 0xff) i++; continue } if (m === 0xe0 && b[i + 4] === 0x4a && b[i + 11]) { const k = b[i + 11] === 2 ? 2.54 : 1; x = v.getUint16(i + 12) * k; y = v.getUint16(i + 14) * k } if (m >= 0xc0 && m <= 0xcf && ![0xc4, 0xc8, 0xcc].includes(m)) return made(v.getUint16(i + 7), v.getUint16(i + 5), x, y); i += 2 + v.getUint16(i + 2) } return null }
    if (b[0] === 0x47 && b[1] === 0x49) return made(v.getUint16(6, true), v.getUint16(8, true))
    if (b[0] === 0x42 && b[1] === 0x4d) return made(v.getInt32(18, true), Math.abs(v.getInt32(22, true)), v.getInt32(38, true) * 0.0254, v.getInt32(42, true) * 0.0254)
    if (b[0] === 0x52 && b[8] === 0x57) { const t = String.fromCharCode(...b.subarray(12, 16)); return t === 'VP8X' ? made(1 + b[24] + (b[25] << 8) + (b[26] << 16), 1 + b[27] + (b[28] << 8) + (b[29] << 16)) : t === 'VP8 ' ? made(v.getUint16(26, true) & 0x3fff, v.getUint16(28, true) & 0x3fff) : t === 'VP8L' ? made(1 + (v.getUint32(21, true) & 0x3fff), 1 + ((v.getUint32(21, true) >> 14) & 0x3fff)) : null }
    if (v.getUint32(0, true) === 1 && v.getUint32(40, true) === 0x464d4520) { const w = (v.getInt32(32, true) - v.getInt32(24, true)) / 100, h = (v.getInt32(36, true) - v.getInt32(28, true)) / 100; return w > 0 && h > 0 ? { w: (w * 72) / 25.4, h: (h * 72) / 25.4, px: w, py: h } : null }
    if (v.getUint32(0, true) === 0x9ac6cdd7) { const n = v.getUint16(14, true) || 1440, w = ((v.getInt16(10, true) - v.getInt16(6, true)) * 72) / n, h = ((v.getInt16(12, true) - v.getInt16(8, true)) * 72) / n; return { w, h, px: w, py: h } }
  } catch { /* cut short */ }
  return null
}
