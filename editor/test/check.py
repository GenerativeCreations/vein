"""Reads what the editor saved with other people's tools."""
import sys, zipfile, docx, openpyxl, pymupdf
from xml.etree.ElementTree import canonicalize
from PIL import Image
import numpy as np
from psd_tools import PSDImage
d = sys.argv[1] + '/'; bad = 0
def ok(what, yes, more=''):
    global bad
    print('ok  ' if yes else 'FAIL', what, '' if yes else more); bad += not yes
def changed(a, b):
    a, b = zipfile.ZipFile(d + a), zipfile.ZipFile(d + b)
    return sorted(n for n in set(a.namelist()) | set(b.namelist()) if n not in a.namelist() or n not in b.namelist() or a.read(n) != b.read(n))
o = docx.Document(d + 'out-report.docx'); t = [p.text for p in o.paragraphs]
ok('Word: words', 'Sales were up this quarter, by ten percent.' in t and 'Plums' in t and t[-1] == 'Added by hand', t)
ok('Word: looks', next(p for p in o.paragraphs if p.text == 'Second page.').runs[0].italic and next(p for p in o.paragraphs if 'Sales' in p.text).runs[1].bold and str(next(p for p in o.paragraphs if 'Sales' in p.text).runs[1].font.color.rgb) == 'C00000')
ok('Word: styles, table, header', next(p for p in o.paragraphs if p.text == 'Apples').style.name == 'List Bullet' and o.tables[0].cell(1, 0).text == 'Oslo' and o.sections[0].header.paragraphs[0].text == 'Private')
ok('Word: only the text part changed', changed('report.docx', 'out-report.docx') == ['word/document.xml'], changed('report.docx', 'out-report.docx'))
o = docx.Document(d + 'out-review.docx'); x = o.element.xml
ok('Word: comments written', [(c.author, c.text) for c in o.comments] == [('Ann Lee', 'Is it really brown?'), ('Claude', 'Yes, brown.'), ('Bob', 'Two paragraphs here.\nAnd two lines.'), ('Claude', 'Which verb?')] and all(x.count(f'<w:{t} w:id="{i}"/>') == 1 for t in ('commentRangeStart', 'commentRangeEnd', 'commentReference') for i in range(4)))
ok('Word: changes written', all(t in x for t in ('<w:delText>quick</w:delText>', '<w:pPrChange ', '<w:rPrChange ', 'w:author="Bob"')) and 'trackRevisions' in zipfile.ZipFile(d + 'out-review.docx').read('word/settings.xml').decode())
ok('Word: header with page numbers', 'NUMPAGES' in o.sections[0].header._element.xml and o.sections[0].first_page_header.paragraphs[0].text == 'Cover page only')
o = docx.Document(d + 'out-accepted.docx'); t = [p.text for p in o.paragraphs][:5]
ok('Word: accepted', t == ['Title', 'The slow brown fox jumps over the lazy cap', 'New.', 'Second paragraph with a range that goes on into the third paragraph.', 'Kept added words made bold.'] and '<w:ins ' not in o.element.xml, t)
o = docx.Document(d + 'out-sections.docx'); ok('Word: two sections, one comment fewer', len(o.sections) == 2 and len(o.comments) == 3 and 'Typed ' in o.sections[0].first_page_header._element.xml, (len(o.sections), len(o.comments)))
w = openpyxl.load_workbook(d + 'out-book.xlsx', rich_text=True); s = w['Budget']; v = openpyxl.load_workbook(d + 'out-book.xlsx', data_only=True)
ok('Excel: sheets', w.sheetnames == ['Budget', 'Extra', 'Data', 'Hidden'] or w.sheetnames == ['Budget', 'Data', 'Hidden', 'Extra'], w.sheetnames)
ok('Excel: new row and formulas', [c.value for c in s[3]][:4] == ['Water', 2, 30, '=B3*C3'] and s['D7'].value == '=SUM(D2:D6)' and s['D4'].value == '=B4*C4', [c.value for c in s[3]])
ok('Excel: answers', v['Budget']['D7'].value == 1200 + 60 + 580 + 627 + 45 and v['Extra']['B2'].value == v['Budget']['D7'].value and v['Data']['D1'].value == 2 * v['Budget']['D7'].value, v['Budget']['D7'].value)
ok('Excel: looks', s['A3'].font.b and s['A3'].fill.fgColor.rgb == 'FFFFFF00' and s['A1'].fill.fgColor.rgb[-6:] == '1F3864' and s['D3'].number_format == '"$"#,##0.00' and s.freeze_panes == 'B2' and s.column_dimensions['A'].width == 24, s['D3'].number_format)
ok('Excel: chart, note, rules, table moved along', len(s._charts) == 1 and s['A2'].comment.text == 'monthly' and str(s.merged_cells) == 'A9:C10' and [str(k.sqref) for k in s.conditional_formatting] == ['C2:C6', 'B2:B6', 'D2:D6'] and str(s.data_validations.dataValidation[0].sqref) == 'F2:F6' and 'T1' in w['Data'].tables, [str(k.sqref) for k in s.conditional_formatting])
ok('Excel: mixed text, link, text that looks like a number', str(s['A12'].value) == 'plain bold red end' and len(s['A12'].value) == 3 and s['A13'].hyperlink.target == 'https://example.com/a' and s['C13'].value == '007' and s['B13'].value is True and w.defined_names['Rate'].attr_text == 'Budget!$C$2')
ok('Excel: a chart is left alone when a cell changes', changed('charts.xlsx', 'out-kept.xlsx') and not [n for n in changed('charts.xlsx', 'out-kept.xlsx') if 'chart' in n or 'drawing' in n], changed('charts.xlsx', 'out-kept.xlsx'))
w = openpyxl.load_workbook(d + 'out-charts.xlsx'); s = w['Sold']; q = w['Sold (Copy)']
ok('Excel: charts written', sorted(type(c).__name__ for c in s._charts) == ['AreaChart', 'BarChart', 'BarChart', 'BarChart', 'DoughnutChart', 'RadarChart', 'ScatterChart'] and s._charts[0].series[0].val.numRef.f == 'Sold!$B$3:$B$6' and "'Sold (Copy)'!$B$3:$B$6" in [c.series[0].val.numRef.f for c in q._charts if hasattr(c, 'grouping')], [type(c).__name__ for c in s._charts])
ok('Excel: a deleted picture is gone', not s._images and not [n for n in zipfile.ZipFile(d + 'out-charts.xlsx').namelist() if 'media' in n])
for f in ['png', 'gif', 'bmp', 'jpg', 'webp']:
    i = Image.open(d + 'out-pic.' + f); q = i.convert('RGBA'); a, b = q.getpixel((450, 300)), q.getpixel((850, 50))
    ok(f'{f}: hole and gray', i.size == (900, 600) and (a[3] == 0 or a[:3] == (255, 255, 255)) and max(b[:3]) - min(b[:3]) < 8, (a, b))
