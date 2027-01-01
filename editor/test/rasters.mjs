// See rasters.py, which makes the files and looks at what comes out.
import { start, stop } from './drive.mjs'
import { readdirSync, readFileSync, writeFileSync } from 'node:fs'
const dir = process.argv[2], only = process.argv[3]
let bad = 0
const ok = (what, yes, more = '') => { if (!yes) bad++; console.log(yes ? 'ok  ' : 'FAIL', what, yes ? '' : more) }
const paint = async (p, color) => { const r = await p.order({ do: 'read' }); await p.order({ do: 'write', set: { stroke: { kind: 'brush', points: [[r.w / 2, r.h / 2], [r.w / 2 + 0.1, r.h / 2]], size: 12, hard: 100, color } } }); return r }
const list = readdirSync(dir).filter((f) => !/^out|\.txt$/.test(f) && (!only || f.includes(only)))
const each = async (p) => {
  for (let f; (f = list.shift());) {
    try {
      await p.load(`${dir}/${f}`, f, true, false, 60)
      ok(f + ' comes back untouched as it was', (await p.store()).equals(readFileSync(`${dir}/${f}`)))
      if (f.endsWith('.ico')) await p.order({ do: 'read', page: 2 }).then(async () => { await p.order({ do: 'read', page: 1 }); const r = await p.order({ do: 'read' }); for (let i = 1; i <= r.pages; i++) if ((await p.order({ do: 'read', page: i })).w === 48) break })
      if (/^(moving|holes)/.test(f)) await p.order({ do: 'read', page: 3 })
      await paint(p, /two-(g|r|p)|^two\.png|^gray(16|a)?\.png|gray16\.|^gray\.|heights|gray16\.|gray\.|gray-w|half|\.pbm|deep|a\.pgm/.test(f) ? '#000000' : '#ff0000')
      writeFileSync(`${dir}/out-${f}`, await p.store())
    } catch (e) { ok(f, false, String(e).slice(0, 300)) }
  }
}
const more = async (p) => {
    await p.load(`${dir}/pages.tif`); await p.order({ do: 'read', page: 2 }); await p.order({ tool: 'Delete this page' }); await p.order({ do: 'read', page: 1 }); await p.order({ tool: 'Copy this page' }); await p.waitForTimeout(100); writeFileSync(`${dir}/out2-pages.tif`, await p.store())
    await p.load(`${dir}/rgb16-lzw.tif`); await p.order({ tool: 'rotate', value: '90' }); await p.order({ tool: 'flip', value: 'x' }); await p.order({ do: 'pick', x: 6, y: 4, w: 40, h: 40 }); await p.order({ tool: 'crop' }); await p.keyboard.press('Enter'); await p.waitForTimeout(100); writeFileSync(`${dir}/out3-rgb16-lzw.tif`, await p.store())
    await p.load(`${dir}/a.ico`); await p.order({ tool: 'Draw the usual sizes from this one (256, 128, 64, 48, 32, 24, 16)' }); writeFileSync(`${dir}/out2-a.ico`, await p.store())
    await p.load(`${dir}/moving.gif`); for (const k of ['webp', 'png']) writeFileSync(`${dir}/out2-moving.${k}`, await p.store(() => p.order({ tool: 'Save a copy as ' + k.toUpperCase() })))
    await p.order({ tool: 'rotate', value: '90' }); await p.waitForTimeout(300); writeFileSync(`${dir}/out3-moving.gif`, await p.store()); await p.load(`${dir}/moving.gif`); await p.waitForTimeout(150); await p.screenshot({ path: `${dir}/out-film.txt.png` })
    await p.order({ do: 'read', page: 2 }); await p.order({ tool: 'Delete this frame' }); await p.order({ do: 'write', text: 'Hi', x: 10, y: 38, size: 12, color: '#ffffff' }); await p.order({ tool: 'Put the chosen layer on all frames' }); await p.waitForTimeout(200); await p.order({ tool: 'Play backwards' }); writeFileSync(`${dir}/out2-moving.gif`, await p.store())
    await p.load(`${dir}/moving.gif`); await p.keyboard.press('Space'); await p.waitForTimeout(500); const on = await p.locator('.strip .mini.on').getAttribute('data-i'); await p.keyboard.press('Space'); await p.waitForTimeout(100); ok('it plays and stops', on !== '0' && (await p.news()).dirty === 0, on)
    for (const f of ['a.pbm', 'a.pam', 'a.cur']) { await p.load(`${dir}/${f}`, f, true, true); await p.screenshot({ path: `${dir}/out-look-${f}.txt.png` }); ok(f + ' shows without tools', (await p.news()).open === 1 && !(await p.locator('.tools').isVisible())) }
    await p.load(`${dir}/old.ico`); await p.order({ do: 'read', page: 1 }); await p.waitForTimeout(200); await p.order({ tool: 'Paint and retouch: Pencil: whole pixels' }); await p.order({ tool: 'color', value: '#00ff00' })
    const b = await p.locator('.leaf').boundingBox(), at = (x, y) => [b.x + ((x + 0.5) * b.width) / 16, b.y + ((y + 0.5) * b.height) / 16]
    ok('a small icon is shown large', b.width > 300, JSON.stringify(b)); await p.mouse.move(...at(2, 3)); await p.mouse.down(); await p.mouse.move(...at(7, 3), { steps: 3 }); await p.mouse.up(); await p.waitForTimeout(150); await p.screenshot({ path: `${dir}/out-pencil.txt.png` }); writeFileSync(`${dir}/out3-old.ico`, await p.store())
    await p.load(`${dir}/a.ppm`); await paint(p, '#ff0000'); for (const k of ['tif', 'tga', 'qoi', 'ico', 'png']) writeFileSync(`${dir}/out-copy.${k}`, await p.store(() => p.order({ tool: 'Save a copy as ' + k.toUpperCase() })))
}
try {
  const pages = await Promise.all([0, 1, 2, 3].map(() => start()))
  await Promise.all(pages.map((p, i) => (i || only ? each(p) : more(p).then(() => each(p)))))
  for (const p of pages) ok('no errors on the page', !p.problems.length, p.problems.join('\n').slice(0, 800))
} finally { await stop() }
process.exit(bad ? 1 : 0)
