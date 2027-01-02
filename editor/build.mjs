// Puts the editor together as one file, out/editor.html. The parts for sheets and for pictures and PDFs are packed
// inside it and only unpacked when such a file is opened, so a text file opens at once.
import { build } from 'esbuild'
import { deflateRawSync } from 'node:zlib'
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs'
const here = new URL('.', import.meta.url).pathname
const used = new Map()
// A few places where the grid does not do as Excel does. A new version of it that no longer has these lines stops the build.
const FIX = [
  [/engine-render\/lib\/es\/index\.js$/, [
    // General numbers lose decimals before they turn to powers of ten.
    ['	let bestFit = "";\n	for (let decimalPlaces = 0;', `	{
		const whole = String(Math.round(Math.abs(value))).length;
		if (whole <= 11 && !Number.isInteger(value) && (Math.abs(value) >= 1e-4)) for (let d = Math.max(0, 10 - whole); d >= 0; d--) {
			const t = String(+value.toFixed(d));
			if (Math.abs(+t) > 0 && !t.includes("e") && FontCache.getMeasureText(t, fontString).width <= availableWidth) return t;
		}
	}
	let bestFit = "";
	for (let decimalPlaces = 0;`],
    // A workbook is paper, as a page of Word is: in the dark its colors stay the file's.
    ['		this.canvasColorService = canvasColorService;\n		_defineProperty(this, "renderEvenInBackground"', '		this.canvasColorService = canvasColorService = globalThis.veinPaper?.(unitId, canvasColorService) ?? canvasColorService;\n		_defineProperty(this, "renderEvenInBackground"'],
    // The grid asked for a new frame all the time, changed or not. Now it rests once all is drawn. A change wakes it for one
    // frame; a key, the pointer and scrolling for a moment, as scrolling runs on by itself. Once a second it looks by itself, for a change that told nobody.
    ['let Engine = class Engine extends', `const resting = { until: 0, asleep: new Map() };
function wake() { resting.until = performance.now() + 400; for (const go of [...resting.asleep.values()]) go(); }
function frameOrRest(engine) {
	if (performance.now() < resting.until || Object.values(engine._scenes).some((scene) => scene.isDirty())) return requestNewFrame(engine._renderFunction);
	engine._performanceMonitor._lastFrameTimeMs = null;
	const go = () => {
		clearTimeout(late); resting.asleep.delete(engine);
		if (engine._renderFrameTasks.length > 0) engine._requestNewFrameHandler = requestNewFrame(engine._renderFunction);
		else engine._renderingQueueLaunched = false;
	}, late = setTimeout(go, 1e3);
	resting.asleep.set(engine, go);
	return 0;
}
if (typeof window !== "undefined") for (const e of ["pointerdown", "pointermove", "pointerup", "wheel", "keydown", "keyup", "input", "resize", "focusin", "drop"]) window.addEventListener(e, wake, { capture: true, passive: true });
let Engine = class Engine extends`],
    ['if (this._renderFrameTasks.length > 0) this._requestNewFrameHandler = requestNewFrame(this._renderFunction);', 'if (this._renderFrameTasks.length > 0) this._requestNewFrameHandler = frameOrRest(this);'],
    ['	startRenderLoop() {\n', '	startRenderLoop() {\n		wake();\n'],
    ['			this._retainedCacheValid = false;\n			this._cacheValid = false;\n		}\n		/**', '			this._retainedCacheValid = false;\n			this._cacheValid = false;\n			resting.asleep.get(this.scene?.getEngine())?.();\n		}\n		/**'],
    ['	makeDirtyForViewportScroll(viewport) {\n', '	makeDirtyForViewportScroll(viewport) {\n		wake();\n'],
    ['	makeDirtyForScrolling() {\n', '	makeDirtyForScrolling() {\n		wake();\n'],
    ['	makeDirtyForViewportScroll() {\n', '	makeDirtyForViewportScroll() {\n		resting.asleep.get(this.scene?.getEngine())?.();\n'],
  ]],
  [/sheets-ui\/lib\/es\/index\.js$/, [['themeService.getColorFromTheme(darkMode ? CELL_EDITOR_DARK', 'themeService.getColorFromTheme(darkMode && !globalThis.veinPaper ? CELL_EDITOR_DARK']]],
  // Things that gather changes for a moment kept a timer going without any. Now the first change starts it.
  [/rxjs\/dist\/esm5\/internal\/operators\/bufferTime\.js$/, [['            restartOnEmit && startBuffer();\n', ''], ['        startBuffer();\n        var bufferTimeSubscriber', '        restartOnEmit || startBuffer();\n        var bufferTimeSubscriber'],
    ['            var recordsCopy = bufferRecords.slice();', '            if (restartOnEmit && !bufferRecords.length) startBuffer();\n            var recordsCopy = bufferRecords.slice();']]],
  // A font that is not there gets one of the same kind.
  [/engine-render\/lib\/es\/doc-skeleton[^/]*\.js$/, [['const fontFamilyResult = normalizeFontFamily(expanded.join(", "), defaultFont);', 'const fontFamilyResult = normalizeFontFamily(expanded.join(", "), defaultFont) + (globalThis.veinFonts ? globalThis.veinFonts(family) : "");']]],
  // The largest of numbers below zero is not zero.
  [/sheets-conditional-formatting\/lib\/es\/index\.js$/, [['let max = 0;\n			matrix.forValue((row, col, value) => {\n				if (value > max) max = value;\n			});', 'let max;\n			matrix.forValue((row, col, value) => {\n				if (max === void 0 || value > max) max = value;\n			});\n			max ??= 0;']]],
  // Excel puts no mark on a cell whose value breaks a rule, and a red corner is how it shows a note.
  [/sheets-data-validation-ui\/lib\/es\/index\.js$/, [['...validStatus === DataValidationStatus.INVALID ? INVALID_MARK$1 : null', ''], ['...validStatus === DataValidationStatus.INVALID ? INVALID_MARK : null', '']]],
  // Photoshop files. What the library does not know, or would guess at, is kept as the file had it: the packed pixels of
  // each layer (`asRead`), the mark that says they do not matter (`hollow`), blend modes and parts with other names.
  [/ag-psd\/dist(-es)?\/psdReader\.js$/, [['layer.rawData = { colorMode, bitsPerChannel, channels: []', 'layer.rawData = layer.asRead = { colorMode, bitsPerChannel, channels: []'],
    ["layer.blendMode = helpers_1.toBlendMode[blendMode] || 'normal';", "layer.blendMode = helpers_1.toBlendMode[blendMode] || 'normal'; if (!helpers_1.toBlendMode[blendMode]) layer.blendKey = blendMode;"],
    ['            if ((_a = l.sectionDivider) === null || _a === void 0 ? void 0 : _a.key) {', '            if ((_a = l.sectionDivider) === null || _a === void 0 ? void 0 : _a.key) {\n                l.blendKey = helpers_1.toBlendMode[l.sectionDivider.key] ? undefined : l.sectionDivider.key;'],
    ['    if (flags & 0x20)\n        layer.effectsOpen = true;', '    if (flags & 0x08) layer.hollow = (flags & 0x10) !== 0;\n    if (flags & 0x20)\n        layer.effectsOpen = true;'],
    // Content credentials are left out: they vouch for the file as it was.
    ["key !== 'CAI ' && reader.log(`Unhandled additional info: ${key}`);\n            skipBytes(reader, left());", "key !== 'CAI ' && reader.log(`Unhandled additional info: ${key}`);\n            if (!/^(CAI |Mt(rn|16|32))$/.test(key)) (target.others ??= []).push({ key, large: u64, data: readBytes(reader, left()) }); else skipBytes(reader, left());"],
    ['reader.log(`Unhandled image resource: ${id} (${left()})`);\n                    skipBytes(reader, left());', 'reader.log(`Unhandled image resource: ${id} (${left()})`);\n                    (imageResources.others ??= []).push({ signature, id, name, data: readBytes(reader, left()) });']]],
  [/ag-psd\/dist(-es)?\/psdWriter\.js$/, [["helpers_1.fromBlendMode[layer.blendMode] || 'norm'", "layer.blendKey || helpers_1.fromBlendMode[layer.blendMode] || 'norm'"],
    ['if (layer.vectorMask || (layer.sectionDivider && layer.sectionDivider.type !== 0 /* SectionDividerType.Other */) || layer.adjustment) {', 'if (layer.hollow ?? !!((layer.vectorMask && layer.vectorFill) || layer.sectionDivider?.type || layer.adjustment)) {'],
    ["key: helpers_1.fromBlendMode[c.blendMode] || 'pass',\n                    subType: 0,", "key: c.blendKey || helpers_1.fromBlendMode[c.blendMode] || 'pass',\n                    subType: c.sectionDivider?.subType ?? 0,"],
    // `fresh`: the pixels are the file's, the mask is a new one.
    ['            // same mask mapping as in writeLayerMaskData', '            if (layer.rawData.fresh) { const r = Object.assign({ layer, channels: layer.rawData.channels.filter((c) => c.id >= -1).map((c) => Object.assign({}, c, { length: 2 + (c.data?.byteLength ?? 0) })) }, bounds(layer)), m = getMasks(layer); if (m.mask) getMaskChannels(writer.tempBuffer, r, m.mask, options, false); if (m.realMask) getMaskChannels(writer.tempBuffer, r, m.realMask, options, true); return r; }'],
    ['function addChildren(layers, children) {', 'function writeOthers(writer, target, inLayer) { for (const o of target.others ?? []) { writeSignature(writer, o.large ? "8B64" : "8BIM"); writeSignature(writer, o.key); writeSection(writer, inLayer ? 2 : 4, () => writeBytes(writer, o.data), inLayer, o.large); } }\nfunction addChildren(layers, children) {'],
    ['            writeAdditionalLayerInfo(writer, layer, psd, options);', '            writeAdditionalLayerInfo(writer, layer, psd, options); writeOthers(writer, layer, true);'],
    ['        writeAdditionalLayerInfo(writer, psd, psd, opt);', '        writeAdditionalLayerInfo(writer, psd, psd, opt); writeOthers(writer, psd, false);'],
    ['        for (const handler of imageResources_1.resourceHandlers) {', '        for (const o of imageResources.others ?? []) { writeSignature(writer, o.signature); writeUint16(writer, o.id); writeUint8(writer, o.name.length); writeBytes(writer, o.name); if (o.name.length % 2 === 0) writeUint8(writer, 0); writeSection(writer, 2, () => writeBytes(writer, o.data)); }\n        for (const handler of imageResources_1.resourceHandlers) {'],
    // This part was a few bytes short of where the next one is looked for.
    ["key === 'lmfx' ||", "key === 'extn' || key === 'lmfx' ||"]]],
  // Halves next to whole numbers in one picture: each channel has a width of its own.
  [/EXRLoader\.js$/, [["( info.inputChannels.length * info.type ) );\n\t\t\tconst bitmap", "info.inputChannels.reduce( ( n, c ) => n + ( c.pixelType || 2 ), 0 ) );\n\t\t\tconst bitmap"],
    ["pizChannelData[ i ][ 'size' ] = info.type;", "pizChannelData[ i ][ 'size' ] = info.inputChannels[ i ].pixelType || 2;"],
    ['byteOffset += channel.pixelType * 2;', 'byteOffset += channel.pixelType * 2 || 4;']]],
]
const fixed = new Set()
const fixes = { name: 'fixes', setup(b) {
  b.onLoad({ filter: /@univerjs\/(engine-render|sheets-ui|sheets-data-validation-ui|sheets-conditional-formatting)\/lib\/es\/(index|doc-skeleton[^/]*)\.js$|ag-psd\/dist(-es)?\/psd(Reader|Writer)\.js$|three\/examples\/jsm\/loaders\/EXRLoader\.js$|rxjs\/dist\/esm5\/internal\/operators\/bufferTime\.js$/ }, (a) => {
    let s = readFileSync(a.path, 'utf8')
    for (const [f, list] of FIX) if (f.test(a.path)) for (const [was, now] of list) { if (s.split(was).length !== 2) throw new Error('The library changed: ' + was.slice(0, 60)); s = s.replace(was, () => now); fixed.add(was) }
    return { contents: s, loader: 'js' }
  })
} }
const one = async (entry, extra = {}) => {
  const r = await build({ entryPoints: [here + entry], bundle: true, minify: !process.argv.includes('--plain'), format: 'iife', target: ['safari17', 'chrome120'], write: false, metafile: true, outdir: here + 'out', loader: { '.woff2': 'dataurl', '.ttf': 'dataurl', '.css': 'text' }, define: { 'process.env.NODE_ENV': '"production"' }, logLevel: 'error', legalComments: 'none', plugins: [fixes], ...extra })
  for (const f of Object.keys(r.metafile.inputs)) { const m = f.match(/^(.*node_modules\/((?:@[^/]+\/)?[^/]+))\//); if (m) used.set(m[2], m[1]) }
  return r.outputFiles[0].text
}
const worker = await one('node_modules/pdfjs-dist/legacy/build/pdf.worker.mjs', { globalName: 'pdfjsWorker' })
// Liberation Sans is left out for its license (GPL); Windows and Macs have Arial, which pdf.js takes instead.
const parts = {
  sheet: await one('src/sheet.ts'),
  board: await one('src/board.ts'),
  deck: await one('src/slides.ts'),
  view: await one('src/view.ts'),
  face: await one('src/face.ts'),
  flow: await one('src/flow.ts'),
  // The unpacker of Draco shapes names its files by an address; they come out of this page (`Draco` in sceneview.ts).
  scene: await one('src/scene.ts', { define: { 'process.env.NODE_ENV': '"production"', 'import.meta.url': '"file:///vein/"' } }),
  dracojs: readFileSync(here + 'node_modules/three/examples/jsm/libs/draco/gltf/draco_wasm_wrapper.js', 'utf8'),
  dracowasm: readFileSync(here + 'node_modules/three/examples/jsm/libs/draco/gltf/draco_decoder.wasm').toString('base64'),
  hub: await one('src/hub.ts'),
  jxldata: readFileSync(here + 'node_modules/jxl-oxide-wasm/jxl_oxide_wasm_bg.wasm').toString('base64'),
  press: await one('src/press.ts', { define: { 'process.env.NODE_ENV': '"production"', 'import.meta.url': '"file:///vein/"' } }),
  avifpress: readFileSync(here + 'node_modules/@jsquash/avif/codec/enc/avif_enc_simd.wasm').toString('base64'),
  jxlpress: readFileSync(here + 'node_modules/@jsquash/jxl/codec/enc/jxl_enc_simd.wasm').toString('base64'),
  worker,
  pdfdata: JSON.stringify(Object.fromEntries(['cmaps', 'standard_fonts', 'wasm'].flatMap((d) => readdirSync(here + 'node_modules/pdfjs-dist/' + d).filter((f) => /\.(bcmap|pfb|ttf|wasm)$/.test(f) && !/quickjs|Liberation/.test(f)).map((f) => [f, readFileSync(here + 'node_modules/pdfjs-dist/' + d + '/' + f).toString('base64')])))),
}
const main = await one('src/main.ts')
if (fixed.size !== FIX.flatMap(([, l]) => l).length) throw new Error('Not every change to the libraries went in: ' + FIX.flatMap(([, l]) => l).filter(([w]) => !fixed.has(w)).map(([w]) => w.slice(0, 60)))
const css = readFileSync(here + 'src/look.css', 'utf8')
const pack = (s) => deflateRawSync(Buffer.from(s), { level: 9 }).toString('base64')
const safe = (s) => s.replace(/<\/script/gi, '<\\/script').replace(/<!--/g, '<\\!--')
// Nothing in here may reach the network, whatever a file says.
const csp = "default-src 'none'; script-src 'unsafe-inline' blob: 'wasm-unsafe-eval'; worker-src blob:; style-src 'unsafe-inline'; img-src blob: data:; font-src blob: data:; media-src blob: data:; connect-src blob: data:"
const page = `<!DOCTYPE html>
<html lang="en"><head><meta charset="utf-8"><title>VE1</title><meta name="viewport" content="width=device-width,initial-scale=1"><meta http-equiv="Content-Security-Policy" content="${csp}">
<style>${css}</style></head><body>
<div id="app"></div><script type="text/plain" id="v-in"></script><script type="text/plain" id="v-out"></script>
${Object.entries(parts).map(([k, v]) => `<script type="text/plain" id="part-${k}">${pack(v)}</script>`).join('\n')}
<script>${safe(main)}</script></body></html>`
mkdirSync(here + 'out', { recursive: true })
writeFileSync(here + 'out/editor.html', page)
console.log('out/editor.html', (page.length / 1e6).toFixed(1) + ' MB;', Object.entries({ main, ...parts }).map(([k, v]) => `${k} ${(v.length / 1e6).toFixed(1)}`).join(', '))

// The licenses of what is really in there, for licenses/Editor-third-party.md. Only permissive ones may come in.
if (process.argv.includes('--licenses')) {
  const groups = new Map(), rows = []
  const add = (who, text) => { const k = text.trim().replace(/\r/g, ''); groups.set(k, [...(groups.get(k) ?? []), who]) }
  for (const [name, dir] of [...used].sort()) {
    const p = JSON.parse(readFileSync(dir + '/package.json', 'utf8')), kind = typeof p.license === 'string' ? p.license : p.license?.type ?? '?'
    if (!/^\(?(MIT|Apache-2\.0|BSD-[23]-Clause|ISC|0BSD|Zlib|MIT-0|BlueOak-1\.0\.0|Unlicense|CC0-1\.0)\b/.test(kind)) throw new Error(`${name}: ${kind}`)
    rows.push(`| ${name} ${p.version} | ${kind} |`)
    const file = readdirSync(dir).find((f) => /^(licen[cs]e|copying)/i.test(f)), who = typeof p.author === 'string' ? p.author : p.author?.name
    add(`${name} ${p.version}`, file ? readFileSync(dir + '/' + file, 'utf8') : `${kind}. The package carries no license text of its own.${who ? ` By ${who}.` : ''}`)
  }
  for (const d of ['cmaps', 'standard_fonts', 'wasm']) for (const f of readdirSync(here + 'node_modules/pdfjs-dist/' + d)) if (/^LICENSE/.test(f) && !/quickjs|liberation/i.test(f)) add(`pdfjs-dist/${d} (${f})`, readFileSync(here + `node_modules/pdfjs-dist/${d}/${f}`, 'utf8'))
  // Two unpackers of shapes that come inside the package of three, without a license file of their own.
  const apache = readFileSync(used.get('@e965/xlsx') + '/LICENSE', 'utf8'), jsm = here + 'node_modules/three/examples/jsm/libs/'
  rows.push('| Draco decoder, inside three | Apache-2.0 |', '| meshoptimizer decoder, inside three | MIT |')
  add('Draco decoder (Copyright The Draco Authors)', apache); add('meshoptimizer decoder', readFileSync(jsm + 'meshopt_decoder.module.js', 'utf8').split('\n').filter((l) => /^\/\/ /.test(l)).slice(0, 4).join('\n') + '\n\n' + readFileSync(used.get('three') + '/LICENSE', 'utf8').replace(/Copyright.*\n/, 'Copyright (c) 2016-2025 Arseny Kapoulkine\n'))
  for (const [f, who, kind] of [['libavif', 'libavif, inside @jsquash/avif', 'BSD-2-Clause'], ['libaom', 'libaom, inside @jsquash/avif', 'BSD-2-Clause'], ['libjxl', 'libjxl, inside @jsquash/jxl', 'BSD-3-Clause'], ['tex-decoder', 'Tables of BC6H and BC7, from tex-decoder', 'MIT']]) { rows.push(`| ${who} | ${kind} |`); add(who, readFileSync(here + `notices/${f}.txt`, 'utf8')) }
  const to = here + '../licenses/Editor-third-party.md'
  writeFileSync(to, `# What the editor is built from\n\nMade by \`npm run licenses\` in \`editor/\` from what the build packs into \`editor.html\`.\n\n| Part | License |\n|---|---|\n${rows.join('\n')}\n\n${[...groups].map(([t, w]) => `## ${w.join(', ')}\n\n\`\`\`\n${t}\n\`\`\``).join('\n\n')}\n`)
  console.log(rows.length, 'parts,', groups.size, 'texts')
}