ok('png keeps its resolution', round(Image.open(d + 'out-pic.png').info['dpi'][0]) == 300)
i = Image.open(d + 'out-cam.jpg'); ok('photo turned, camera kept', i.size == (900, 600) and i.getexif()[271] == 'CamCo' and i.getexif()[274] == 1, i.size)
p, q = [{l.name: l for l in PSDImage.open(d + f)} for f in ['out-pic.psd', 'out-moved.psd']]
ok('Photoshop: layers, one moved', list(p) == ['Picture', 'Pen', 'Text'] and q['Text'].left - p['Text'].left == 100 and q['Pen'].bbox == p['Pen'].bbox)
f = pymupdf.open(d + 'out-form.pdf'); a = f[0]
ok('PDF: notes', [x.type[1] for x in a.annots()] == ['FreeText', 'Highlight', 'Ink'], [x.type[1] for x in a.annots()])
ok('PDF: form', {x.field_name: x.field_value for x in a.widgets()} == {'name': 'A. Tenant', 'agree': 'Yes', 'state': 'California'}, {x.field_name: x.field_value for x in a.widgets()})
f = pymupdf.open(d + 'out-moved.pdf')
ok('PDF: page order, turn, text upright', len(f) == 3 and 'Third page' in f[1].get_text() and f[1].rotation == 180, [(x.rotation, x.get_text()[:20]) for x in f])
ok('PDF: blacked out is gone from the file', 'SECRET' not in ''.join(x.get_text() for x in f) and b'SECRET' not in open(d + 'out-moved.pdf', 'rb').read() and all('SECRET' not in (f.xref_stream(x) or b'').decode('latin1') for x in range(1, f.xref_length())))
f = pymupdf.open(d + 'out-locked.pdf'); ok('PDF: password', f.needs_pass and f.authenticate('pw') and [x.type[1] for x in f[0].annots()] == ['Highlight', 'Ink'])

