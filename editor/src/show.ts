/** Shows the slides to an audience: full window, transitions, animations, and a view with the notes for the speaker. */
import { h, icon } from './kit'
import type { Deck } from './deck'
import { drawSlide } from './slidedraw'
import { motions, readChange, type Motion } from './motion'

type Step = { m: Motion; wait: number }[]
/** The clicks a slide takes, each with what happens then. The first is what starts by itself. */
export function clicks(list: Motion[]): Step[] {
  const out: Step[] = [[]]; let at = 0, end = 0
  for (const m of list) { if (m.start === 'click') { out.push([]); at = end = 0 } else if (m.start === 'after') at = end; const wait = at + m.delay; out[out.length - 1].push({ m, wait }); end = Math.max(end, wait + m.ms) }
  return out
}
export function present(deck: Deck, from: number, opts: { speaker?: boolean; done(at: number): void }) {
  const all = deck.now.slides.map((s, i) => ({ ...s, i })).filter((s) => !deck.hidden(s.path) || s.i === from), size = deck.size
  let at = Math.max(0, all.findIndex((s) => s.i >= from)), speaker = !!opts.speaker, steps: Step[] = [[]], step = 0, playing: Animation[] = [], timer = 0, over = false, blank = '', pen: 'off' | 'laser' | 'pen' = 'off'
  const began = performance.now(), stage = h('div', { class: 'aud' }), next = h('div', { class: 'aud small' }), clock = h('span'), notes = h('div', { class: 'said' }), count = h('span'), ink = h('canvas', { class: 'ink' }), dot = h('i', { class: 'laser', hidden: true }), typed = { n: '' }
  const bar = h('div', { class: 'showbar' }, ...([['up', 'Back', () => go(-1)], ['down', 'On', () => go(1)], ['pen', 'Pen', () => { pen = pen === 'pen' ? 'off' : 'pen'; mode() }], ['side', 'Speaker view', () => { speaker = !speaker; fit() }], ['close', 'End', () => end()]] as [string, string, () => void][]).map(([i, n, f]) => h('button', { class: 't', title: n, 'aria-label': n, onclick: (e: Event) => { e.stopPropagation(); f(); root.focus() } }, icon(i))))
  const view = h('div', { class: 'speak' }, h('div', { class: 'row' }, count, h('span', { class: 'grow' }), clock), next, notes), main = h('div', { class: 'stagebox' }, stage, ink, dot), root = h('div', { class: 'show', tabindex: '-1', role: 'dialog', 'aria-label': 'Slide show' }, main, view, bar)
  const scale = (box: HTMLElement, w: number, H: number) => { const k = Math.min(w / size.w, H / size.h), p = box.firstElementChild as HTMLElement | null; box.style.width = size.w * k + 'px'; box.style.height = size.h * k + 'px'; for (const q of box.children) if (q.classList.contains('paper')) (q as HTMLElement).style.zoom = String(k); void p; return k }
  const fit = () => { root.classList.toggle('speaker', speaker); view.hidden = !speaker; const r = main.getBoundingClientRect(); scale(stage, r.width, r.height); if (speaker) scale(next, view.clientWidth - 24, view.clientHeight * 0.38); const s = stage.getBoundingClientRect(); ink.width = s.width; ink.height = s.height; ink.style.cssText = `left:${s.left - r.left}px;top:${s.top - r.top}px;pointer-events:${pen === 'pen' ? 'auto' : 'none'}` }
  const mode = () => { ink.style.pointerEvents = pen === 'pen' ? 'auto' : 'none'; dot.hidden = pen !== 'laser'; root.style.cursor = pen === 'pen' ? 'crosshair' : pen === 'laser' ? 'none' : '' }
  const target = (paper: Element, m: Motion): HTMLElement[] => { const e = paper.querySelector<HTMLElement>(`[data-id="${CSS.escape(m.spid)}"]`); if (!e) return []; return m.paras ? [...e.querySelectorAll<HTMLElement>('.txi > p')].slice(m.paras[0], m.paras[1] + 1) : [e] }
  const jump = (id: string, action: string, path: string) => {
    const r = deck.part(path)!.rels.get(id), q = /jump=(\w+)/.exec(action)?.[1]
    if (q) { if (q === 'nextslide') show(at + 1); else if (q === 'previousslide') show(at - 1); else if (q === 'firstslide') show(0); else if (q === 'lastslide') show(all.length - 1); else if (q === 'endshow') end() }
    else if (r?.type === 'slide') { const i = all.findIndex((s) => s.path === r.target); if (i >= 0) show(i) } else if (r?.outside && /^(https?|mailto):/i.test(r.target)) open(r.target, '_blank', 'noopener')
  }
  function show(i: number, back = false) {
    clearTimeout(timer); blank = ''; root.style.removeProperty('--blank'); ink.getContext('2d')!.clearRect(0, 0, ink.width, ink.height)
    if (i >= all.length) { over = true; stage.replaceChildren(h('div', { class: 'theend' }, 'End of the show. Click to leave.')); return }
    if (i < 0) return
    over = false; at = i
    const s = all[i], paper = drawSlide(deck, s.path, { live: true, onLink: jump }), old = stage.querySelector<HTMLElement>('.paper'), c = readChange(deck.doc(s.path))
    steps = clicks(motions(deck.doc(s.path))); step = 0
    const list = steps.flat().map((x) => x.m), seen = new Set<string>()
    // What comes in later is not there at first.
    for (const m of list) { const k = m.spid + (m.paras ?? ''); if (seen.has(k)) continue; seen.add(k); if (m.cls === 'entr' && !back) for (const e of target(paper, m)) e.style.visibility = 'hidden' }
    playing.forEach((a) => a.finish()); playing = []
    stage.replaceChildren(...(old ? [old] : []), paper)
    if (back) { step = steps.length - 1; for (const st of steps) for (const x of st) if (x.m.cls === 'exit') for (const e of target(paper, x.m)) e.style.visibility = 'hidden'; old?.remove() }
    else { change(c.kind, c.dir, c.ms, old, paper); play(steps[0]) }
    fit(); tell()
    if (c.after !== null && !back) timer = window.setTimeout(() => { if (step >= steps.length - 1) show(at + 1) }, c.after + total(steps[0]))
  }
  const total = (s: Step) => Math.max(0, ...s.map((x) => x.wait + x.m.ms))
  function change(kind: string, dir: string, ms: number, old: HTMLElement | null, now: HTMLElement) {
    if (!old) return
    const away = () => old.remove(); if (!kind || kind === 'cut' || matchMedia('(prefers-reduced-motion: reduce)').matches) return away()
    const o = { duration: ms, easing: 'ease', fill: 'backwards' as const }, [x, y] = { l: [1, 0], r: [-1, 0], u: [0, 1], d: [0, -1] }[dir[0] ?? 'l'] ?? [1, 0], off = `translate(${x * 100}%,${y * 100}%)`, neg = `translate(${-x * 100}%,${-y * 100}%)`
    const wipe = { l: 'inset(0 0 0 100%)', r: 'inset(0 100% 0 0)', u: 'inset(100% 0 0 0)', d: 'inset(0 0 100% 0)' }[dir[0] ?? 'l'] ?? 'inset(0 0 0 100%)'
    const a = kind === 'push' ? (old.animate([{ transform: 'none' }, { transform: neg }], o), now.animate([{ transform: off }, { transform: 'none' }], o)) : kind === 'cover' ? now.animate([{ transform: off }, { transform: 'none' }], o) : kind === 'pull' ? (old.style.zIndex = '2', old.animate([{ transform: 'none' }, { transform: neg }], o)) : kind === 'wipe' ? now.animate([{ clipPath: wipe }, { clipPath: 'inset(0)' }], o) : kind === 'split' ? now.animate([{ clipPath: 'inset(50% 0)' }, { clipPath: 'inset(0)' }], o) : kind === 'circle' ? now.animate([{ clipPath: 'circle(0)' }, { clipPath: 'circle(75%)' }], o) : kind === 'zoom' ? now.animate([{ transform: 'scale(.2)', opacity: 0 }, { transform: 'none', opacity: 1 }], o) : now.animate([{ opacity: 0 }, { opacity: 1 }], o)
    a.onfinish = away
  }
  function play(s: Step) {
    const paper = [...stage.querySelectorAll('.paper')].pop()!
    for (const { m, wait } of s) for (const e of target(paper, m)) {
      const out = m.cls === 'exit', o = { duration: Math.max(1, m.ms), delay: wait, fill: 'both' as const, easing: 'ease-out', composite: 'add' as const }, b = e.getBoundingClientRect(), p = paper.getBoundingClientRect(), k = p.width / size.w || 1
      const [dx, dy] = { 1: [0, p.top - b.bottom], 2: [p.right - b.left, 0], 4: [0, p.bottom - b.top], 8: [p.left - b.right, 0] }[m.sub] ?? [0, p.bottom - b.top], wipe = { 1: 'inset(0 0 100% 0)', 2: 'inset(0 0 0 100%)', 4: 'inset(100% 0 0 0)', 8: 'inset(0 100% 0 0)' }[m.sub] ?? 'inset(0 100% 0 0)'
      const frames: Keyframe[] | null = m.preset === 1 ? null : m.cls === 'emph' ? (m.preset === 8 ? [{ rotate: '0deg' }, { rotate: '360deg' }] : [{ scale: '1' }, { scale: '1.5' }]) : m.preset === 2 ? [{ translate: `${dx / k}px ${dy / k}px` }, { translate: '0px 0px' }] : m.preset === 22 ? [{ clipPath: wipe }, { clipPath: 'inset(-9% -9% -9% -9%)' }] : m.preset === 23 ? [{ scale: '0' }, { scale: '1' }] : m.cls === 'path' ? null : [{ opacity: 0 }, { opacity: 1 }]
      if (out && frames) frames.reverse()
      const seen = () => { if (m.cls === 'entr') e.style.visibility = ''; if (m.cls === 'mediacall') void e.querySelector<HTMLMediaElement>('video,audio')?.play() }
      if (wait) setTimeout(seen, wait); else seen()
      const a = e.animate(frames ?? [{}, {}], { ...o, composite: 'replace' }); playing.push(a)
      a.onfinish = () => { if (out) e.style.visibility = 'hidden'; if (m.cls !== 'emph') a.cancel() }
    }
  }
  function go(d: 1 | -1) {
    if (blank) { blank = ''; root.style.removeProperty('--blank'); root.classList.remove('dark'); return }
    if (over) { if (d > 0) end(); else show(all.length - 1, true); return }
    const busy = playing.filter((a) => a.playState === 'running')
    if (d > 0) { if (busy.length) busy.forEach((a) => a.finish()); if (step < steps.length - 1) { play(steps[++step]); tell() } else show(at + 1) }
    else if (step > 0) { const n = step - 1; show(at); playing.forEach((a) => a.finish()); for (let i = 1; i <= n; i++) { play(steps[i]); playing.forEach((a) => a.finish()) } step = n; tell() } else show(at - 1, true)
  }
  function tell() {
    count.textContent = `Slide ${at + 1} of ${all.length}${steps.length > 1 ? `, step ${step} of ${steps.length - 1}` : ''}`; notes.textContent = deck.notes(all[at].path) || 'No notes for this slide.'
    const n = all[at + 1]; next.replaceChildren(n ? drawSlide(deck, n.path, { live: true, small: true }) : h('div', { class: 'theend' }, 'End')); if (speaker) fit()
  }
  function end() { clearTimeout(timer); clearInterval(tick); removeEventListener('resize', fit); removeEventListener('keydown', key, true); if (document.fullscreenElement) void document.exitFullscreen(); document.removeEventListener('fullscreenchange', left); root.remove(); opts.done(all[Math.min(at, all.length - 1)]?.i ?? 0) }
  const key = (e: KeyboardEvent) => {
    if (e.metaKey || e.ctrlKey || e.altKey) return
    e.stopPropagation(); e.preventDefault(); const k = e.key
    if (/^\d$/.test(k)) { typed.n += k; return }
    if (k === 'Enter' && typed.n) { const i = all.findIndex((s) => s.i === +typed.n - 1); typed.n = ''; if (i >= 0) show(i); return }
    typed.n = ''
    if ([' ', 'Enter', 'ArrowRight', 'ArrowDown', 'PageDown', 'n'].includes(k)) go(1); else if (['Backspace', 'ArrowLeft', 'ArrowUp', 'PageUp', 'p'].includes(k)) go(-1); else if (k === 'Home') show(0); else if (k === 'End') show(all.length - 1); else if (k === 'Escape') { if (pen !== 'off') { pen = 'off'; mode() } else end() }
    else if (k === 'b' || k === '.' || k === 'w' || k === ',') { const c = /[b.]/.test(k) ? '#000' : '#fff'; blank = blank ? '' : c; root.classList.toggle('dark', !!blank); root.style.setProperty('--blank', c) } else if (k === 'l') { pen = pen === 'laser' ? 'off' : 'laser'; mode() } else if (k === 'i') { pen = pen === 'pen' ? 'off' : 'pen'; mode() } else if (k === 'e') ink.getContext('2d')!.clearRect(0, 0, ink.width, ink.height); else if (k === 's') { speaker = !speaker; fit() }
  }
  const left = () => { if (!document.fullscreenElement && root.isConnected) end() }
  main.onclick = () => { if (pen === 'off') go(1) }; main.oncontextmenu = (e) => { e.preventDefault(); go(-1) }
  main.onpointermove = (e) => { if (pen === 'laser') { const r = main.getBoundingClientRect(); dot.style.left = e.clientX - r.left + 'px'; dot.style.top = e.clientY - r.top + 'px' } }
  ink.onclick = (e) => e.stopPropagation()
  ink.onpointerdown = (e) => { ink.setPointerCapture(e.pointerId); const c = ink.getContext('2d')!; c.strokeStyle = '#e5272f'; c.lineWidth = Math.max(2, ink.width / 320); c.lineCap = c.lineJoin = 'round'; c.beginPath(); c.moveTo(e.offsetX, e.offsetY) }
  ink.onpointermove = (e) => { if (e.buttons) { const c = ink.getContext('2d')!; c.lineTo(e.offsetX, e.offsetY); c.stroke() } }
  const tick = window.setInterval(() => { const s = Math.floor((performance.now() - began) / 1000), p = (n: number) => String(n).padStart(2, '0'); clock.textContent = `${new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}  ${p(Math.floor(s / 60))}:${p(s % 60)}` }, 500)
  document.body.append(root); addEventListener('resize', fit); addEventListener('keydown', key, true); root.focus(); show(at)
  root.requestFullscreen?.().then(() => document.addEventListener('fullscreenchange', left), () => {})
  return { end, go, get where() { return { at: all[at].i, step, steps: steps.length - 1 } } }
}
