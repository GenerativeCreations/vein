/** Color profiles of photos: what the numbers of a file mean on a screen, and back. Ones made of large tables, as for inks, are left out. */
export interface Tone {
  /** Three numbers from 0 to 1, as the file has them, to what a screen shows. */
  show(r: number, g: number, b: number, to: Uint8ClampedArray, p: number): void
  /** What a screen shows, 0 to 255, to the numbers of the file. */
  back(r: number, g: number, b: number): [number, number, number]
  gray: boolean
}
type Curve = (x: number) => number
const out = (x: number) => (x <= 0.0031308 ? 12.92 * x : 1.055 * x ** (1 / 2.4) - 0.055), into = (x: number) => (x <= 0.04045 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4)
const SCREEN = [3.1338561, -1.6168667, -0.4906146, -0.9787684, 1.9161415, 0.033454, 0.0719453, -0.2289914, 1.4052427]
const known = new Map<string, Tone | null>()

export function toneOf(b: Uint8Array | undefined): Tone | null {
  if (!b || b.length < 132) return null
  const v = new DataView(b.buffer, b.byteOffset, b.length), word = (o: number) => String.fromCharCode(b[o], b[o + 1], b[o + 2], b[o + 3]), kind = word(16), fix = (o: number) => v.getInt32(o) / 65536
  const key = b.length + word(16) + b.slice(84, 100).join() + b.slice(-24).join()
  if (known.has(key)) return known.get(key)!
  let tone: Tone | null = null
  try {
    const tags = new Map<string, number>()
    for (let i = 0; i < Math.min(v.getUint32(128), 200); i++) tags.set(word(132 + i * 12), v.getUint32(136 + i * 12))
    const curve = (tag: string): Curve | null => {
      const o = tags.get(tag)
      if (o === undefined) return null
      if (word(o) === 'curv') { const n = v.getUint32(o + 8); if (!n) return (x) => x; if (n === 1) { const g = v.getUint16(o + 12) / 256; return (x) => x ** g } return (x) => { const k = Math.min(1, Math.max(0, x)) * (n - 1), i = Math.min(n - 2, Math.floor(k)), a = v.getUint16(o + 12 + i * 2); return (a + (v.getUint16(o + 14 + i * 2) - a) * (k - i)) / 65535 } }
      if (word(o) !== 'para') return null
      const t = v.getUint16(o + 8), q = Array.from({ length: [1, 3, 4, 5, 7][t] ?? 0 }, (_, i) => fix(o + 12 + i * 4)), [g, a = 1, c = 0, d = 0, e = 0, f = 0, h = 0] = q
      if (!q.length) return null
      return t === 0 ? (x) => x ** g : t === 1 ? (x) => (x >= -c / a ? (a * x + c) ** g : 0) : t === 2 ? (x) => (x >= -c / a ? (a * x + c) ** g + d : d) : t === 3 ? (x) => (x >= e ? (a * x + c) ** g : d * x) : (x) => (x >= e ? (a * x + c) ** g + f : d * x + h)
    }
    if (kind === 'GRAY') { const c = curve('kTRC'); if (c) tone = tones([c, c, c], null) }
    else if (kind === 'RGB ' && !tags.has('A2B0')) {
      const c = ['rTRC', 'gTRC', 'bTRC'].map(curve), x = ['rXYZ', 'gXYZ', 'bXYZ'].map((t) => tags.get(t))
      if (c.every((q) => q) && x.every((q) => q !== undefined)) { const m = [0, 1, 2].flatMap((r) => x.map((o) => fix(o! + 8 + r * 4))); tone = tones(c as Curve[], times(SCREEN, m)) }
    }
    // Most profiles say what a browser takes for granted anyway.
    if (tone) { const t = new Uint8ClampedArray(3); let far = 0; for (const r of [0, 60, 128, 190, 255]) for (const g of [0, 60, 128, 255]) for (const l of [0, 128, 255]) { if (tone.gray && (g !== r || l !== r)) continue; tone.show(r / 255, g / 255, l / 255, t, 0); far = Math.max(far, Math.abs(t[0] - r), Math.abs(t[1] - g), Math.abs(t[2] - l)) } if (far <= 1) tone = null }
  } catch { tone = null }
  known.set(key, tone)
  return tone
}
const times = (a: number[], b: number[]) => [0, 1, 2].flatMap((r) => [0, 1, 2].map((c) => a[r * 3] * b[c] + a[r * 3 + 1] * b[c + 3] + a[r * 3 + 2] * b[c + 6]))
function turned([a, b, c, d, e, f, g, h, i]: number[]): number[] { const D = a * (e * i - f * h) - b * (d * i - f * g) + c * (d * h - e * g); return [e * i - f * h, c * h - b * i, b * f - c * e, f * g - d * i, a * i - c * g, c * d - a * f, d * h - e * g, b * g - a * h, a * e - b * d].map((x) => x / D) }
const N = 4096
/** `m`: from the light of the file's three colors to those of the screen. */
export function tones(c: Curve[], m: number[] | null): Tone {
  const light = c.map((f) => Float32Array.from({ length: N }, (_, i) => f(i / (N - 1)))), shown = Float32Array.from({ length: N + 1 }, (_, i) => 255 * out((i / N) ** 2)), inv = m && turned(m)
  // A square root spreads the dark tones, which the eye tells apart best, over more of the table.
  const look = (x: number) => shown[x <= 0 ? 0 : x >= 1 ? N : Math.round(Math.sqrt(x) * N)]
  const find = (t: Float32Array, x: number) => { if (x <= t[0]) return 0; if (x >= t[N - 1]) return 1; let a = 0, z = N - 1; while (z - a > 1) { const k = (a + z) >> 1; if (t[k] <= x) a = k; else z = k } return (a + (x - t[a]) / (t[z] - t[a] || 1)) / (N - 1) }
  return {
    gray: !m,
    show(r, g, b, to, p) { const R = light[0][Math.round(r * (N - 1))], G = light[1][Math.round(g * (N - 1))], B = light[2][Math.round(b * (N - 1))]; if (!m) { to[p] = to[p + 1] = to[p + 2] = look(R); return } to[p] = look(m[0] * R + m[1] * G + m[2] * B); to[p + 1] = look(m[3] * R + m[4] * G + m[5] * B); to[p + 2] = look(m[6] * R + m[7] * G + m[8] * B) },
    back(r, g, b) { const R = into(r / 255), G = into(g / 255), B = into(b / 255); if (!inv) return [find(light[0], R), find(light[0], R), find(light[0], R)]; return [find(light[0], inv[0] * R + inv[1] * G + inv[2] * B), find(light[1], inv[3] * R + inv[4] * G + inv[5] * B), find(light[2], inv[6] * R + inv[7] * G + inv[8] * B)] },
  }
}