f = pymupdf.open(d + 'out-words.pdf'); a = f[0]; t = ' '.join(a.get_text().split()); w = {s['text'].strip(): s for b in a.get_text('dict')['blocks'] for l in b.get('lines', []) for s in l['spans']}
ok('PDF words: changed', 'many of our own and several rented southern offices' in t and 'northern' not in t and 'Outside a form' in t and t.count('Inside a form') == 1)
ok('PDF words: old ones are gone from the file', all(b'northern' not in (f.xref_stream(x) or b'') for x in range(1, f.xref_length())))
left = [l['bbox'] for b in a.get_text('dict')['blocks'] for l in b.get('lines', []) if l['bbox'][0] < 80 and l['bbox'][1] < 130]; ok('PDF words: still in their column', max(l[2] for l in left) < 296)
p = next(s for k, s in w.items() if k.startswith('Pears')); ok('PDF words: moved, bold and red', abs(p['bbox'][0] - 200) < 2 and 'Bold' in p['font'] and p['color'] == 0xcc0000)
f = pymupdf.open(d + 'out-offer.pdf'); s = [s for b in f[0].get_text('dict')['blocks'] for l in b.get('lines', []) for s in l['spans']]; ok('PDF words: the file\'s own font goes on', any('roses' in x['text'] and 'Caladea' in x['font'] for x in s) and any('2,400' in x['text'] and 'Caladea' in x['font'] for x in s))

from psd_tools import PSDImage
im = lambda n: np.array(Image.open(d + n).convert('RGB')).astype(int)
m = im('out-mended.png'); a, b = m[350:420, 150:330], m[430:470, 150:330]; ok('picture: what was filled looks like its surroundings', np.abs(a.mean((0, 1)) - (b.mean((0, 1)) + m[300:340, 150:330].mean((0, 1))) / 2).max() < 8 and a.std() > 20 and (m[260:290, 430:460, 0] > 225).mean() < .02, (a.mean((0, 1)), b.mean((0, 1)), a.std()))
p = PSDImage.open(d + 'out-layers.psd'); ok('PSD: adjustment layers for Photoshop', [l.kind for l in p] == ['pixel', 'curves', 'levels', 'huesaturation', 'pixel'] and p[0].mask is not None and [type(e).__name__ for e in p[4].effects] == ['DropShadow', 'Stroke'])
c = np.array(p.composite(force=True).convert('RGB')).astype(int); o = im('out-layers.png'); ok('PSD: another program shows the same colors', np.abs(c - o)[300:].mean() < 3, np.abs(c - o)[300:].mean()); ok('PSD: the same after opening again', np.abs(o - im('out-again.png')).mean() < .5)
p = PSDImage.open(d + 'out-layers2.psd'); ok('PSD: one adjustment changed, the rest kept', p[2]._data[0].gamma == 200 and p[1].kind == 'curves' and p[0].mask is not None)

