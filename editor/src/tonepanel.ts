/** The panel of an adjustment layer: sliders, the curve to pull, and the histogram with its three marks. */
import { h, clamp } from './kit'
import { autoLevels, colorFrom, hexOf, HUES, SHADES, spline, type Fix, type Hist } from './tone'

const INK = ['#8b8b93', '#e0464e', '#2fa14f', '#3a7ee0'], CHANNELS = ['All colors', 'Red', 'Green', 'Blue']
/** Which color of a layer the panel shows; it stays while the panel is drawn anew. */
const shown = { channel: 0, hue: 'master', shade: 'reds', tone: 'midtones', row: 'red' }

/** `live` shows a change while a slider moves, `set` makes it one step of the history. */
export function tonePanel(fix: Fix, hist: () => Hist, live: (f: Fix) => void, set: (f: Fix) => void, redraw: () => void): HTMLElement {
  const f = structuredClone(fix)
  type Num = Record<string, number>
  const slider = (label: string, get: () => number, put: (v: number) => void, min: number, max: number, step = 1) => {
    const out = h('span', { class: 'v' }), i = h('input', { type: 'range', min: String(min), max: String(max), step: String(step), 'aria-label': label })
    i.value = String(get()); out.textContent = String(get())
    i.oninput = () => { put(+i.value); out.textContent = i.value; live(f) }
    i.onchange = () => { put(+i.value); set(f) }
    i.ondblclick = () => { put(min < 0 ? 0 : min); set(f) }
    return h('label', { class: 'slide' }, h('span', { class: 'lab' }, label, out), i)
  }
  const of = (o: object, k: string, label: string, min: number, max: number, step = 1) => slider(label, () => Number((o as Num)[k] ?? 0), (v) => { (o as Num)[k] = v }, min, max, step)
  const choice = (label: string, list: [string, string][], now: string, put: (v: string) => void) => { const s = h('select', { class: 'pickv', 'aria-label': label, style: 'max-width:none;width:100%', onchange: () => put(s.value) }, ...list.map(([v, n]) => new Option(n, v))); s.value = now; return h('label', { class: 'slide' }, label, s) }
  const tick = (label: string, on: boolean, put: (v: boolean) => void) => { const i = h('input', { type: 'checkbox', checked: on, style: 'width:auto', onchange: () => { put(i.checked); set(f) } }); return h('label', { class: 'slide', style: 'flex-direction:row;align-items:center;gap:6px' }, i, label) }
  const tint = (label: string, now: string, put: (v: string) => void) => h('label', { class: 'slide', style: 'flex-direction:row;align-items:center;justify-content:space-between' }, label, h('input', { type: 'color', value: now, style: 'width:44px;height:24px;padding:0;border:0;background:none', oninput: (e: Event) => { put((e.target as HTMLInputElement).value); live(f) }, onchange: (e: Event) => { put((e.target as HTMLInputElement).value); set(f) } }))
  const channel = () => choice('Color', CHANNELS.map((n, i) => [String(i), n]), String(shown.channel), (v) => { shown.channel = +v; redraw() })
  const press = (label: string, go: () => void) => h('button', { class: 't', style: 'flex:1;justify-content:center;border:1px solid var(--line)', onclick: go }, label)
  const row = (...k: HTMLElement[]) => h('div', { style: 'display:flex;gap:6px;padding:2px 6px' }, ...k)
  const paper = (hh: number) => { const c = h('canvas', { width: '424', height: String(hh * 2), style: `width:100%;height:${hh}px;display:block;border:1px solid var(--line);border-radius:6px;touch-action:none` }); return { c, g: c.getContext('2d')! } }
  const bars = (g: CanvasRenderingContext2D, a: Uint32Array, w: number, hh: number, ink: string) => { const top = Math.max(1, [...a].sort((x, y) => y - x)[4]); g.fillStyle = ink; g.globalAlpha = 0.45; for (let i = 0; i < 256; i++) { const v = Math.min(1, a[i] / top) * (hh - 4); g.fillRect((i / 256) * w, hh - v, w / 256 + 0.5, v) } g.globalAlpha = 1 }

  const out: HTMLElement[] = []
  switch (f.type) {
    case 'levels': {
      const c = f.channels![shown.channel] ??= { shadowInput: 0, highlightInput: 255, shadowOutput: 0, highlightOutput: 255, midtoneInput: 1 }, { c: box, g } = paper(100), H = hist()
      const gray = () => c.shadowInput + (c.highlightInput - c.shadowInput) * 0.5 ** c.midtoneInput
      const nums = h('div', { class: 'nums' }), see = () => {
        g.clearRect(0, 0, 424, 200); bars(g, H[shown.channel], 424, 170, INK[shown.channel])
        for (const [v, ink] of [[c.shadowInput, '#000'], [gray(), '#888'], [c.highlightInput, '#fff']] as [number, string][]) { const x = (v / 255) * 420 + 2; g.fillStyle = ink; g.strokeStyle = '#8b8b93'; g.lineWidth = 2; g.beginPath(); g.moveTo(x, 172); g.lineTo(x + 11, 196); g.lineTo(x - 11, 196); g.closePath(); g.fill(); g.stroke() }
        nums.textContent = `${Math.round(c.shadowInput)}   ${c.midtoneInput.toFixed(2)}   ${Math.round(c.highlightInput)}`
      }
      box.onpointerdown = (e) => {
        const at = (q: PointerEvent) => clamp(((q.clientX - box.getBoundingClientRect().left) / box.clientWidth) * 255, 0, 255), x = at(e), marks = [Math.abs(x - c.shadowInput), Math.abs(x - gray()), Math.abs(x - c.highlightInput)], k = marks.indexOf(Math.min(...marks))
        box.setPointerCapture(e.pointerId)
        const go = (q: PointerEvent) => { const v = at(q); if (k === 0) c.shadowInput = Math.min(Math.round(v), c.highlightInput - 2); else if (k === 2) c.highlightInput = Math.max(Math.round(v), c.shadowInput + 2); else c.midtoneInput = clamp(Math.log(clamp((v - c.shadowInput) / (c.highlightInput - c.shadowInput), 0.001, 0.999)) / Math.log(0.5), 0.1, 9.99); see(); live(f) }
        go(e); box.onpointermove = go; box.onpointerup = () => { box.onpointermove = null; set(f) }
      }
      see()
      out.push(channel(), h('div', { style: 'padding:0 6px' }, box, nums), of(c, 'shadowOutput', 'Darkest becomes', 0, 255), of(c, 'highlightOutput', 'Lightest becomes', 0, 255), row(press('Auto levels', () => set(autoLevels(H, false))), press('Auto color', () => set(autoLevels(H, true)))))
      break
    }
    case 'curves': {
      if (f.values && !f.channels) f.channels = f.values.map((v) => [0, 32, 64, 96, 128, 160, 192, 224, 255].map((i) => ({ input: i, output: v[i] })))
      delete f.values
      const list = (f.channels![shown.channel] ??= [{ input: 0, output: 0 }, { input: 255, output: 255 }]), { c: box, g } = paper(212), H = hist(), nums = h('div', { class: 'nums' })
      let held = -1
      const see = () => {
        g.clearRect(0, 0, 424, 424); bars(g, H[shown.channel], 424, 424, INK[shown.channel])
        g.strokeStyle = '#8b8b9366'; g.lineWidth = 1; g.beginPath(); for (let i = 1; i < 4; i++) { g.moveTo(i * 106, 0); g.lineTo(i * 106, 424); g.moveTo(0, i * 106); g.lineTo(424, i * 106) } g.moveTo(0, 424); g.lineTo(424, 0); g.stroke()
        const t = spline(list); g.strokeStyle = shown.channel ? INK[shown.channel] : getComputedStyle(document.body).color; g.lineWidth = 3; g.beginPath(); for (let i = 0; i < 256; i++) g.lineTo((i / 255) * 424, 424 - (t[i] / 255) * 424); g.stroke()
        list.forEach((p, i) => { g.fillStyle = i === held ? '#e5566b' : '#fff'; g.beginPath(); g.arc((p.input / 255) * 424, 424 - (p.output / 255) * 424, 8, 0, 7); g.fill(); g.stroke() })
        nums.textContent = held >= 0 && list[held] ? `${Math.round(list[held].input)} becomes ${Math.round(list[held].output)}` : 'Click to add a point, pull it out to remove it'
      }
      box.onpointerdown = (e) => {
        const at = (q: PointerEvent) => { const r = box.getBoundingClientRect(); return [((q.clientX - r.left) / r.width) * 255, 255 - ((q.clientY - r.top) / r.height) * 255] }, [x, y] = at(e)
        held = list.findIndex((p) => Math.hypot(p.input - x, p.output - y) < 14)
        if (held < 0) { if (list.length > 15) return; const p = { input: Math.round(x), output: Math.round(y) }; held = list.findIndex((q) => q.input > x); if (held < 0) held = list.length; list.splice(held, 0, p) }
        const p = list[held]; box.setPointerCapture(e.pointerId)
        const go = (q: PointerEvent) => {
          const [u, v] = at(q), i = list.indexOf(p), inner = i > 0 && i < list.length - 1, gone = (u < -25 || v < -25 || u > 280 || v > 280) && (inner || (i < 0 && true))
          if (gone && i >= 0) { list.splice(i, 1); held = -1 } else if (!gone) { if (i < 0) list.push(p); const j = list.indexOf(p); p.input = Math.round(clamp(u, (list[j - 1]?.input ?? -1) + 1, (list[j + 1]?.input ?? 256) - 1)); p.output = Math.round(clamp(v, 0, 255)); list.sort((a, b) => a.input - b.input); held = list.indexOf(p) }
          see(); live(f)
        }
        go(e); box.onpointermove = go; box.onpointerup = () => { box.onpointermove = null; set(f) }
      }
      see()
      const shape = (p: number[][]) => { f.channels![shown.channel] = p.map(([input, output]) => ({ input, output })); set(f) }
      out.push(channel(), h('div', { style: 'padding:0 6px' }, box, nums), choice('Shape', [['', 'Choose'], ['s', 'More contrast'], ['m', 'Less contrast'], ['l', 'Lighter'], ['d', 'Darker'], ['n', 'Negative'], ['r', 'Straight']], '', (v) => shape(({ s: [[0, 0], [64, 48], [192, 208], [255, 255]], m: [[0, 0], [64, 80], [192, 176], [255, 255]], l: [[0, 0], [110, 146], [255, 255]], d: [[0, 0], [146, 110], [255, 255]], n: [[0, 255], [255, 0]], r: [[0, 0], [255, 255]] } as Record<string, number[][]>)[v] ?? [[0, 0], [255, 255]])))
      break
    }
    case 'brightness/contrast': out.push(of(f, 'brightness', 'Brightness', -150, 150), of(f, 'contrast', 'Contrast', -50, 100)); break
    case 'exposure': out.push(of(f, 'exposure', 'Exposure', -5, 5, 0.05), of(f, 'offset', 'Offset', -0.5, 0.5, 0.005), of(f, 'gamma', 'Gamma', 0.1, 4, 0.05)); break
    case 'vibrance': out.push(of(f, 'vibrance', 'Vibrance', -100, 100), of(f, 'saturation', 'Saturation', -100, 100)); break
    case 'hue/saturation': {
      const one = f.colorize ? (f.colorization ??= { hue: 0, saturation: 25, lightness: 0 }) : shown.hue === 'master' ? (f.master ??= { hue: 0, saturation: 0, lightness: 0 }) : f[shown.hue as 'reds']
      if (!f.colorize) out.push(choice('Which colors', [['master', 'All'], ...HUES.map((k): [string, string] => [k, k[0].toUpperCase() + k.slice(1)])], shown.hue, (v) => { shown.hue = v; redraw() }))
      if (one) out.push(of(one, 'hue', 'Hue', f.colorize ? 0 : -180, f.colorize ? 360 : 180), of(one, 'saturation', 'Saturation', f.colorize ? 0 : -100, 100), of(one, 'lightness', 'Lightness', -100, 100))
      out.push(tick('One color for everything', !!f.colorize, (v) => { f.colorize = v })); break
    }
    case 'color balance': { const one = (f[shown.tone as 'midtones'] ??= { cyanRed: 0, magentaGreen: 0, yellowBlue: 0 }); out.push(choice('Where', [['shadows', 'Dark parts'], ['midtones', 'Middle'], ['highlights', 'Light parts']], shown.tone, (v) => { shown.tone = v; redraw() }), of(one, 'cyanRed', 'Cyan to red', -100, 100), of(one, 'magentaGreen', 'Magenta to green', -100, 100), of(one, 'yellowBlue', 'Yellow to blue', -100, 100), tick('Keep the brightness', f.preserveLuminosity !== false, (v) => { f.preserveLuminosity = v })); break }
    case 'black & white': out.push(...HUES.map((k) => of(f, k, k[0].toUpperCase() + k.slice(1), -200, 300)), tick('Tint', !!f.useTint, (v) => { f.useTint = v }), tint('Tint color', hexOf(f.tintColor), (v) => { f.tintColor = colorFrom(v); f.useTint = true })); break
    case 'photo filter': out.push(tint('Color', hexOf(f.color), (v) => { f.color = colorFrom(v) }), of(f, 'density', 'Density', 1, 100), tick('Keep the brightness', f.preserveLuminosity !== false, (v) => { f.preserveLuminosity = v })); break
    case 'channel mixer': { const one = f[(f.monochrome ? 'gray' : shown.row) as 'red'] ?? (f[(f.monochrome ? 'gray' : shown.row) as 'red'] = { red: 0, green: 0, blue: 0, constant: 0 }); if (!f.monochrome) out.push(choice('Makes', [['red', 'Red'], ['green', 'Green'], ['blue', 'Blue']], shown.row, (v) => { shown.row = v; redraw() })); out.push(of(one, 'red', 'From red', -200, 200), of(one, 'green', 'From green', -200, 200), of(one, 'blue', 'From blue', -200, 200), of(one, 'constant', 'Always', -200, 200), tick('Black and white', !!f.monochrome, (v) => { f.monochrome = v })); break }
    case 'selective color': { const one = (f[shown.shade as 'reds'] ??= { c: 0, m: 0, y: 0, k: 0 }); out.push(choice('Which colors', SHADES.map((k): [string, string] => [k, k[0].toUpperCase() + k.slice(1)]), shown.shade, (v) => { shown.shade = v; redraw() }), of(one, 'c', 'Cyan', -100, 100), of(one, 'm', 'Magenta', -100, 100), of(one, 'y', 'Yellow', -100, 100), of(one, 'k', 'Black', -100, 100), tick('Absolute amounts', f.mode === 'absolute', (v) => { f.mode = v ? 'absolute' : 'relative' })); break }
    case 'gradient map': { const s = f.colorStops ?? []; out.push(tint('Dark parts', hexOf(s[0]?.color), (v) => { s[0].color = colorFrom(v) }), ...(s.length > 2 ? [tint('Middle', hexOf(s[s.length >> 1].color), (v) => { s[s.length >> 1].color = colorFrom(v) })] : []), tint('Light parts', hexOf(s.at(-1)?.color), (v) => { s.at(-1)!.color = colorFrom(v) }), row(press(s.length > 2 ? 'Without a middle' : 'Add a middle', () => { if (s.length > 2) s.splice(1, s.length - 2); else s.splice(1, 0, { color: { r: 128, g: 128, b: 128 }, location: Math.round((s[0].location + s[1].location) / 2), midpoint: 50 }); set(f) }), press('Turn around', () => { f.reverse = !f.reverse; set(f) }))); break }
    case 'posterize': out.push(of(f, 'levels', 'Steps', 2, 32)); break
    case 'threshold': out.push(of(f, 'level', 'White from', 1, 255)); break
    case 'invert': break
    default: out.push(h('div', { class: 'nums' }, 'This adjustment stays in the file, but Vein cannot show or change it.'))
  }
  return h('div', { class: 'tone' }, ...out)
}
