/** Packs pictures as AVIF and JPEG XL. This takes seconds, so it is done beside the page (`later.ts` asks for it). */
import avif from '@jsquash/avif/codec/enc/avif_enc_simd.js'
import jxl from '@jsquash/jxl/codec/enc/jxl_enc_simd.js'

interface Ask { kind: 'avif' | 'jxl'; code: string; c: ArrayBuffer; w: number; h: number; how: Record<string, unknown> }
type Made = (o: object) => Promise<{ encode(c: Uint8Array, w: number, h: number, how: unknown): Uint8Array | null }>
onmessage = async (e: MessageEvent<Ask>) => {
  const { kind, code, c, w, h, how } = e.data
  try {
    const wasm = await WebAssembly.compile(Uint8Array.from(atob(code), (x) => x.charCodeAt(0)))
    const m = await ((kind === 'avif' ? avif : jxl) as unknown as Made)({ noInitialRun: true, instantiateWasm(list: WebAssembly.Imports, done: (i: WebAssembly.Instance, m: WebAssembly.Module) => void) { const i = new WebAssembly.Instance(wasm, list); done(i, wasm); return i.exports } })
    const o = m.encode(new Uint8Array(c), w, h, how)
    postMessage(o ? o.slice() : null)
  } catch (x) { console.warn(String(x)); postMessage(null) }
}