from pptx import Presentation
p = Presentation(d + 'out-hand.pptx'); s = list(p.slides); named = lambda q, n: next(x for x in q.shapes if x.name == n)
ok('PowerPoint: words and notes', len(s) == 6 and s[1].shapes.title.text == 'Yearly review' and s[0].notes_slide.notes_text_frame.text == 'Say hello twice.', [x.shapes.title and x.shapes.title.text for x in s])
q = s[2].placeholders[1].text_frame.paragraphs; r = q[-1].runs; ok('PowerPoint: looks stay and new ones are written', [x.text for x in q[-3:-1]] == ['Third point', 'With weight'] and q[-2].level == 1 and q[-2].runs[-1].font.bold and r[0].font.bold and str(r[1].font.color.rgb) == 'C80000' and r[2].font.size.pt == 44, [[(x.text, x.font.bold) for x in y.runs] for y in q])
q = named(s[3], 'Rounded Rectangle 1'); ok('PowerPoint: shape', q.text_frame.text == 'Typed in' and q.fill.fore_color.theme_color == 6 and q.width > 3000000)
q = next(x for x in s[4].shapes if x.has_table).table; ok('PowerPoint: table', len(q.rows) == 6 and q.cell(4, 0).text == '0Oslo' and q.cell(4, 1).text == '77' and q.cell(1, 1).span_width == 2)
q = [x.chart for x in s[5].shapes if x.has_chart]; import io; ok('PowerPoint: chart and the sheet in it', list(q[0].plots[0].series[0].values) == [40, 18, 9, 22] and openpyxl.load_workbook(io.BytesIO(q[0].part.chart_workbook.xlsx_part.blob)).active['B2'].value == 40)
c = changed('deck.pptx', 'out-hand.pptx'); ok('PowerPoint: only what was touched changed', not any('slideLayout' in x or 'theme' in x or 'slideMaster' in x for x in c), c)
p = Presentation(d + 'out-agentdeck.pptx'); s = list(p.slides); q = named(s[1], 'Star'); ok('PowerPoint: made by an agent', len(s) == 6 and s[1].slide_layout.name == 'Title and Content' and q.rotation == 30 and q.auto_shape_type == 92 and b'p:push' in s[1].part.blob and b'show="0"' in s[0].part.blob and b'<p:timing' in s[1].part.blob, [x.slide_layout.name for x in s])
q = list(Presentation(d + 'out-deck-from-ppt.pptx').slides); w = list(Presentation(d + 'deck.pptx').slides); T = lambda s: [x.text_frame.text for x in s.shapes if x.has_text_frame and x.text_frame.text]; ok('PowerPoint 97: every slide with its words, notes, tables and pictures', len(q) == len(w) and 'Typed here' in T(q[0]) and all(x.shapes.title is None or x.shapes.title.text in T(y) for x, y in zip(w, q)) and [s.has_notes_slide and s.notes_slide.notes_text_frame.text for s in q][0] == w[0].notes_slide.notes_text_frame.text and any(x.has_table for s in q for x in s.shapes), [T(s) for s in q])
f = pymupdf.open(d + 'out-deck.pdf'); ok('PowerPoint: a PDF that can be searched', len(f) == 5 and 'Made by a program' in f[0].get_text(), f[0].get_text())

