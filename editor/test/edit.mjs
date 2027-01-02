// Opens every kind of file, saves it untouched, edits it by hand and as an agent would, and saves again.
//   python3 test/make.py DIR && node test/edit.mjs DIR && python3 test/check.py DIR
import { start, stop, mod } from './drive.mjs'
import { readFileSync, writeFileSync } from 'node:fs'
import { createRequire } from 'node:module'
const { writePsd } = createRequire(import.meta.url)('ag-psd')
const dir = process.argv[2], only = process.argv[3]
let bad = 0
const ok = (what, yes, more = '') => { if (!yes) { bad++; console.log('FAIL', what, more) } else console.log('ok  ', what) }
const put = (n, b) => writeFileSync(`${dir}/out-${n}`, b)
const jobs = {
  async text(p) {
    await untouched(p, 'old.py'); await p.keyboard.press(mod + '+End'); await p.keyboard.type('y = 2'); await p.keyboard.press('Enter')
    put('old.py', await p.store()); ok('old.py keeps its encoding and line ends', readFileSync(`${dir}/out-old.py`, 'latin1') === '# caf\xe9\r\nx = 1\r\nprint(x)\r\ny = 2\r\n')
    await p.order({ do: 'pick', text: 'x = 1' }); await p.order({ do: 'write', text: 'x = 9' }); ok('agent edits code', (await p.order({ do: 'read' })).text.includes('x = 9'))
  },
  async markdown(p) {
    await untouched(p, 'notes.md'); await p.order({ do: 'pick', text: 'two' }); await p.keyboard.press('End'); await p.keyboard.press('Enter'); await p.keyboard.type('three')
    const was = readFileSync(`${dir}/notes.md`, 'utf8'), now = (await p.store()).toString()
    ok('Markdown: one new item, everything else as it was', now === was.replace('* two\n', '* two\n* three\n'), JSON.stringify(now))
  },
  async word(p) {
    await untouched(p, 'report.docx')
    await p.order({ do: 'pick', text: 'nine' }); await p.keyboard.type('ten'); await p.keyboard.press(mod + '+b')
    await p.order({ do: 'pick', text: 'Second page.' }); await p.order({ tool: 'Italic' }); await p.order({ do: 'pick', end: true }); await p.keyboard.press('Enter'); await p.keyboard.type('Added by hand')
    const r = await p.order({ find: 'Pears', by: 'Plums' }); ok('agent replaces words', r.replaced === 1, JSON.stringify(r))
    put('report.docx', await p.store()); ok('agent reads a document', /Added by hand/.test((await p.order({ do: 'read' })).text))
    put('report.md', await p.store(() => p.order({ tool: 'Save a copy as MD' })))
  },
  /** OpenDocument only says that a look was changed, not from what, and nothing of a paragraph's layout. Rich Text gets neither, and no mark on a finished comment. */
  async review(p, e = 'docx') {
    const looks = (t) => (e === 'odt' ? t.replace(/\*/g, '') : t)
    await untouched(p, `review.${e}`); const read = () => p.order({ do: 'read' }), r = await read(), plain = r.text, mine = async () => (await read()).changes.filter((c) => c.who === 'Me').map((c) => c.kind + ':' + c.text).join('|')
    ok('four sheets, as in LibreOffice', r.pages === 4, r.pages); ok('comments, changes, headers are seen', r.comments.length === 2 && r.changes.length === 3 - (e === 'rtf') && r.headers.length >= 3, JSON.stringify(r).slice(0, 900))
    await p.order({ do: 'write', set: { track: true } }); await p.order({ do: 'pick', text: 'quick' }); await p.keyboard.type('slow')
    await p.order({ do: 'pick', text: 'lazy dog' }); await p.keyboard.press('ArrowRight'); for (let i = 0; i < 3; i++) await p.keyboard.press('Backspace')
    await p.keyboard.type('cat'); await p.keyboard.press('Backspace'); await p.keyboard.type('p'); await p.keyboard.press('Enter'); await p.keyboard.type('New')
    ok('typing is tracked', (await mine()) === 'deleted:quick|added:slow|added:cap\nNew|deleted:dog', await mine())
    await p.order({ do: 'pick', text: 'into the third' }); await p.keyboard.press('ArrowLeft'); await p.keyboard.press('Backspace'); await p.order({ do: 'pick', text: 'Kept' }); await p.keyboard.press(mod + '+i'); await p.keyboard.press(mod + '+e')
    ok('joins and looks are tracked', /deleted:\n\|paragraph layout:.*\|formatted:Kept$/.test(await mine()), await mine())
    await p.order({ do: 'write', text: 'jumps', set: { comment: 'Which verb?' }, who: 'Claude' }); await p.order({ do: 'write', id: 0, set: { reply: 'Yes, brown.' }, who: 'Claude' }); await p.order({ do: 'write', id: 1, set: { done: true } })
    await p.order({ do: 'write', set: { header: 'Secret {page} of {pages}' }, page: 2 }); put(`review.${e}`, await p.store())
    const seen = (await read()).changes.length; await p.load(`${dir}/out-review.${e}`, `r.${e}`); const b = await read()
    ok('everything comes back', b.changes.length === seen - ({ odt: 1, rtf: 2 }[e] ?? 0) && b.comments.length === 3 && b.comments[0].replies[0].who === 'Claude' && (e === 'rtf' || b.comments.some((c) => c.resolved)) && b.tracking && b.headers.some((x) => /Secret/.test(x.text)), JSON.stringify([seen, b.changes.length, b.comments, b.headers]))
    await p.order({ tool: 'Accept all changes' }); put(`accepted.${e}`, await p.store()); await p.keyboard.press(mod + '+z'); await p.waitForTimeout(100); await p.keyboard.press(mod + '+z'); await p.waitForTimeout(100)
    await p.order({ tool: 'Reject all changes' }); ok('rejected is what it was', looks((await read()).text).slice(0, 129) === looks(plain).slice(0, 129), (await read()).text.slice(0, 200))
    await p.order({ do: 'pick', text: 'Second paragraph' }); await p.keyboard.press('ArrowLeft'); await p.order({ tool: 'New section from here' }); await p.waitForTimeout(300); await p.order({ do: 'write', id: 2, set: { delete: true } })
    ok('a section starts a sheet', (await read()).pages === 5, (await read()).pages); await p.locator('.sheet').dblclick({ position: { x: 300, y: 60 } }); await p.keyboard.type('Typed '); await p.keyboard.press('Escape'); ok('a double click opens the header', (await read()).headers.some((x) => /Typed/.test(x.text)))
    put(`sections.${e}`, await p.store())
  },
  reviewodt: (p) => jobs.review(p, 'odt'),
  async reviewrtf(p) {
    await p.load(`${dir}/review.docx`, 'review.docx'); writeFileSync(`${dir}/review.rtf`, await p.store(() => p.order({ tool: 'Save a copy as RTF' }))); await jobs.review(p, 'rtf')
  },
  async look(p) {
    const clean = async () => { const n = await p.news(); return n.open === 1 && n.dirty === 0 && n.save === 0 }
    for (const [f, x, y] of [['book.xlsx', 300, 300], ['charts.xlsx', 700, 160], ['report.docx', 420, 300], ['deck.pptx', 700, 400]]) {
      await p.load(`${dir}/${f}`, f, true, true)
      const read = async () => JSON.stringify(await p.order(f.endsWith('xlsx') ? { do: 'read', range: 'A1:H20' } : { do: 'read' })); let was = ''; for (let i = 0; i < 20 && was !== (was = await read()) || i < 3; i++) await p.waitForTimeout(400) // formulas take a moment
      await p.mouse.click(x, y); await p.keyboard.type('abc'); await p.keyboard.press('Delete'); await p.keyboard.press('Enter'); await p.keyboard.press(mod + '+x'); await p.mouse.dblclick(x, y); await p.keyboard.type('d')
      await p.mouse.move(x, y); await p.mouse.down(); await p.mouse.move(x + 60, y + 60, { steps: 4 }); await p.mouse.up(); await p.waitForTimeout(200)
      ok(`${f} only looked at: no tools, no hand changes it`, (await clean()) && !(await p.locator('.bar').isVisible()) && (await read()) === was, await p.title())
      await p.tell({ look: false }); await p.waitForTimeout(300); ok(`${f} opens for editing in the same page, unchanged`, (await clean()) && (await p.locator('.bar').isVisible()) && (await read()) === was, await p.title())
    }
    const b64 = (f) => readFileSync(`${dir}/${f}`).toString('base64')
    for (const f of ['book.xlsx', 'deck.pptx', 'charts.xlsx', 'report.docx']) { await p.tell({ open: { name: f, light: true, look: true } }); await p.tell({ part: b64(f) }); await p.tell({ done: 1 }) }
    await p.waitForTimeout(1500); ok('files opened quickly one after another: the last one stands alone', (await p.locator('.stage > *').count()) === 1 && /Quarterly report/.test((await p.order({ do: 'read' })).text))
    await p.load(`${dir}/review.docx`, 'review.docx', true, true); ok('words with a comment stand in their line', (await p.evaluate(() => getComputedStyle(document.querySelector('.stage .note')).position)) === 'static')
  },
  async shown(p) {
    const at = `${dir}/shown/`, open = async (f) => { await p.load(at + f, f, true, true); const n = await p.news(); return n.open === 1 && n.dirty === 0 && n.save === 0 && (await p.order({ do: 'read' })) }
    for (const [f, want] of [['report.doc', /Quarterly report[^]*Sales were \*\*up\*\* this quarter, by nine percent\.[^]*- Apples[^]*- Build[^]*Oslo[^]*12[^]*Second page\./], ['bench.rtf', /Willow bench[^]*has \*\*three\*\* seats[^]*oak/], ['deck.ppt', /Quarterly review[^]*What we learned[^]*First point/], ['bench.odp', /Willow bench[^]*Three seats by the pond/],
      ['bench.vsdx', /Willow bench[^]*Pond/], ['bench.eml', /Willow bench notes[^]*Ana <ana@example\.com>[^]*The bench is dry now/], ['bench.msg', /Willow bench notes[^]*Ana <ana@example\.com>[^]*The bench is dry now/], ['bench.ttf', /The quick brown fox/], ['bench.otf', /The quick brown fox/]]) { const r = await open(f); ok(`${f} is shown`, want.test(r.text), JSON.stringify(r).slice(0, 400)) }
    const foot = () => p.locator('.foot span,.foot div').first().innerText(), fonts = {}; for (const e of ['ttf', 'otf', 'woff', 'woff2']) { await open(`bench.${e}`); fonts[e] = `${await p.locator('.face h1').innerText()}; ${await foot()}` }
    ok('a font says its name and how many characters it has, packed for the web or not', /^\S.+; Font, \d+ characters/.test(fonts.ttf) && !/Aa Bb Cc/.test(fonts.ttf) && fonts.woff === fonts.ttf && fonts.woff2 === fonts.ttf && /Font, \d+ characters/.test(fonts.otf), JSON.stringify(fonts))
    const sizes = {}; for (const [k, a] of [['own', 'width="40" height="30" viewBox="0 0 480 320"'], ['box', 'viewBox="0 0 480 320"'], ['share', 'width="100%" height="100%" viewBox="0,0,48.4,20"']]) { await p.tell({ open: { name: k + '.svg', light: true, look: true } }); await p.tell({ part: Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" ${a}><rect width="9" height="9"/></svg>`).toString('base64') }); await p.tell({ done: 1 }); await p.waitForTimeout(300); sizes[k] = await foot() }
    ok('a drawing says the size its file gives', /40 × 30/.test(sizes.own) && /480 × 320/.test(sizes.box) && /48 × 20/.test(sizes.share), JSON.stringify(sizes))
    const ink = async (q) => p.locator(q).first().evaluate((e) => { const c = document.createElement('canvas'), w = (c.width = e.naturalWidth || e.width), h = (c.height = e.naturalHeight || e.height), x = c.getContext('2d'); x.drawImage(e, 0, 0, w, h); return [[0.2, 0.3], [0.2, 0.9]].map(([a, b]) => [...x.getImageData(w * a, h * b, 1, 1).data].slice(0, 3)) })
    for (const f of ['bench.svg', 'bench.avif', 'bench.jxl', 'bench.exr', 'bench.ico']) { const r = await open(f), [sky, grass] = await ink('.hang img,.hang canvas'), near = (a, b) => a.every((v, i) => Math.abs(v - b[i]) < 9); ok(`${f} is shown in its own colors`, r && near(sky, [146, 196, 222]) && near(grass, [92, 148, 82]), JSON.stringify([sky, grass])) }
    { const r = await open('report.odt'), t = await p.evaluate(() => [...document.querySelectorAll('.ProseMirror p[data-list]')].map((e) => e.dataset.list + e.textContent).join()); ok('report.odt is shown', /Quarterly report[^]*Sales were \*\*up\*\* this[^]*Pears[^]*Build[^]*Oslo[^]*Second page\./.test(r.text) && r.headers[0].text === 'Private' && /Pears,1\.Plan,2\.Build$/.test(t), JSON.stringify([r, t]).slice(0, 900)) }
    for (const [f, a] of [['torn.ods', readFileSync(at + 'book.ods').subarray(0, 4000)], ['torn.odt', readFileSync(at + 'report.odt').subarray(0, 4000)], ['words.ods', Buffer.from('not a table')]]) { await p.tell({ open: { name: f, light: true, look: true } }); await p.tell({ part: a.toString('base64') }); await p.tell({ done: 1 }); await p.waitForTimeout(700); const t = await p.locator('body').innerText(); ok(`${f}, which is damaged, is refused in words`, /did not open\s+This file is damaged/.test(t), t.slice(0, 300)) }
    for (const f of ['book.xls', 'book.ods']) { const r = await open(f); ok(`${f} keeps its values and sheets`, r.values[1].join() === 'Rent,1,1200,$1,200.00,2026-02-15,Open' && r.sheets.join() === 'Budget,Data,Hidden', JSON.stringify(r).slice(0, 500)) }
    for (const [f, want] of [['bare.odt', /Quarterly report/], ['bare.odp', /Willow bench/], ['bare.ods', /Rent/], ['least.ods', /"Sheet1","Sheet2"[^]*Pond","12/]]) { const r = await open(f).catch((e) => e.message); ok(`${f}, with nothing but its contents, is shown`, want.test(JSON.stringify(r)), JSON.stringify(r).slice(0, 300)) }
    await open('report.doc'); ok('an old document keeps its looks', await p.evaluate(() => { const up = [...document.querySelectorAll('.ProseMirror span')].filter((e) => e.textContent === 'up').pop(), s = getComputedStyle(up); return s.fontWeight === '700' && s.color === 'rgb(192, 0, 0)' && [...document.querySelectorAll('.ProseMirror p[data-list]')].map((e) => e.dataset.list + e.textContent).join() === '•Apples,•Pears,1.Plan,2.Build' }))
    const f = await p.order({ find: 'quarter' }).catch((e) => e.message); ok('words are found in it', (f.of ?? f.found) === 2 || /quarter/i.test(await p.evaluate(() => String(getSelection()))), JSON.stringify(f))
    await open('bad.eml'); await p.waitForTimeout(200); ok('nothing in a letter runs', /Hello you/.test((await p.order({ do: 'read' })).text) && (await p.title()).startsWith('VE1'), await p.title()); p.problems = p.problems.filter((x) => !/Content Security Policy|sandboxed/.test(x))
    await p.load(at + 'broken.doc', 'broken.doc', true, true); ok('a broken file ends in a word or in what is left of it', /open=[12]/.test(await p.title())); p.problems = []
    await open('bench.svg'); await p.tell({ look: false }); await p.waitForTimeout(400); ok('an SVG is edited as text', /<svg/.test((await p.order({ do: 'read' })).text) && (await p.locator('.bar').isVisible()))
    { await p.load(at + 'deck.ppt', 'deck.ppt'); const same = (await p.store()).equals(readFileSync(at + 'deck.ppt')); await p.order({ do: 'write', page: 1, set: { add: 'text', x: 100, y: 100 }, text: 'Typed here' }); const b = await p.store(); put('deck-from-ppt.pptx', b); ok('an old presentation is the same when nothing changed and a new file beside it when something did', same && b[0] === 0x50 && b[1] === 0x4b) }
  },
  async font(p) {
    const at = `${dir}/shown/`, R = (t) => p.order({ do: 'read', text: t }), W = (set) => p.order({ do: 'write', set }), board = () => p.locator('.faceview canvas').boundingBox(), first = (d) => /^M(-?[\d.]+) (-?[\d.]+)/.exec(d).slice(1).map(Number)
    await p.load(at + 'bench.ttf'); ok('a font nobody changed is the same', (await p.store()).equals(readFileSync(at + 'bench.ttf')))
    await p.locator('.faceview canvas').focus(); await p.keyboard.press('e'); await p.keyboard.press('Enter'); const was = await R('e'); let c = await board(); await p.mouse.move(c.x + 5, c.y + 5)
    // The first point is drawn larger: found by what the editor says about it, moved by hand.
    const spot = await p.evaluate(() => { const c = document.querySelector('.faceview canvas'), x = c.getContext('2d'), w = c.width, h = c.height, d = x.getImageData(0, 0, w, h).data; for (let i = 0; i < d.length; i += 4) if (d[i] < 60 && d[i + 1] < 60 && d[i + 2] < 70 && d[i + 3] > 200) { let n = 0; for (let k = 0; k < 7; k++) { const j = i + k * w * 4 + 8; if (d[j] < 60 && d[j + 1] < 60) n++ } if (n === 7) return [((i / 4) % w) / devicePixelRatio, Math.floor(i / 4 / w) / devicePixelRatio + 3] } return null })
    await p.mouse.move(c.x + spot[0], c.y + spot[1]); await p.mouse.down(); await p.mouse.move(c.x + spot[0] + 30, c.y + spot[1] - 20, { steps: 4 }); await p.mouse.up(); const moved = await R('e'); ok('a point is moved by hand', moved.path !== was.path && moved.width === was.width, JSON.stringify([spot, was.path.slice(0, 80), moved.path.slice(0, 80)]))
    await p.keyboard.press(`${mod}+z`); ok('and back', (await R('e')).path === was.path); await p.keyboard.press(`${mod}+Shift+z`); ok('and forth', (await R('e')).path === moved.path); await p.keyboard.press(`${mod}+z`)
    const lines = (d) => d.split('Z').length - 1; await p.locator('[data-t=pen]').click(); for (const [x, y] of [[60, 200], [160, 200], [160, 120]]) await p.mouse.click(c.x + x, c.y + y); await p.keyboard.press('Enter'); const drew = await R('e'); ok('a shape is drawn with the pen', lines(drew.path) === lines(was.path) + 1, drew.path)
    await p.keyboard.press('Escape'); await p.mouse.dblclick(c.x + 110, c.y + 200); const more = await R('e'); ok('a double click on a line adds a point', more.path.length > drew.path.length && lines(more.path) === lines(drew.path), more.path); await p.keyboard.press('Delete'); ok('and Delete takes it away', (await R('e')).path === drew.path)
    await p.locator('[data-t=shape]').click(); await p.locator('.menu button').nth(1).click(); await p.mouse.move(c.x + 60, c.y + 40); await p.mouse.down(); await p.mouse.move(c.x + 130, c.y + 90, { steps: 3 }); await p.mouse.up(); ok('an ellipse is drawn', lines((await R('e')).path) === lines(was.path) + 2); await p.keyboard.press('Delete'); ok('and deleted, being picked', lines((await R('e')).path) === lines(was.path) + 1)
    const field = async (n, v) => { const i = p.locator(`.faceside input[aria-label="${n}"]`).first(); await i.fill(v); await i.press('Enter'); await i.blur() }; await field('Width', '1500'); await field('Space left', '100'); const wide = await R('e'); ok('width and space are set in the panel', wide.left === 100, JSON.stringify([wide.left, wide.width]))
    await p.locator('.faceside button', { hasText: 'All letters' }).click(); await field('First', 'T'); await field('Second', 'o'); await field('Space', '-120'); ok('so is the space of a pair', (await R('T')).pairs.some((q) => q.second === 'o' && q.space === -120)); await field('Family', 'Willow Hand'); await field('Designer', 'Ana')
    await p.waitForFunction(() => /^edited/.test(document.querySelector('.trying').style.fontFamily)); await p.waitForTimeout(400); const long = (t) => p.evaluate((t) => { const s = document.createElement('span'); s.style.cssText = `position:absolute;white-space:pre;font:100px ${document.querySelector('.trying').style.fontFamily.split(',')[0]}`; s.textContent = t; document.body.append(s); const w = s.getBoundingClientRect().width; s.remove(); return w }, t), T = await long('T'), o = await long('o'), To = await long('To'); ok('the line to try it shows the font as it is now', Math.abs(T + o - To - 12 * (1000 / (await p.order({ do: 'read' })).units)) < 1.5, JSON.stringify([T, o, To]))
    for (const e of ['ttf', 'otf', 'woff', 'woff2']) {
      if (e !== 'ttf') await p.load(at + `bench.${e}`); if (e !== 'ttf') { await W({ first: 'T', second: 'o', space: -120 }); await W({ family: 'Willow Hand', designer: 'Ana' }) }
      await W({ letter: 'x', path: 'M100 0L300 -700C400 -800 500 -800 600 -700L800 0Z', width: 900 }); await W({ add: '☃', path: 'M0 0H400V-400H0Z', width: 450 }); await W({ letter: 'l', slant: 10 }); await W({ letter: 'H', width: 2000 }); const r = await R('x'); ok(`${e}: a letter drawn by a program`, r.width === 900 && r.left === 100 && r.top > 700, JSON.stringify(r)); put(`font.${e}`, await p.store())
    }
    for (const e of ['woff', 'otf']) { await p.load(at + 'bench.otf'); const b = await p.store(() => p.order({ tool: `Save a copy as ${e === 'otf' ? 'WOFF2' : 'WOFF'}` })); ok(`a copy as ${e === 'otf' ? 'WOFF2' : 'WOFF'}`, b.subarray(0, 4).toString() === (e === 'otf' ? 'wOF2' : 'wOFF')) }
  },
  async sheet(p, e = 'xlsx') {
    await untouched(p, `book.${e}`); await p.waitForFunction(() => document.activeElement?.id); await p.keyboard.press('ArrowDown'); await p.keyboard.press('ArrowDown'); await p.keyboard.press('ArrowRight')
    await p.keyboard.insertText('40'); await p.keyboard.press('Enter'); await p.waitForTimeout(200); ok('text put in at once starts a cell', (await p.order({ do: 'read', range: 'B3:D3' })).values.join() === '40,14.5,$580.00', JSON.stringify(await p.order({ do: 'read', range: 'B3:D3' })))
    await p.locator('[data-t=undo]').click(); await p.waitForTimeout(150); ok('undone to the saved state is not a change', (await p.news()).dirty === 0); await p.locator('[data-t=redo]').click()
    await p.order({ do: 'pick', range: 'A3' }); await p.order({ tool: 'Insert rows above' }); await p.order({ do: 'write', range: 'A3', values: [['Water', 2, 30, '=B3*C3']] })
    await p.order({ do: 'pick', range: 'A3:D3' }); await p.order({ tool: 'Bold' }); await p.order({ tool: 'Fill or highlight', value: '#ffff00' })
    await p.order({ tool: 'New sheet' }); await p.order({ do: 'write', range: 'B2', values: [['=Budget!D7', 'x']] })
    const lack = await p.order({ tool: 'Rename this sheet' }).catch((e) => e.message); ok('a tool without its answers says what it needs', /n \(Name/.test(lack) || lack.did, lack); await p.order({ tool: 'Rename this sheet', answers: { n: 'Extra' } })
    put(`book.${e}`, await p.store()); if (e !== 'xlsx') return; put('book.csv', await p.store(() => p.order({ tool: 'Save a copy as CSV' })))
    await untouched(p, 'list.csv'); await p.order({ do: 'write', range: 'B2', values: [[2.75]] }); await p.waitForTimeout(100)
    ok('CSV: one field changes, the rest letter for letter', (await p.store()).toString() === readFileSync(`${dir}/list.csv`, 'utf8').replace('1.50', '2.75'))
  },
  async charts(p, e = 'xlsx') {
    await untouched(p, `charts.${e}`); await p.order({ do: 'write', range: 'A7', values: [['x']] }); put(`kept.${e}`, await p.store()); await p.order({ do: 'write', range: 'A7', values: [['']] })
    const over = async () => (await p.order({ do: 'read' })).over, c = (await over())[0]; ok('charts and pictures are seen', (await over()).map((x) => x.chart?.kind ?? x.kind).join() === 'column,bar,pie,area,scatter,radar,picture')
    await p.waitForTimeout(400); const b = await p.locator('.over').first().boundingBox(); await p.mouse.click(b.x + b.width - 30, b.y + b.height - 12); await p.locator('.sheetside input[type=text]').first().fill('New title'); await p.keyboard.press('Tab')
    await p.mouse.move(b.x + 20, b.y + 30); await p.mouse.down(); await p.mouse.move(b.x + 30, b.y + 60, { steps: 4 }); await p.mouse.move(b.x + 20, b.y + 110, { steps: 4 }); await p.mouse.up(); await p.waitForTimeout(150)
    const d = (await over())[0]; ok('a chart is renamed and moved by hand', d.chart.title === 'New title' && d.y - c.y === 80, JSON.stringify([d.chart.title, d.y - c.y]))
    const n = await p.order({ do: 'write', range: 'A1:C5', set: { kind: 'column', stack: 'stacked', title: 'By agent', labels: true, series: [{ color: '#00aa88' }] }, x: 60, y: 330 }); ok('an agent makes a chart', n.chart.title === 'By agent' && n.x === 60)
    await p.order({ do: 'write', id: (await over())[2].id, set: { kind: 'doughnut' } }); await p.order({ do: 'write', id: (await over())[6].id, set: { delete: true } })
    await p.order({ tool: 'Insert shape: Text box' }); await p.order({ do: 'write', id: (await over()).at(-1).id, set: { text: 'A note' } })
    await p.order({ do: 'pick', range: 'A2' }); await p.order({ tool: 'Insert rows above' }); ok('charts follow their cells', (await over())[0].chart.cells === 'A1:D6'); await p.order({ tool: 'Rename this sheet', answers: { n: 'Sold' } }); await p.order({ tool: 'Copy this sheet' }); await p.waitForTimeout(200)
    put(`charts.${e}`, await p.store()); await p.load(`${dir}/out-charts.${e}`, `c.${e}`); ok('charts come back', (await over()).at(-1).text === 'A note' && (await over()).length === 8, JSON.stringify(await over()))
  },
  sheetods: (p) => jobs.sheet(p, 'ods'),
  chartsods: (p) => jobs.charts(p, 'ods'),
  async pivots(p, e = 'xlsx') {
    await untouched(p, `pivots.${e}`); const all = async () => (await p.order({ do: 'read' })).pivots ?? [], cells = async (range, sheet = 'Pivot') => (await p.order({ do: 'read', range, sheet })).values.map((l) => l.join('|')).join('\n'), P = '.pivotside', wait = () => p.waitForTimeout(150)
    ok('pivot tables are seen', JSON.stringify((await all()).map((x) => [x.name, x.cells, x.rows.map((r) => r.part ?? r.field).join(), x.kept_as_it_is])) === '[["By region","A3:E7","Region",null],["By month","A10:C19","years,months",null]]', JSON.stringify(await all()))
    const was = await cells('A1:E9'); await p.order({ do: 'pick', sheet: 'Pivot', range: 'A3' }); await p.order({ tool: 'Refresh this pivot table' }); ok('working one out gives what Excel left', (await cells('A1:E9')) === was, await cells('A1:E9')); await tool(p, 'undo'); await wait(); ok('undone is the file again', (await p.news()).dirty === 0)
    await p.order({ do: 'write', sheet: 'Sales', range: 'D2', values: [[110]] }); await p.order({ do: 'pick', sheet: 'Sales', range: 'A1' }); await p.order({ tool: 'Insert rows above' }); await p.order({ tool: 'Rename this sheet', answers: { n: 'Sold goods' } })
    await p.order({ do: 'pick', sheet: 'Pivot', range: 'A1' }); await p.order({ tool: 'Insert rows above' }); ok('they follow rows and names', (await all())[0].cells === 'A4:E8' && (await all())[0].source === "'Sold goods'!A2:E10", JSON.stringify((await all())[0])); put(`pivotkept.${e}`, await p.store())
    await p.order({ do: 'pick', sheet: 'Pivot', range: 'B7' }); await wait(); await p.locator(`${P} button`, { hasText: 'Refresh' }).click(); await wait(); ok('refreshed by hand', (await cells('A6:E8')) === 'South|9|7|6|22\nNorth|113|4||117\nGrand Total|122|11|6|139', await cells('A6:E8'))
    await p.locator(`${P} .chip`, { hasText: 'Region' }).click(); await p.locator(`${P} .series .tickrow`, { hasText: 'East' }).click(); await wait(); ok('an item is let in', (await cells('A8:E9')) === 'East|12|15||27\nGrand Total|134|26|6|166', await cells('A8:E9'))
    await p.locator(`${P} .chip`, { hasText: 'Product' }).dragTo(p.locator(`${P} .zone`).nth(2), { targetPosition: { x: 20, y: 9 } }); await wait(); await wait(); const said = await p.locator('body').innerText(); ok('one table does not run over another', /reach into By month/.test(said), said.slice(-200)); await p.order({ do: 'pick', sheet: 'Pivot', range: 'A11' }); await p.order({ tool: 'Move this pivot table', answers: { c: 'H4' } }); ok('moved', (await all())[1].cells === 'H4:J13', (await all())[1].cells)
    await p.order({ do: 'pick', sheet: 'Pivot', range: 'A4' }); await wait(); await p.locator(`${P} .chip`, { hasText: 'Product' }).dragTo(p.locator(`${P} .zone`).nth(2), { targetPosition: { x: 20, y: 9 } }); await wait(); await wait(); ok('a field is dragged to the rows', (await cells('A4:B8')) === 'Row Labels|Sum of Units\nSouth|22\nApples|9\nPears|7\n(blank)|6', await cells('A4:B8'))
    await p.order({ do: 'pick', sheet: 'Pivot', range: 'B6' }); await p.keyboard.type('5'); await p.keyboard.press('Escape'); ok('typing over one is refused', (await cells('B6:B6')) === '9'); await p.order({ tool: 'Show the rows behind this number' }); ok('the rows behind a number', (await cells('A1:E3', null)) === 'Date|Region|Product|Units|Price\n2024-01-02|South|Apples|9|11.25\n||||', await cells('A1:E3', null))
    const src = "'Sold goods'!A2:E10", n = await p.order({ do: 'write', set: { pivot: { name: 'Mine', source: src, rows: ['Product'], columns: [{ field: 'Date', part: 'years' }], filters: [{ field: 'Region', only: ['North', 'South'] }], calculated: [{ name: 'Each', formula: '=Price/Units' }], values: ['Units', { field: 'Each', name: 'Per unit', format: '0.00' }, { field: 'Units', name: 'Share', as: 'percentOfCol' }], layout: 'tabular', look: 'Medium, green' } } })
    ok('an agent makes one', (await cells('A1:J8', n.sheet)).split('\n').slice(2, 8).join('\n') === '|Years (Date)|Values|||||||\n|2023|||2024|||Total Sum of Units|Total Per unit|Total Share\nProduct|Sum of Units|Per unit|Share|Sum of Units|Per unit|Share|||\nApples|110|0.11|90.91%|12|1.25|66.67%|122|0.23|87.77%\nPears|11|1.25|9.09%|||0.00%|11|1.25|7.91%\n(blank)|||0.00%|6|1.25|33.33%|6|1.25|4.32%', await cells('A1:J8', n.sheet))
    const no = await p.order({ do: 'write', set: { pivot: { source: src, rows: ['Colour'] } } }).catch((e) => e.message); ok('a wrong field is said', /no field "Colour"\. The fields are Date/.test(no), no); await p.order({ do: 'write', id: n.id, set: { pivot: { columns: [], values: ['Units'], rows: [{ field: 'Units' }], steps: { Units: 50 } } } })
    await p.order({ do: 'write', set: { pivot: { name: 'Short', source: src, rows: ['Region'], values: ['Units'] } } }); await p.order({ do: 'write', id: (await all()).at(-1).id, set: { pivot: { delete: true } } }); put(`pivots.${e}`, await p.store()); const shown = JSON.stringify((await all()).map((x) => ({ ...x, id: 0 }))), v = await cells('A1:J14'); await p.load(`${dir}/out-pivots.${e}`, `p.${e}`); const like = (x) => (e === 'ods' ? x.replace(/,"calculated":\[[^\]]*\]/g, '').replace(',"Each"]', ']') : x).replaceAll(',"sort":"up"', ''); ok('all of it comes back', like(JSON.stringify((await all()).map((x) => ({ ...x, id: 0 })))) === like(shown) && (await cells('A1:J14')) === v, shown + '\n' + JSON.stringify(await all()))
    await p.order({ tool: 'Refresh all pivot tables' }); ok('and is worked out the same', (await cells('A1:J14')) === v, await cells('A1:J14'))
  },
  /** From a copy Vein makes of the Excel file, which shows that too. */
  async pivotsods(p) { await p.load(`${dir}/pivots.xlsx`, 'p.xlsx'); writeFileSync(`${dir}/pivots.ods`, await p.store(() => p.order({ tool: 'Save a copy as ODS' }))); await jobs.pivots(p, 'ods') },
  async picture(p) {
    await untouched(p, 'pic.png'); const b = await p.locator('.leaf').boundingBox()
    await tool(p, 'pen'); await drag(p, b.x + 60, b.y + 60, b.x + 200, b.y + 120); await tool(p, 'text'); await p.mouse.click(b.x + 80, b.y + 250); await p.waitForTimeout(80); await p.keyboard.type('Hello there'); await p.keyboard.press('Escape')
    await p.order({ do: 'pick', x: 300, y: 200, w: 300, h: 200 }); await p.keyboard.press('Delete'); await p.keyboard.press('Escape')
    await p.order({ tool: 'Adjust colors', answers: { saturation: '-100' } }); put('pic.png', await p.store())
    for (const f of ['PSD', 'PDF', 'GIF', 'BMP', 'JPG', 'WEBP']) put('pic.' + f.toLowerCase(), await p.store(() => p.order({ tool: 'Save a copy as ' + f })))
    await p.load(`${dir}/out-pic.psd`, 'a.psd'); ok('layers come back from Photoshop files', (await p.order({ do: 'read' })).things.length === 3)
    const t = (await p.order({ do: 'read' })).things.find((x) => x.name === 'Text'); await p.order({ do: 'write', id: t.id, set: { x: t.x + 100 } }); put('moved.psd', await p.store())
    await untouched(p, 'cam.jpg'); await p.order({ tool: 'Rotate: Right' }); await p.waitForTimeout(150); put('cam.jpg', await p.store())
  },
  async layers(p) {
    await p.load(`${dir}/scene.png`, 'scene.png'); await p.waitForTimeout(300); const b = await p.locator('.leaf').boundingBox(), z = b.width / 900, things = async () => (await p.order({ do: 'read' })).things
    await p.order({ do: 'pick', x: 140, y: 340, w: 200, h: 90 }); await p.order({ tool: 'Fill the area from its surroundings' }); await p.order({ do: 'write', set: { stroke: { kind: 'heal', size: 70, points: [[440, 270], [450, 280]] } } }); put('mended.png', await p.store())
    await p.keyboard.press(mod + '+m'); await p.waitForTimeout(200); const c = await p.locator('.tone canvas').boundingBox(); await drag(p, c.x + c.width * 0.5, c.y + c.height * 0.5, c.x + c.width * 0.4, c.y + c.height * 0.3)
    ok('a curve is pulled by hand', (await things()).at(-1).fix.channels[0].length === 3)
    await p.order({ do: 'write', set: { fix: { type: 'levels', black: 40, white: 210, gamma: 1.2 } } }); await p.order({ do: 'pick', x: 0, y: 0, w: 450, h: 600 }); await p.order({ do: 'write', set: { fix: { type: 'hue/saturation', master: { hue: 120 } } } }); ok('an area becomes the mask', (await things()).at(-1).mask === 'on')
    await p.order({ do: 'pick', id: (await things())[0].id }); await p.order({ tool: 'Mask: show everything' }); await p.waitForTimeout(100); await p.order({ tool: 'Line width: 80 px' }); await drag(p, b.x + 700 * z, b.y + 60 * z, b.x + 860 * z, b.y + 60 * z)
    await p.order({ do: 'write', x: 300, y: 100, w: 300, size: 90, text: 'Styled', color: '#ffffff' }); await p.order({ tool: 'Shadow', answers: { color: '#000000', opacity: '80' } }); await p.order({ tool: 'Outline', answers: { color: '#cc0000', size: '5' } })
    put('layers.psd', await p.store(() => p.order({ tool: 'Save a copy as PSD' }))); put('layers.png', await p.store())
    await p.load(`${dir}/out-layers.psd`, 'l.psd'); await p.waitForTimeout(200); const t = await things(); ok('adjustment layers, masks and styles come back', t.map((x) => x.fix?.type ?? x.kind).join() === 'image,curves,levels,hue/saturation,image' && t[0].mask === 'on' && t[4].style.stroke[0].size.value === 5, JSON.stringify(t.map((x) => x.name)))
    put('again.png', await p.store(() => p.order({ tool: 'Save a copy as PNG' }))); await p.order({ do: 'write', id: t[2].id, set: { fix: { gamma: 2 } } }); put('layers2.psd', await p.store())
  },
  // What real files are full of, and what is easily drawn wrong or lost.
  async edges(p) {
    const read = (q = {}) => p.order({ do: 'read', ...q }), cells = async (range, sheet) => (await read({ range, sheet })).values.map((r) => r.join('|')).join('\n')
    await untouched(p, 'edges.docx'); const t = (await read()).text
    ok('Word: words inside boxes, tags and fields are read', ['Before Boxed words after.', 'Contents block', 'In Oslo today.', 'Left\tRight', 'Tick ☒ done', '1 May 2020', 'A word with a comment on it.'].every((x) => t.includes(x)), t)
    const scroll = await p.evaluate(() => [...document.querySelectorAll('.ProseMirror p *')].filter((e) => /auto|scroll/.test(getComputedStyle(e).overflowY)).length)
    ok('Word: a commented word is no scroll box', scroll === 0, scroll); ok('Word: a formula is drawn', (await p.locator('.ProseMirror math').count()) === 1); ok('Word: hidden words stay hidden', !(await p.locator('.ProseMirror').getByText('Hidden words').isVisible()))
    ok('Word: joined cells', (await p.locator('.ProseMirror td[rowspan="2"]').count()) === 1); await p.order({ find: 'Plain start.', by: 'Changed start.' }); put('edges.docx', await p.store())

    await untouched(p, 'edges.xlsx'); let v = ''; for (let i = 0; i < 40; i++) { v = await cells('A1:A11'); if (/\n40$/.test(v)) break; await p.waitForTimeout(50) }
    ok('Excel: zeros, errors, names and long numbers', v === ['007', '#DIV/0!', '007x', '1234567.891', '0.3', 'TRUE', '60', 'line one', 'line two', '1e5', '#N/A', '40'].join('\n'), JSON.stringify(v)); ok('Excel: far cells', (await cells('A200:A200')) === 'far down' && (await cells('AZ3:AZ3')) === 'far right')
    await p.order({ do: 'write', range: 'A300', values: [['past the end']] }); ok('Excel: the grid grows', (await cells('A300:A300')) === 'past the end'); put('edges.xlsx', await p.store())

    await untouched(p, 'edges.csv'); ok('CSV: zeros, quotes and long numbers stay', (await cells('A2:C5')) === '007|Bolt; long|1,50\n010|Said "hi"|2\n||\n0123456789012345678|x|', await cells('A2:C5')); await p.order({ do: 'write', range: 'B5', values: [['y;z']] })
    const csv = (await p.store()).toString(); ok('CSV: one cell changed, the rest to the letter', csv === readFileSync(`${dir}/edges.csv`, 'utf8').replace('678;x;', '678;"y;z";'), JSON.stringify(csv))
    await untouched(p, 'odd.pdf'); await p.order({ do: 'write', page: 1, x: 20, y: 20, text: 'Added' }); put('odd.pdf', await p.store())
  },
  async photoshop(p) {
    const img = (w, h, c, a = 255) => { const data = new Uint8ClampedArray(w * h * 4); for (let i = 0; i < data.length; i += 4) data.set([...c, a], i); return { width: w, height: h, data } }
    const gray = (w, h, f) => { const m = img(w, h, [0, 0, 0]); for (let i = 0; i < w * h; i++) m.data.fill(f(i % w, (i / w) | 0) ? 255 : 0, i * 4, i * 4 + 3); return m }, box = (x, y, w, h, c, more = {}) => ({ name: 'box', left: x, top: y, right: x + w, bottom: y + h, imageData: img(w, h, c), ...more })
    const path = (x, y, u, v, operation = 'combine') => ({ open: false, operation, fillRule: 'even-odd', knots: [[x, y], [u, y], [u, v], [x, v]].map(([a, b]) => ({ linked: false, points: [a, b, a, b, a, b] })) }), px = (value) => ({ units: 'Pixels', value })
    const base = box(0, 0, 200, 100, [255, 255, 255], { name: 'white' }), R = [255, 0, 0], B = [0, 0, 255]
    // Draws the layers, not the picture stored with them: a change makes sure of that.
    const seen = async (children, name, seenAt, more = {}) => {
      writeFileSync(`${dir}/${name}.psd`, Buffer.from(writePsd({ width: 200, height: 100, children, imageData: img(200, 100, [1, 2, 3]), ...more }, { noBackground: true })))
      await p.load(`${dir}/${name}.psd`); const first = await dots(await p.store(() => p.order({ tool: 'Save a copy as PNG' })), [[0, 0]]); ok(name + ': opens as the program that made it showed it', first[0] === '1,2,3', first[0])
      await p.order({ do: 'write', id: (await p.order({ do: 'read' })).things[0].id, set: {} }); await p.waitForTimeout(100)
      const got = await dots(await p.store(() => p.order({ tool: 'Save a copy as PNG' })), seenAt.map(([x, y]) => [x, y])), bad = seenAt.map(([x, y, c], i) => [`${x},${y}`, c, got[i]]).filter(([, c, g]) => c.split(',').some((q, i) => Math.abs(+q - +g.split(',')[i]) > 3)); ok(name + ': layers drawn as Photoshop does', !bad.length, JSON.stringify(bad)); return got
    }
    const dots = (png, list) => p.evaluate(async ([b, l]) => { const i = await createImageBitmap(new Blob([Uint8Array.from(atob(b), (c) => c.charCodeAt(0))])), c = document.createElement('canvas'); c.width = i.width; c.height = i.height; const g = c.getContext('2d'); g.drawImage(i, 0, 0); return l.map(([x, y]) => [...g.getImageData(x, y, 1, 1).data].slice(0, 3).join()) }, [png.toString('base64'), list])
    await seen([base, { name: 'half', opacity: 0.5, blendMode: 'normal', children: [box(10, 10, 60, 60, R), box(40, 10, 60, 60, B)] }, { name: 'multiplied', blendMode: 'multiply', children: [box(120, 10, 40, 40, [128, 128, 128])] }, { name: 'nothing in it', children: [] }], 'groups', [[20, 20, '255,128,128'], [50, 20, '128,128,255'], [130, 20, '128,128,128'], [190, 90, '255,255,255']])
    const mask = { left: 0, top: 0, right: 200, bottom: 100, defaultColor: 0, imageData: gray(200, 100, (x) => x < 50) }
    await seen([base, { name: 'masked', blendMode: 'pass through', mask, children: [box(0, 0, 100, 40, R)] }, box(100, 0, 100, 40, B, { mask: { ...mask, defaultColor: 0, imageData: gray(200, 100, (x) => x > 150), userMaskDensity: 0.5 } }), box(0, 50, 200, 50, [0, 128, 0], { vectorMask: { paths: [path(20, 60, 80, 90), path(40, 70, 60, 80, 'subtract')] } })], 'masks', [[20, 20, '255,0,0'], [70, 20, '255,255,255'], [180, 20, '0,0,255'], [120, 20, '128,128,255'], [30, 65, '0,128,0'], [50, 75, '255,255,255'], [100, 75, '255,255,255']])
    const stops = { type: 'solid', name: 'g', smoothness: 1, colorStops: [{ color: { r: 0, g: 0, b: 0 }, location: 0, midpoint: 0.5 }, { color: { r: 255, g: 255, b: 255 }, location: 1, midpoint: 0.5 }], opacityStops: [{ opacity: 1, location: 0, midpoint: 0.5 }, { opacity: 1, location: 1, midpoint: 0.5 }] }
    await seen([base, { name: 'color', vectorFill: { type: 'color', color: { r: 0, g: 200, b: 0 } }, vectorMask: { paths: [path(10, 10, 60, 40)] } }, { name: 'gradient', vectorFill: { ...stops, style: 'linear', angle: 0, scale: 1 }, vectorMask: { paths: [path(100, 0, 200, 50)] } }, box(10, 60, 80, 30, [90, 90, 90], { effects: { gradientOverlay: [{ enabled: true, blendMode: 'normal', opacity: 1, gradient: stops, type: 'linear', angle: 90, scale: 1, align: true }] } })], 'fills', [[30, 20, '0,200,0'], [70, 20, '255,255,255'], [150, 20, '129,129,129'], [102, 20, '6,6,6'], [50, 61, '242,242,242'], [50, 88, '13,13,13']])
    await seen([base, box(0, 0, 200, 50, [200, 100, 50]), box(0, 0, 50, 50, [100, 200, 30], { blendMode: 'linear burn' }), box(50, 0, 50, 50, [100, 200, 30], { blendMode: 'vivid light' }), box(100, 0, 50, 50, [100, 200, 30], { blendMode: 'subtract' }), box(150, 0, 50, 50, [100, 200, 30], { blendMode: 'pin light' }), box(20, 60, 40, 30, R, { fillOpacity: 0, effects: { stroke: [{ enabled: true, position: 'outside', fillType: 'color', blendMode: 'normal', opacity: 1, size: px(4), color: { r: 0, g: 0, b: 255 } }] } }), box(100, 60, 40, 30, B, { fillOpacity: 0.5 })], 'blends', [[20, 20, '45,45,0'], [70, 20, '185,232,0'], [120, 20, '100,0,20'], [170, 20, '200,145,50'], [40, 75, '255,255,255'], [18, 75, '0,0,255'], [120, 75, '128,128,255']])
    const l = (await p.order({ do: 'read' })).things; await p.order({ do: 'write', id: l[3].id, set: { opacity: 0.8 } }); await p.order({ do: 'write', id: l[7].id, set: { x: 110 } }); put('blends.psd', await p.store())
    // A page made smaller takes the masks of its groups along, also in the file.
    await p.load(`${dir}/masks.psd`); await p.order({ do: 'pick', x: 30, y: 0, w: 100, h: 100 }); await p.order({ tool: 'Crop to the area' }); await p.waitForTimeout(150); const spots = [[10, 20], [30, 20], [90, 20], [0, 65]], a = await dots(await p.store(() => p.order({ tool: 'Save a copy as PNG' })), spots); put('cropped.psd', await p.store())
    await p.load(`${dir}/out-cropped.psd`, 'c.psd'); await p.order({ do: 'write', id: (await p.order({ do: 'read' })).things[0].id, set: {} }); const z = await dots(await p.store(() => p.order({ tool: 'Save a copy as PNG' })), spots); ok('a cropped page keeps the masks of groups in place', a.join(' ') === '255,0,0 255,255,255 128,128,255 0,128,0' && z.join() === a.join(), a.join(' ') + ' / ' + z.join(' '))
    await p.load(`${dir}/groups.psd`); await p.order({ tool: 'New empty layer' }); put('groups.psd', await p.store())
  },
  async pdf(p) {
    await untouched(p, 'form.pdf'); await p.waitForTimeout(500); const b = await p.locator('.leaf').first().boundingBox(), z = b.width / 612
    await tool(p, 'text'); await p.mouse.click(b.x + 330 * z, b.y + 90 * z); await p.waitForTimeout(80); await p.keyboard.type('Typed on top\nsecond line'); await p.keyboard.press('Escape')
    await drag(p, b.x + 74 * z, b.y + 128 * z, b.x + 300 * z, b.y + 130 * z); await tool(p, 'marker'); await tool(p, 'pen'); await drag(p, b.x + 400 * z, b.y + 200 * z, b.x + 500 * z, b.y + 240 * z)
    await p.locator('[data-f=name]').fill('A. Tenant'); await p.keyboard.press('Tab'); await p.order({ do: 'write', field: 'agree', value: 'Yes' }); await p.order({ do: 'write', field: 'state', value: 'California' })
    put('form.pdf', await p.store())
    await p.order({ do: 'read', page: 2 }); await p.waitForTimeout(300); await tool(p, 'shape'); await p.locator('.menu button', { hasText: 'Cover' }).click(); const c = await p.locator('.leaf').nth(1).boundingBox(); await drag(p, c.x + 140 * z, c.y + 75 * z, c.x + 270 * z, c.y + 100 * z)
    await p.order({ tool: 'Black out for good under the covers on this page', answers: { yes: '1' } })
    await p.order({ do: 'write', page: 3, x: 100, y: 100, text: 'On the turned page' }); await p.keyboard.press('Escape'); await p.order({ tool: 'Rotate: Right' }); await p.waitForTimeout(200); await p.order({ tool: 'Move this page up' })
    put('moved.pdf', await p.store())
    await p.load(`${dir}/out-form.pdf`, 'f.pdf'); await p.waitForTimeout(400); const r = await p.order({ do: 'read', page: 1 }); ok('what was added can be edited again', r.things.some((t) => t.text === 'Typed on top\nsecond line') && r.fields.find((f) => f.name === 'name').value === 'A. Tenant', JSON.stringify(r.things))
    ok('find counts words in a PDF', (await p.order({ find: 'tenant' })).found === 12)
    await p.order({ do: 'pick', text: 'Typed on top\nsecond line' }); await p.order({ tool: 'Delete' }); await p.order({ tool: 'Set a password', answers: { p: 'pw' } }); put('locked.pdf', await p.store())
  },
  async words(p) {
    await untouched(p, 'words.pdf'); await p.waitForTimeout(500)
    const list = async () => (await p.order({ do: 'read', page: 1 })).words, one = async (s) => (await list()).find((w) => w.text.includes(s)), change = async (s, t, set) => { const w = await one(s); return p.order({ do: 'write', page: 1, id: w.id, text: t === undefined ? t : t && w.text.replace(s, t), set }) }
    ok('lines of a paragraph are one text', /^The quarterly report .* It ends here\.$/.test((await one('It ends')).text)); ok('columns stay apart', (await list()).some((w) => w.text === 'Apples     3.50'))
    const b = await p.locator('.leaf').first().boundingBox(), z = b.width / 612
    await p.mouse.dblclick(b.x + 186 * z, b.y + 68 * z); await p.waitForSelector('.words'); await p.waitForTimeout(100); await p.keyboard.type('many of our own and several rented'); await p.mouse.click(b.x + 560 * z, b.y + 700 * z); await p.waitForTimeout(700)
    ok('a double click changes words', !!(await one('and that many of our own and several rented northern'))); await p.order({ tool: 'Undo' }); await p.waitForTimeout(200); ok('undone', !!(await one('and that the northern offices did better than anyone had planned at the start of the year. It ends'))); await p.order({ tool: 'Redo' })
    await change('Inside a form', 'Outside a form'); await change('Turned words', 'Turned words № 5'); await change('Pears', undefined, { x: 200, bold: true, color: '#cc0000' }); await change('Item      Price', '')
    ok('replaced everywhere', (await p.order({ find: 'northern', by: 'southern' })).replaced === 2); ok('found after the change', (await p.order({ find: 'southern' })).found === 2 && (await p.order({ find: 'northern' })).found === 0)
    put('words.pdf', await p.store())
    await p.load(`${dir}/offer.pdf`, 'offer.pdf'); await p.waitForTimeout(400); await p.order({ find: 'trees', by: 'roses' }); await change('4,200 euros', '2,400 euros'); put('offer.pdf', await p.store())
  },
  // Covered by other windows a page gets no turns to draw, and nobody has clicked in it. A workbook must be drawn all the same.
  async covered(p) {
    await p.evaluate(() => { window.took = 0; addEventListener('focusin', () => { window.took++ }, true) })
    for (const look of [true, false]) for (const f of ['report.docx', 'book.xlsx']) {
      await p.load(`${dir}/${f}`, f, true, look)
      const seen = () => p.evaluate(() => { const c = [...document.querySelectorAll('.grid canvas')].sort((a, b) => b.width * b.height - a.width * a.height)[0]; if (document.querySelector('[data-u-comp^=workbench-skeleton]') || !c || c.width < 300) return 0; const d = c.getContext('2d').getImageData(60, 0, 300, 200).data; let n = 0; for (let i = 0; i < d.length; i += 4) if (d[i + 3] === 255 && d[i] < 60 && d[i + 1] < 90) n++; return n })
      if (f === 'book.xlsx') { let n = 0; for (let i = 0; i < 40 && n < 2000; i++) { n = await seen(); await p.waitForTimeout(100) } ok(`${f} is drawn in a covered page, ${look ? 'only looked at' : 'edited'}`, n > 2000, n) }
      if (look) { await p.waitForTimeout(500); ok(`${f} only looked at leaves the keyboard alone`, (await p.evaluate(() => window.took)) === 0 && (await p.evaluate(() => document.activeElement === document.body))) }
    }
  },
  // A grid nobody touches must not keep the processor busy, and must wake at once for a change that comes without a key or the pointer.
  async rest(p) {
    await p.evaluate(() => { const next = window.requestAnimationFrame; window.turns = 0; window.requestAnimationFrame = (f) => { window.turns++; return next(f) } })
    for (const look of [true, false]) {
      await p.load(`${dir}/book.xlsx`, 'book.xlsx', true, look, 7000)
      const n = await p.evaluate(async () => { window.turns = 0; await new Promise((ok) => setTimeout(ok, 2000)); return window.turns }); ok(`a workbook ${look ? 'only looked at' : 'being edited'} rests once it is drawn`, n < 30, `${n} frames in 2 s`)
    }
    const grid = () => p.evaluate(() => { const c = [...document.querySelectorAll('.grid canvas')].sort((a, b) => b.width * b.height - a.width * a.height)[0], d = c.getContext('2d').getImageData(0, 0, c.width, c.height).data; let h = 0; for (let i = 0; i < d.length; i += 4) h = (h * 31 + d[i] + d[i + 1] * 7 + d[i + 2] * 13) | 0; return h })
    const was = await grid(); await p.order({ do: 'write', range: 'A1', values: [['Awake']] }); await p.waitForTimeout(150); ok('a change by an agent shows at once', (await grid()) !== was)
  },
  async slides(p, e = 'pptx') {
    await untouched(p, `deck.${e}`); const read = (n) => p.order({ do: 'read', page: n }), P = async (x, y) => { const b = await p.locator('.spread').boundingBox(), k = b.width / 1280; return [b.x + x * k, b.y + y * k] }, slide = (n) => p.locator('.thumb').nth(n - 1).click(), named = async (s, n) => (await read(n)).things.find((t) => t.name === s)
    const pull = async (a, b) => drag(p, ...(await P(...a)), ...(await P(...b)))
    // Words by hand, in a title and in the points under it.
    await p.mouse.dblclick(...(await P(480, 300))); await p.keyboard.press(mod + '+a'); await p.keyboard.type('Yearly review'); await p.keyboard.press('Escape'); ok('a title is typed', (await read(1)).things[0].text === 'Yearly review', JSON.stringify((await read(1)).things))
    await p.locator('.deck .said').fill('Say hello twice.'); await slide(2)
    await p.mouse.dblclick(...(await P(200, 445))); await p.keyboard.press('End'); await p.keyboard.press('Enter'); await p.keyboard.type('Third point'); await p.keyboard.press('Enter'); await p.keyboard.press('Tab'); await p.keyboard.type('With '); await p.keyboard.press(mod + '+b'); await p.keyboard.type('weight'); await p.keyboard.press('Escape')
    ok('points are typed', /Second point\nThird point\nWith weight\nBold red large/.test((await read(2)).things[1].text), (await read(2)).things[1].text)
    // Moving, sizing, turning; undo goes back one drag at a time.
    await slide(3); await pull([190, 60], [290, 60]); let a = await named('Rounded Rectangle 1', 3); ok('dragged', Math.abs(a.x - 148) < 6 && a.y === 48, JSON.stringify(a)); await p.keyboard.press(mod + '+z'); ok('one undo puts it back', (await named('Rounded Rectangle 1', 3)).x === 48)
    await p.mouse.click(...(await P(190, 60))); const g = await p.locator('.grip.se').boundingBox(); await drag(p, g.x + 5, g.y + 5, g.x + 45, g.y + 37); a = await named('Rounded Rectangle 1', 3); ok('made larger', a.x === 48 && a.w > 330 && a.h > 145, JSON.stringify(a)); await p.keyboard.type('Typed in'); await p.keyboard.press('Escape'); ok('typing goes into the picked shape', (await named('Rounded Rectangle 1', 3)).text === 'Typed in')
    await p.locator('.look [aria-label="Theme color accent2"]').first().click(); await tool(p, 'shape').catch(() => {}); await p.keyboard.press('Escape'); await p.keyboard.press('Escape')
    await p.order({ tool: 'Shapes', value: 'heart' }).catch(() => {}); await p.keyboard.press('Escape')
    await p.keyboard.press('Escape'); await tool(p, 'text'); await p.mouse.click(...(await P(900, 600))); await p.keyboard.type('A new text box'); await p.keyboard.press('Escape'); ok('a text box is made with a click', (await read(3)).things.some((t) => t.text === 'A new text box'), JSON.stringify((await read(3)).things.map((t) => t.text)))
    await p.keyboard.press('Escape'); await p.keyboard.press(mod + '+a'); const n = (await read(3)).things.length; await p.keyboard.press(mod + '+g'); ok('grouped', (await read(3)).things.length === 1 && (await read(3)).things[0].inside.length === n); await p.keyboard.press(mod + '+Shift+g'); ok('ungrouped', (await read(3)).things.length === n)
    // A table and its cells.
    await slide(4); await p.mouse.click(...(await P(150, 440))); await p.mouse.click(...(await P(150, 440))); await p.keyboard.type('Oslo'); await p.keyboard.press('Tab'); await p.keyboard.press(mod + '+a'); await p.keyboard.type('77'); await p.keyboard.press('Escape'); await p.keyboard.press('Escape')
    const t = async () => (await read(4)).things.find((q) => q.kind === 'table').cells; ok('cells are typed in', (await t())[4].slice(0, 2).join() === '0Oslo,77', JSON.stringify(await t()))
    await p.locator('.look button', { hasText: 'Row below' }).click(); ok('a row is added', (await t()).length === 6)
    // A chart gets other numbers through its small sheet.
    await slide(5); await p.mouse.dblclick(...(await P(300, 160))); await p.locator('.cells [aria-label="Row 2, column 2"]').fill('40'); await p.locator('.box .main').click(); ok('a chart takes a new number', (await read(5)).things[0].chart.rows[1][1] === 40, JSON.stringify((await read(5)).things[0]))
    await p.keyboard.press('Escape'); await p.keyboard.press(mod + '+m'); ok('a new slide', (await read()).pages === 6); await p.waitForTimeout(100); await p.keyboard.press(mod + '+z'); ok('taken back', (await read()).pages === 5)
    await slide(1); await p.keyboard.press(mod + '+d'); ok('a slide is doubled', (await read()).pages === 6)
    put(`hand.${e}`, await p.store()); await p.screenshot({ path: `${dir}/${e === 'odp' ? 'odp' : 'deck'}-seen.png` })
    await p.load(`${dir}/out-hand.${e}`, `deck.${e}`); ok('opens again as it was', (await read()).pages === 6 && (await read(1)).notes === 'Say hello twice.' && (await p.store()).equals(readFileSync(`${dir}/out-hand.${e}`)))
    await p.keyboard.press('F5'); await p.waitForSelector('.show'); await p.waitForTimeout(200); await p.keyboard.press('ArrowRight'); await p.waitForTimeout(200); await p.screenshot({ path: `${dir}/deck-show.png` }); await p.keyboard.press('Escape'); ok('the show ends', !(await p.locator('.show').count()))
  },
  // Spoken words come in the way `voice.blood` sends them: it asks where the cursor is, then types.
  async dictate(p) {
    const js = JSON.parse(readFileSync(new URL('../../voice.blood', import.meta.url), 'utf8').match(/CURSOR_JS: str = (".*")/)[1]), cdp = await p.context().newCDPSession(p)
    const { frameTree } = await cdp.send('Page.getFrameTree'), { executionContextId } = await cdp.send('Page.createIsolatedWorld', { frameId: frameTree.frame.id })
    const at = async (first) => JSON.parse((await cdp.send('Runtime.evaluate', { contextId: executionContextId, returnByValue: true, expression: js.replace('FIRST', first ? "'1'" : "''") })).result.value)
    const say = async (text) => { await cdp.send('Input.insertText', { text }); await p.waitForTimeout(200) }
    const S = new URL('samples/', import.meta.url).pathname
    await p.load(S + 'book.xlsx', undefined, true, false, 900); let c = await at(true); ok('a picked cell takes words', c.edit && c.line && c.before === '', JSON.stringify(c))
    await say('Hello there.'); c = await at(false); ok('a cell knows its last letter', c.before === '.', JSON.stringify(c)); await say(' Second one.'); await p.keyboard.press('Enter'); await p.waitForTimeout(200)
    ok('words are in the cell', (await p.order({ do: 'read', range: 'A1:A1' })).values[0][0] === 'Hello there. Second one.')
    await p.load(S + 'book.xlsx', undefined, true, true); ok('a file only looked at takes none', (await at(true)).locked === true)
    await p.load(S + 'report.docx'); c = await at(true); ok('a letter takes words', c.edit && !c.line && !c.locked, JSON.stringify(c)); await say('Spoken. '); ok('words are in the letter', (await p.order({ do: 'read' })).text.startsWith('Spoken. '))
    await p.load(S + 'deck.pptx'); const r = await p.locator('.deck .mid .table').first().boundingBox(); await p.mouse.click(r.x + r.width / 2, r.y + r.height / 2 - 60); await p.waitForTimeout(200)
    c = await at(true); ok('a picked shape opens for words', c.edit && !c.line, JSON.stringify(c)); await say('Spoken title'); ok('words are in the shape', JSON.stringify(await p.order({ do: 'read', page: 1 })).includes('Spoken title'))
  },
  async slidesodp(p) { await p.load(`${dir}/deck.pptx`); writeFileSync(`${dir}/deck.odp`, await p.store(() => p.order({ tool: 'Save a copy as ODP' }))); await jobs.slides(p, 'odp'); await jobs.slideagent(p, 'odp') },
  async slideagent(p, e = 'pptx') {
    await p.load(`${dir}/deck.${e}`); const w = (o) => p.order({ do: 'write', ...o })
    const s = await w({ set: { add: 'slide', layout: 'Title and Content', title: 'Made by a program', text: 'One\nTwo', notes: 'Note' } }); ok('agent adds a slide', s.page === 2 && s.things[0].text === 'Made by a program' && s.notes === 'Note', JSON.stringify(s))
    const a = (await w({ set: { add: 'star5', fill: 'accent2', line: '#112233', lineWidth: 3, name: 'Star' }, text: 'Hi', x: 900, y: 100, w: 200, h: 200 })).wrote[0]; ok('agent adds a shape', a.name === 'Star' && a.x === 900 && a.w === 200 && a.text === 'Hi', JSON.stringify(a))
    await w({ id: a.id, set: { rot: 30, animate: { effect: 'Fade in', seconds: 1 } } }).catch(async (e) => ok('agent animates', false, String(e))); await w({ set: { add: 'table' }, values: [['a', 'b'], ['1', '2']] }); await w({ set: { add: 'chart', kind: 'line' }, values: [[null, 'S'], ['x', 1], ['y', 4]] })
    await w({ set: { add: 'text', x: 700, y: 600, bold: true, size: 30, color: '#ff0000' }, text: 'Loud' }); await w({ page: 2, set: { transition: { kind: 'push', seconds: 1, after: 3 }, background: '#ffffee' } }); await w({ page: 1, set: { hidden: true } }); await w({ page: 5, set: { move: 3 } })
    const r = await p.order({ do: 'read', page: 2 }); ok('agent reads it all back', r.transition.kind === 'push' && r.animations.length === 1 && r.things.some((t) => t.chart?.kind === 'line') && r.things.some((t) => t.cells?.[1][1] === '2'), JSON.stringify(r).slice(0, 1500))
    ok('found and replaced', (await p.order({ find: 'point', by: 'thing' })).replaced >= 2, JSON.stringify(await p.order({ do: 'read' })).slice(0, 700)); put(`agentdeck.${e}`, await p.store()); if (e !== 'pptx') return
    put('deck.pdf', await p.store(() => p.order({ tool: 'Save a copy as PDF' }))); put('deck.png', await p.store(() => p.order({ tool: 'Save a copy as PNG' })))
  },
  async flow(p) {
    const at = `${dir}/shown/`, R = (page) => p.order({ do: 'read', ...(page ? { page } : {}) }), W = (q) => p.order({ do: 'write', ...q }), things = async () => (await R()).things, by = async (t) => (await things()).find((x) => x.text === t || x.name === t), mid = async (t) => { const b = await p.locator(`.vwords:has-text("${t}")`).first().boundingBox(); return [b.x + b.width / 2, b.y + b.height / 2] }, item = async (n) => { const b = await p.locator(`.vitem[aria-label="${n}"]`).first().boundingBox(); return [b.x + b.width / 2, b.y + b.height / 2] }, hold = async (h) => { const b = await p.locator(`.vover [data-h="${h}"]`).first().boundingBox(); return [b.x + b.width / 2, b.y + b.height / 2] }, pull = (a, b) => drag(p, ...a, ...b), near = (a, b, d = 1.5) => Math.abs(a - b) < d, key = async (k) => { await p.keyboard.press(k); await p.waitForTimeout(60) }, menu = async (t, n) => { await tool(p, t); await p.locator('.menu button', { hasText: n }).first().click(); await p.waitForTimeout(60) }
    for (const e of ['vsdx', 'vstx']) { await p.load(at + 'bench.' + e); ok(`a drawing nobody changed is the same (.${e})`, (await p.store()).equals(readFileSync(at + 'bench.' + e))) }
    await p.load(at + 'bench.vsdx'); await pull(await item('Decision'), [460, 420]); await p.keyboard.type('Dry?'); await key('Escape'); let d = await by('Dry?'); ok('a shape dragged from the shelf, and words typed into it', d?.name === 'Decision' && d.w === 144 && d.h === 96, JSON.stringify(d))
    await menu('area', 'At right angles'); await pull(await mid('Dry?'), await mid('Pond')); let pond = await by('Pond'), c = (await things()).find((x) => x.to === pond.id); ok('two shapes connected by dragging', c?.from === d.id && c.way === 'right', JSON.stringify(c)); await key('Escape'); await key('Escape')
    const pin = (t) => [[t.x, t.y + t.h / 2], [t.x + t.w, t.y + t.h / 2], [t.x + t.w / 2, t.y], [t.x + t.w / 2, t.y + t.h]], touches = (x, y, t) => pin(t).some(([u, v]) => near(x, u) && near(y, v))
    ok('the line ends at their sides', touches(c.x1, c.y1, d) && touches(c.x2, c.y2, pond), JSON.stringify([c, d, pond])); let q = await mid('Dry?'); await pull(q, [q[0] + 90, q[1] + 120]); d = await by('Dry?'); c = (await things()).find((x) => x.id === c.id); ok('a moved shape takes its line along', touches(c.x1, c.y1, d) && touches(c.x2, c.y2, pond), JSON.stringify([c, d]))
    await pull(await hold('size:1:0'), [(await hold('size:1:0'))[0] + 50, (await hold('size:1:0'))[1] + 30]); const big = await by('Dry?'); ok('made larger by its corner, the other corner stays', big.w > d.w && big.h > d.h && near(big.x, d.x) && near(big.y, d.y), JSON.stringify([d, big])); c = (await things()).find((x) => x.id === c.id); ok('and its line is still on it', touches(c.x1, c.y1, big), JSON.stringify([c, big]))
    for (let i = 0; i < 2; i++) await key(mod + '+z'); d = await by('Dry?'); ok('undone step by step', d.w === 144 && d.h === 96); await key(mod + '+Shift+z'); await key(mod + '+Shift+z'); ok('and redone', JSON.stringify(await by('Dry?')) === JSON.stringify(big))
    // An arrow of the shape makes the next one.
    await p.mouse.click(...(await mid('Dry?'))); await p.waitForTimeout(60); await p.locator('.vover [data-h="next:left"]').click(); await p.waitForTimeout(80); await p.keyboard.type('Wait a day'); await key('Enter'); await p.keyboard.type('or two'); await key('Escape'); const wait = await by('Wait a day\nor two'); ok('the next shape by one click, connected', wait?.w === big.w && (await things()).some((x) => x.from === big.id && x.to === wait.id), JSON.stringify(wait))
    await key(mod + '+b'); await p.order({ do: 'pick', id: wait.id }); ok('letters turn bold', /font-weight: ?bold/.test(await p.locator(`[data-id="${wait.id}"] .vwords span`).first().getAttribute('style'))); await menu('rotate', 'Right'); ok('turned by a quarter', (await by('Wait a day\nor two')).turned === 90); await key(mod + '+z')
    await p.mouse.click(...(await mid('Willow bench'))); await p.keyboard.down('Shift'); await p.mouse.click(...(await mid('Pond'))); await p.keyboard.up('Shift'); await key(mod + '+g'); let g = (await things()).find((x) => x.kind === 'group'); ok('two shapes grouped', g?.inside.length === 2 && near(g.x, 144) && near(g.w, 528), JSON.stringify(g)); c = (await things()).find((x) => x.id === c.id); ok('a line stays on a shape inside the group', c.to === pond.id, JSON.stringify(c))
    const here = (await by('Dry?')).y; await pull(await mid('Willow bench'), [(await mid('Willow bench'))[0], (await mid('Willow bench'))[1] + 40]); g = (await things()).find((x) => x.kind === 'group'); c = (await things()).find((x) => x.id === c.id); ok('and follows it', c.y2 > 150 && (await by('Dry?')).y === here && touches(c.x2, c.y2, g.inside.find((x) => x.text === 'Pond')), JSON.stringify([c, g])); await key(mod + '+Shift+g'); ok('ungrouped', !(await things()).some((x) => x.kind === 'group'))
    // Lines: a free one, its end put on a shape, then curved.
    await tool(p, 'shape'); await p.locator('.menu [title="Arrow"], .menu [aria-label="Arrow"]').first().click(); await pull([520, 700], [620, 700]); let l = (await things()).filter((x) => x.kind === 'line').pop(); ok('an arrow is drawn', near(l.y1, l.y2) && l.x2 > l.x1 + 50, JSON.stringify(l))
    await menu('area', 'Curved'); await pull(await mid('Willow bench'), [560, 720]); l = (await things()).filter((x) => x.kind === 'line').pop(); ok('a curved line with one free end', l.way === 'curved' && l.from && !l.to, JSON.stringify(l)); await key('Escape'); await p.order({ do: 'pick', id: l.id }); await pull(await hold('end'), await mid('Dry?')); l = (await things()).find((x) => x.id === l.id); ok('its end put on a shape', l.to === big.id, JSON.stringify(l))
    await key('Delete'); ok('and deleted', !(await things()).some((x) => x.id === l.id))
    // Panel: size, fill, data.
    await p.mouse.click(...(await mid('Pond'))); const field = async (n, v) => { const i = p.locator(`.vside [aria-label="${n}"]`).first(); if ((await i.evaluate((e) => e.tagName)) === 'SELECT') await i.selectOption(v); else { await i.fill(v); await i.press('Enter') } await i.blur(); await p.waitForTimeout(60) }; await field('Width, in', '3'); await field('Turned, in degrees', '30'); await field('Kind', '28'); await field('Drawn', '2'); pond = await by('Pond'); ok('size and turn in the panel', pond.w === 288 && pond.turned === 30, JSON.stringify(pond)); { const k = (await things()).find((x) => x.id === c.id), t = Math.PI / 6, mx = pond.x + 144, my = pond.y + 48, [u, v] = [(k.x2 - mx) * Math.cos(t) + (k.y2 - my) * Math.sin(t), -(k.x2 - mx) * Math.sin(t) + (k.y2 - my) * Math.cos(t)]; ok('a line ends on the turned outline, not beside it', near(Math.abs(u), 144) || near(Math.abs(v), 48), JSON.stringify([k, pond, u, v])) }
    await p.locator('.vside button[aria-label="Add a piece of data"]').click(); await p.locator('.veil input').first().fill('Depth'); await p.locator('.veil input').nth(1).fill('2 m'); await key('Enter'); pond = await by('Pond'); ok('a shape is told something', pond.data?.Depth === '2 m', JSON.stringify(pond))
    // Copies to a second page, names, layers.
    await p.mouse.click(...(await mid('Dry?'))); await key(mod + '+c'); await p.locator('.vtabs button[aria-label="New page"]').click(); await p.waitForTimeout(80); await p.locator('.vdesk').focus(); await key(mod + '+v'); let r = await R(2); ok('pasted on a new page', r.pages === 2 && r.things.length === 1 && r.things[0].text === 'Dry?', JSON.stringify(r)); await W({ page: 2, set: { name: 'Second' } })
    const a = await W({ text: 'Start', x: 96, y: 480, set: { add: 'flowChartTerminator', fill: '#ffcc00' } }), z = await W({ text: 'End', x: 480, y: 480, set: { add: 'ellipse', bold: true } }), j = await W({ set: { add: 'connector', from: a.wrote[0].id, to: z.wrote[0].id, end: 'dot' } }); ok('a program adds shapes and joins them', a.wrote[0].x === 96 && a.wrote[0].fill.toLowerCase() === '#ffcc00' && j.wrote[0].from === a.wrote[0].id && near(j.wrote[0].y1, 528), JSON.stringify([a, j]))
    await W({ id: z.wrote[0].id, x: 480, y: 672, w: 192 }); r = await R(2); const e2 = r.things.find((x) => x.text === 'End'), k2 = r.things.find((x) => x.id === j.wrote[0].id); ok('and moves one, the line follows', e2.y === 672 && e2.w === 192 && touches(k2.x2, k2.y2, e2), JSON.stringify([e2, k2])); const n = await p.order({ find: 'End', by: 'Finish' }); ok('words replaced', n.replaced === 1 && (await R(2)).things.some((x) => x.text === 'Finish'), JSON.stringify(n))
    const was = JSON.stringify([(await R(1)).things, (await R(2)).things]); put('flow.vsdx', await p.store()); const svg = (await p.store(() => p.order({ tool: 'Save a copy as SVG' }))).toString(), png = await p.store(() => p.order({ tool: 'Save a copy as PNG' })); ok('as pictures', /<text[^>]*>Start<\/text>/.test(svg) && !/foreignObject/.test(svg) && png.subarray(1, 4).toString() === 'PNG'); put('flow.svg', svg); put('flow.png', png)
    await p.load(`${dir}/out-flow.vsdx`, 'f.vsdx'); const now = JSON.stringify([(await R(1)).things, (await R(2)).things]); ok('opened again, all is as it was', now === was, now.slice(0, 1500) + '\n' + was.slice(0, 1500)); await p.order({ do: 'write', page: 2, set: { delete: 'page' } }).catch(() => {}); ok('a page deleted', (await R()).pages === 1)
    await key(mod + '+z'); await p.locator('.vtab').nth(1).click(); await p.waitForTimeout(60); ok('another page by its tab', (await R()).page === 2); await p.locator('.vtab').nth(0).dblclick(); await p.locator('.veil input').fill('Beds'); await key('Enter'); const t0 = await p.locator('.vtab').nth(0).boundingBox(), t1 = await p.locator('.vtab').nth(1).boundingBox(); await pull([t0.x + 15, t0.y + 9], [t1.x + t1.width - 4, t1.y + 9]); ok('renamed by a double click, moved by dragging', (await R()).names.join() === 'Second,Beds', (await R()).names.join())
    for (const [b, what] of [[readFileSync(at + 'bench.vsdx').subarray(0, 900), 'cut short'], [Buffer.from('no drawing at all'), 'no drawing']]) { writeFileSync(`${dir}/broken.vsdx`, b); const n = await p.load(`${dir}/broken.vsdx`), t = await p.locator('body').innerText(); ok(`a damaged drawing says so (${what})`, n.open === 2 && /damaged/.test(t), t.slice(0, 200)) } p.problems.length = 0
  },
}
const tool = (p, t) => p.locator(`[data-t=${t}]`).click()
const drag = async (p, x, y, u, v) => { await p.mouse.move(x, y); await p.mouse.down(); await p.mouse.move((x + u) / 2, (y + v) / 2); await p.mouse.move(u, v); await p.mouse.up(); await p.waitForTimeout(80) }
async function untouched(p, n) { await p.load(`${dir}/${n}`); ok(n + ' saved untouched is the same file', (await p.news()).open === 1 && (await p.store()).equals(readFileSync(`${dir}/${n}`))) }
// A few at a time: with all of them at once a slow computer keeps them waiting for each other.
const todo = Object.entries(jobs).filter(([k]) => !only || only === k)
await Promise.all([1, 2, 3, 4].map(async () => { for (let next; (next = todo.shift()); ) await one(...next) }))
async function one(k, f) {
  const p = await start(undefined, k === 'covered')
  try { await f(p) } catch (e) { bad++; console.log('FAIL', k, String(e.stack).slice(0, 700)); await p.screenshot({ path: `${dir}/fail-${k}.png` }) }
  const real = p.problems.filter((x) => !/LiberationSans/.test(x)); ok(k + ' ran without errors', !real.length, real.join('\n').slice(0, 600))
}
await stop()
process.exit(bad ? 1 : 0)
