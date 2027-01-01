/** Text and code. The file's encoding and line ends stay as they were. */
import { EditorView, basicSetup } from 'codemirror'
import { Compartment, EditorState } from '@codemirror/state'
import { keymap } from '@codemirror/view'
import { indentWithTab, undo, redo, undoDepth, redoDepth, toggleComment } from '@codemirror/commands'
import { LanguageDescription } from '@codemirror/language'
import { languages } from '@codemirror/language-data'
import { SearchQuery, setSearchQuery, search, gotoLine } from '@codemirror/search'
import { oneDark } from '@codemirror/theme-one-dark'
import { clamp, h, readPlain, writePlain, type Bytes, type Find, type Frame, type Surface } from './kit'

export function isText(b: Uint8Array): boolean {
  if ((b[0] === 0xff && b[1] === 0xfe) || (b[0] === 0xfe && b[1] === 0xff)) return true
  return !b.subarray(0, 8192).includes(0)
}

export async function openText(name: string, bytes: Bytes, frame: Frame): Promise<Surface> {
  const plain = readPlain(bytes)
  const el = h('div', { class: 'pagewrap' })
  const lang = new Compartment(), wrap = new Compartment(), hue = new Compartment()
  const prose = /\.(txt|log|srt|vtt|nfo|rst|adoc|tex)$/i.test(name)
  let rev = 0, wrapped = prose
  const at0 = () => view.state.doc.eq(start)
  const view = new EditorView({
    parent: el,
    state: EditorState.create({
      doc: plain.text,
      extensions: [basicSetup, keymap.of([indentWithTab]), search({ top: true }), lang.of([]), wrap.of(wrapped ? EditorView.lineWrapping : []), hue.of(frame.light ? [] : oneDark),
        EditorView.contentAttributes.of({ spellcheck: prose ? 'true' : 'false' }),
        EditorView.updateListener.of((u) => { if (u.docChanged) rev++; if (u.docChanged || u.selectionSet) frame.touch() })],
    }),
  })
  const start = view.state.doc
  // Vein can turn from dark to light while the file is open.
  let was = frame.light
  const turned = new MutationObserver(() => { if (frame.light !== was) { was = frame.light; view.dispatch({ effects: hue.reconfigure(was ? [] : oneDark) }) } })
  turned.observe(document.documentElement, { attributes: true, attributeFilter: ['class'] })
  void LanguageDescription.matchFilename(languages, name)?.load().then((l) => view.dispatch({ effects: lang.reconfigure(l) }), () => {})
  const query = (q: Find, by = '') => new SearchQuery({ search: q.text, caseSensitive: q.exact, wholeWord: q.word, replace: by, literal: true })
  const hits = (q: Find) => { const out: { from: number; to: number }[] = []; if (!q.text) return out; const c = query(q).getCursor(view.state); for (let n = c.next(); !n.done && out.length < 100000; n = c.next()) out.push(n.value); return out }
  const surface: Surface = {
    el,
    state(id) {
      if (id === 'undo') return { able: undoDepth(view.state) > 0 }
      if (id === 'redo') return { able: redoDepth(view.state) > 0 }
      if (id === 'wrap') return { on: wrapped }
    },
    run(id) {
      if (id === 'undo') undo(view); else if (id === 'redo') redo(view)
      else if (id === 'wrap') { wrapped = !wrapped; view.dispatch({ effects: wrap.reconfigure(wrapped ? EditorView.lineWrapping : []) }) }
      view.focus()
    },
    more: () => [
      { name: 'Go to line', group: 'Edit', run: () => gotoLine(view) },
      { name: 'Turn lines into comments, or back', group: 'Edit', run: () => toggleComment(view) },
      { name: 'Sort the selected lines', group: 'Edit', run: () => {
        const s = view.state.selection.main, a = view.state.doc.lineAt(s.from), b = view.state.doc.lineAt(s.to)
        const [from, to] = s.empty ? [0, view.state.doc.length] : [a.from, b.to]
        view.dispatch({ changes: { from, to, insert: view.state.sliceDoc(from, to).split('\n').sort((x, y) => x.localeCompare(y, undefined, { numeric: true })).join('\n') } })
      } },
      { name: plain.crlf ? 'Line ends: change to Unix' : 'Line ends: change to Windows', group: 'File', run: () => { plain.crlf = !plain.crlf; rev++; frame.touch() } },
    ],
    save: async () => writePlain(plain, view.state.doc.toString()),
    revision: () => (at0() ? `0${plain.crlf}` : rev),
    status() {
      const p = view.state.selection.main.head, l = view.state.doc.lineAt(p)
      return `Line ${l.number}, column ${p - l.from + 1}  ·  ${view.state.doc.lines} lines  ·  ${plain.old ? 'Windows-1252' : plain.bom === 'le' || plain.bom === 'be' ? 'UTF-16' : 'UTF-8'}  ·  ${plain.crlf ? 'Windows' : 'Unix'} line ends`
    },
    find(q, step) {
      view.dispatch({ effects: setSearchQuery.of(query(q)) })
      const all = hits(q), p = view.state.selection.main
      if (!all.length) return { at: 0, of: 0 }
      let i = step < 0 ? all.findLastIndex((x) => x.from < p.from) : all.findIndex((x) => (step ? x.from > p.from : x.from >= p.from))
      if (i < 0) i = step < 0 ? all.length - 1 : 0
      view.dispatch({ selection: { anchor: all[i].from, head: all[i].to }, effects: EditorView.scrollIntoView(all[i].from, { y: 'center' }) })
      return { at: i + 1, of: all.length }
    },
    replace(q, by, all) {
      const p = view.state.selection.main, list = hits(q), take = all ? list : list.filter((x) => x.from === p.from && x.to === p.to)
      view.dispatch({ changes: take.map((x) => ({ from: x.from, to: x.to, insert: by })) })
      if (!all) surface.find!(q, 1)
      return take.length
    },
    async agent(q) {
      const d = view.state.doc
      if (q.do === 'pick') {
        if (q.text) { const h1 = hits({ text: q.text, exact: true, word: false })[(q.nth ?? 1) - 1]; if (!h1) throw new Error('Those words are not in the file.'); view.dispatch({ selection: { anchor: h1.from, head: h1.to }, scrollIntoView: true }) }
        else if (q.range) { const [a, b] = q.range.split('-').map(Number); view.dispatch({ selection: { anchor: d.line(clamp(a, 1, d.lines)).from, head: d.line(clamp(b || a, 1, d.lines)).to }, scrollIntoView: true }) }
        else view.dispatch({ selection: q.all ? { anchor: 0, head: d.length } : { anchor: d.length }, scrollIntoView: true })
      } else if (q.do === 'write') view.dispatch(view.state.replaceSelection(q.text ?? ''))
      const s = view.state.selection.main
      return q.do === 'read' ? { kind: 'text', lines: d.lines, text: view.state.doc.toString() } : { picked: view.state.sliceDoc(s.from, s.to).slice(0, 400) }
    },
    focus: () => view.focus(),
    close: () => { turned.disconnect(); view.destroy() },
  }
  return surface
}