import re
z = zipfile.ZipFile(d + 'out-pivotkept.xlsx'); o = zipfile.ZipFile(d + 'pivots.xlsx'); n = 'xl/pivotTables/pivotTable1.xml'; c = 'xl/pivotCache/pivotCacheDefinition1.xml'; bare = lambda b: re.sub(r'\s+', '', re.sub(r'(ref|sheet)="[^"]*"', '', canonicalize(b.decode())))
ok('pivot tables: kept but for where they are', bare(z.read(n)) == bare(o.read(n)) and b'ref="A4:E8"' in z.read(n) and bare(z.read(c)) == bare(o.read(c)) and b'ref="A2:E10"' in z.read(c) and b'sheet="Sold goods"' in z.read(c) and z.read('xl/pivotCache/pivotCacheRecords1.xml') == o.read('xl/pivotCache/pivotCacheRecords1.xml'))
w = openpyxl.load_workbook(d + 'out-pivots.xlsx'); p = {x.name: (s, x) for s in w for x in s._pivots}; f = lambda q: [x.name for x in q.cache.cacheFields]
ok('pivot tables: another program reads them', sorted(p) == ['By month', 'By region', 'Mine'] and p['By region'][1].location.ref == 'A4:B15' and p['By month'][1].location.ref == 'H4:J13' and f(p['Mine'][1]) == ['Date', 'Region', 'Product', 'Units', 'Price', 'Each'] and p['Mine'][1].cache.cacheFields[5].formula == 'Price/Units' and len(p['Mine'][1].cache.records.r) == 8, {k: (v[1].location.ref, f(v[1])) for k, v in p.items()})
z = zipfile.ZipFile(d + 'out-pivots.xlsx'); l = [x for x in z.namelist() if 'pivot' in x and x.endswith('.xml')]; ok('pivot tables: nothing left behind', len(l) == 9 and z.read('xl/workbook.xml').count(b'<pivotCache ') == 3, l)
s, q = p['By region']; left = [s.cell(5 + i, 1).value for i in range(11)]; axes = [q.pivotFields[x.x] for x in q.rowFields]; names = [[(q.cache.cacheFields[a.x].sharedItems._fields[i.x].v if i.t == 'data' and hasattr(q.cache.cacheFields[a.x].sharedItems._fields[i.x], 'v') else None) for i in q.pivotFields[a.x].items] for a in q.rowFields]
say, was = [], []
for i in q.rowItems:
    was = was[:i.r] + [x.v for x in i.x]; say.append('Grand Total' if i.t == 'grand' else names[len(was) - 1][was[-1]] or '(blank)')
ok('pivot tables: the list of rows says what the cells say', say == left[:len(say)] and len(say) == 11, (say, left))

# What real files are full of: one small change, and all of it is still there.
raw = lambda f, n: zipfile.ZipFile(d + f).read(n).decode('utf8')
a, b = raw('edges.docx', 'word/document.xml'), raw('out-edges.docx', 'word/document.xml')
ok('Word: boxes, tags, formulas and fields are kept', 'Changed start.' in b and all(a.count(x) == b.count(x) for x in ['<w:sdt>', '<w:docPartObj>', '<w:smartTag ', '<w:ptab ', '<m:oMath>', '<w14:checkbox>', 'w:instrText', '<w:vanish/>', '<w:commentReference ', '<w:vMerge', '<w:tblHeader/>', 'w:numId w:val="0"']), [x for x in ['<w:sdt>', '<w:smartTag ', '<w:ptab ', '<m:oMath>', '<w14:checkbox>', '<w:commentReference ', '<w:vMerge'] if a.count(x) != b.count(x)])
w = openpyxl.load_workbook(d + 'out-edges.xlsx'); s = w["Bob's 2nd"]
ok('Excel: rules, lists, notes, tables and names are kept', sorted(r.type for x in s.conditional_formatting for r in x.rules) == ['dataBar', 'iconSet'] and s.data_validations.dataValidation[0].formula1 == '"Yes,No"' and s['B2'].comment.text == 'Mind this' and 'T1' in w['Table'].tables and w['Gone'].sheet_state == 'hidden' and 'Rate' in w.defined_names and s.freeze_panes == 'B2' and s.row_dimensions[5].hidden and s.column_dimensions['F'].hidden and 'H1:J2' in [str(m) for m in s.merged_cells.ranges] and s['H5'].hyperlink.target == 'https://example.com')
ok('Excel: words, zeros and formulas are kept', [s[x].value for x in ('A1', 'A2', 'A3', 'A8', 'A9', 'A11', 'A300')] == ['007', '=1/0', '=A1&"x"', 'line one\nline two', '1e5', '=Rate*2', 'past the end'], [s[x].value for x in ('A1', 'A2', 'A3', 'A8', 'A9', 'A11', 'A300')])
ok('Excel: a row is as high as its lines, where the file does not say', s.row_dimensions[8].height == 30 and s.row_dimensions[9].height is None, (s.row_dimensions[8].height, s.row_dimensions[9].height))
f = pymupdf.open(d + 'out-odd.pdf'); ok('PDF: one that counts its pages wrong', all(x in f[0].get_text() for x in ('Odd', 'Added')))
p = PSDImage.open(d + 'out-blends.psd'); q = [l for l in p]; ok('PSD: a changed layer keeps its blend mode and fill', q[3].blend_mode.name == 'VIVID_LIGHT' and q[3].opacity == 204 and q[7].left == 110 and q[7].fill_opacity in (127, 128), [(l.name, l.blend_mode.name, l.opacity) for l in q])
p = PSDImage.open(d + 'out-groups.psd'); ok('PSD: groups stay, the empty one too', [(l.name, l.is_group() and len(l), l.opacity) for l in p if l.is_group()] == [('half', 2, 128), ('multiplied', 1, 255), ('nothing in it', 0, 255)], [(l.name, l.is_group()) for l in p])
p = PSDImage.open(d + 'out-cropped.psd'); ok('PSD: cropped, with the mask of the group moved along', p.size == (100, 100) and p[1].is_group() and p[1].mask is not None)
from fontTools.ttLib import TTFont
from fontTools.pens.boundsPen import BoundsPen
for e in ('ttf', 'otf', 'woff', 'woff2'):
    f, w = TTFont(d + f'out-font.{e}'), TTFont(d + f'shown/bench.{e}'); G, H = f.getGlyphSet(), w.getGlyphSet(); c, k = f.getBestCmap(), w.getBestCmap()
    def box(g, n): b = BoundsPen(g); g[n].draw(b); return b.bounds and [round(x) for x in b.bounds]
    same = [chr(u) for u, n in k.items() if chr(u) not in 'xlHe' and (box(G, c[u]) != box(H, n) or G[c[u]].width != H[n].width)]; t = f['kern'].kernTables[0].kernTable if 'kern' in f else {}
    ok(f'font .{e}: new letters, widths, a pair and names, and the rest as it was', not same and box(G, c[120])[:1] == [100] and abs(box(G, c[120])[3] - 775) < 3 and box(G, c[0x2603]) == [0, 0, 400, 400] and G[c[120]].width == 900 and G[c[72]].width == 2000 and t.get((c[84], c[111])) == -120 and f['name'].getDebugName(1) == 'Willow Hand' and f['name'].getDebugName(9) == 'Ana' and f.flavor == (e if 'w' in e else None), [same, box(G, c[120]), box(G, c[0x2603]), t])
