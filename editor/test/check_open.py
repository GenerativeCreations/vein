"""What the editor saved as OpenDocument, read by LibreOffice. python3 test/check_open.py DIR, after test/edit.mjs. Needs soffice, openpyxl, python-docx and python-pptx."""
import subprocess, sys, tempfile, zipfile
import docx, openpyxl, pptx
d = sys.argv[1].rstrip('/') + '/'; t = tempfile.mkdtemp() + '/'; bad = 0
def ok(what, good, more=''):
    global bad
    bad += not good; print('ok  ' if good else 'FAIL', what, '' if good else more)
for e, l in (('xlsx', ['out-book.ods', 'out-charts.ods', 'out-pivots.ods', 'out-pivotkept.ods']), ('docx', ['out-review.odt', 'out-sections.rtf']), ('pptx', ['out-hand.odp', 'out-agentdeck.odp'])):
    subprocess.run(['soffice', f'-env:UserInstallation=file://{t}lo', '--headless', '--convert-to', e, '--outdir', t, *[d + f for f in l]], check=True, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
w = openpyxl.load_workbook(t + 'out-book.xlsx', rich_text=True); s = w['Budget']; v = openpyxl.load_workbook(t + 'out-book.xlsx', data_only=True)
ok('sheets', w.sheetnames == ['Budget', 'Data', 'Hidden', 'Extra'] and w['Hidden'].sheet_state == 'hidden', w.sheetnames)
ok('a new row', [c.value for c in s[3]][:4] == ['Water', 2, 30, '=B3*C3'] and s['D7'].value == '=SUM(D2:D6)' and s['D4'].value == '=B4*C4', [c.value for c in s[3]])
ok('answers', v['Budget']['D7'].value == 2512 and v['Extra']['B2'].value == 2512 and v['Data']['D1'].value == 5024, [v['Budget']['D7'].value, v['Extra']['B2'].value, v['Data']['D1'].value])
ok('looks', s['A3'].font.b and s['A3'].fill.fgColor.rgb == 'FFFFFF00' and s['A1'].fill.fgColor.rgb == 'FF1F3864' and '#,##0.00' in s['D3'].number_format and s['B4'].number_format == 'General' and s.column_dimensions['A'].width == 24, [s['A3'].fill.fgColor.rgb, s['D3'].number_format, s['B4'].number_format])
ok('notes, rules, lists, names', s['A2'].comment.text == 'monthly' and {str(k.sqref) for k in s.conditional_formatting} == {'C2:C6', 'B2:B6', 'D2:D6'} and [str(x.sqref) for x in s.data_validations.dataValidation] == ['F2:F6'] and 'Rate' in w.defined_names and w['Data'].tables['T1'].ref == 'A1:B4', [str(k.sqref) for k in s.conditional_formatting])
w = openpyxl.load_workbook(t + 'out-charts.xlsx'); a = w['Sold']; b = w['Sold (Copy)']
ok('charts', len(a._charts) == len(b._charts) == 7 and sorted(type(c).__name__ for c in a._charts) == sorted(type(c).__name__ for c in b._charts), [[type(c).__name__ for c in q._charts] for q in (a, b)])
ok('charts speak of their own sheet, and have numbers', all(r.val and r.val.numRef and r.val.numRef.f.startswith(n) for q, n in ((a, 'Sold!'), (b, "'Sold (Copy)'!")) for c in q._charts for r in c.series if type(c).__name__ not in ('ScatterChart',)))
z = zipfile.ZipFile(d + 'out-charts.ods'); m = z.read('META-INF/manifest.xml').decode(); c = z.read('content.xml').decode(); ok('the list of parts is right', all(f'"{n}"' in m for n in z.namelist() if n.startswith(('Object', 'Pictures')) and not n.endswith('/')) and all(n in c for n in z.namelist() if n.startswith('Pictures/')), [n for n in z.namelist() if n.startswith('Pictures')])
p = lambda f: {x.name: (x.location.ref, len(x.rowFields), len(x.colFields), len(x.pageFields), len(x.dataFields)) for s in openpyxl.load_workbook(t + f) for x in s._pivots}
q = p('out-pivots.xlsx'); ok('pivot tables', q.get('By region', [0])[0] == 'A4:B15' and q['By region'][1] == 2 and set(q) == {'By region', 'By month', 'Mine'} and q['Mine'][3] == 1, q); q = p('out-pivotkept.xlsx'); ok('pivot tables that only moved', q.get('By region', [0])[0] == 'A4:E8' and set(q) == {'By region', 'By month'}, q)
ok('a letter with comments', len(docx.Document(t + 'out-review.docx').paragraphs) > 3)
r = docx.Document(t + 'out-sections.docx'); ok('a letter in Rich Text with a new section and headers', len(r.sections) == 2 and any('Second paragraph' in p.text for p in r.paragraphs) and any('Typed' in h._element.xml for s in r.sections for h in (s.header, s.first_page_header, s.even_page_header)), [len(r.sections), [p.text for p in r.paragraphs][:9]])
q = pptx.Presentation(t + 'out-hand.pptx').slides; T = lambda s: [x.text_frame.text for x in s.shapes if x.has_text_frame and x.text_frame.text]; G = lambda s, k: [x for x in s.shapes if getattr(x, k)]
ok('slides typed by hand', len(q) == 6 and T(q[0])[0] == T(q[1])[0] == 'Yearly review' and q[0].notes_slide.notes_text_frame.text == 'Say hello twice.' and 'Third point' in T(q[2])[1].split('\n') and {'Typed in', 'A new text box'} <= set(T(q[3])), [T(s) for s in q])
b = G(q[4], 'has_table')[0].table; ok('the table on a slide', len(b.rows) == 6 and [b.cell(4, 0).text, b.cell(4, 1).text] == ['0Oslo', '77'], [[x.text for x in r.cells] for r in b.rows])
ok('the charts on a slide', len(G(q[5], 'has_chart')) == 4 and 40 in [v for x in G(q[5], 'has_chart') for s in x.chart.series for v in s.values])
q = pptx.Presentation(t + 'out-agentdeck.pptx').slides; s = next(s for s in q if 'Made by a program' in T(s)); ok('a slide made by a program', {'One\nTwo', 'Hi', 'Loud'} <= set(T(s)) and len(G(s, 'has_table')) == len(G(s, 'has_chart')) == 1 and any(x._element.get('show') == '0' for x in q), T(s)); sys.exit(bad > 0)