# A Visio drawing: numbers used once, parts in their order, every line on what it hangs on, and the rest of the file as it was.
import xml.etree.ElementTree as ET
V = '{http://schemas.microsoft.com/office/visio/2012/main}'; z, w = zipfile.ZipFile(d + 'out-flow.vsdx'), zipfile.ZipFile(d + 'shown/bench.vsdx'); pages = [ET.fromstring(z.read(n)) for n in sorted(z.namelist()) if n.startswith('visio/pages/page') and n.endswith('.xml') and n != 'visio/pages/pages.xml']; ids = [[s.get('ID') for s in p.iter(V + 'Shape')] for p in pages]; order = ['Cell', 'Trigger', 'Section', 'Text', 'Data1', 'Data2', 'Data3', 'ForeignData', 'Shapes']
ok('Visio: every number once, parts in order, none empty', len(pages) == 2 and all(len(i) == len(set(i)) for i in ids) and all([order.index(c.tag[len(V):]) for c in s] == sorted(order.index(c.tag[len(V):]) for c in s) for p in pages for s in p.iter(V + 'Shape')) and not [1 for p in pages for n in ('Section', 'Row') for e in p.iter(V + n) if len(e) == 0])
ok('Visio: lines say what they hang on', all(c.get('FromSheet') in i and c.get('ToSheet') in i for p, i in zip(pages, ids) for c in p.iter(V + 'Connect')) and sum(1 for p in pages for _ in p.iter(V + 'Connect')) == 6, [sum(1 for _ in p.iter(V + 'Connect')) for p in pages])
ok('Visio: what was not touched is the same', all(z.read(n) == w.read(n) for n in w.namelist() if not n.startswith('visio/pages/') and n not in ('[Content_Types].xml', 'docProps/app.xml')), [n for n in w.namelist() if n not in z.namelist() or z.read(n) != w.read(n)])
sys.exit(bad > 0)
