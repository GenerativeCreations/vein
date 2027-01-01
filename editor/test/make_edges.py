"""Files with the odd things real ones have: what other programs leave in them, and what is easy to draw wrong or to lose."""
import sys, zipfile, re, docx, openpyxl
from docx.oxml import parse_xml
from openpyxl.formatting.rule import IconSetRule, DataBarRule
from openpyxl.worksheet.datavalidation import DataValidation
from openpyxl.worksheet.table import Table, TableStyleInfo
from openpyxl.comments import Comment
to = sys.argv[1] + '/'
N = 'xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main" xmlns:m="http://schemas.openxmlformats.org/officeDocument/2006/math" xmlns:v="urn:schemas-microsoft-com:vml" xmlns:o="urn:schemas-microsoft-com:office:office" xmlns:w14="http://schemas.microsoft.com/office/word/2010/wordml"'
d = docx.Document(); b = d.element.body; end = b[-1]; put = lambda x: end.addprevious(parse_xml(x.replace(' ', f' {N} ', 1) if ' ' in x.split('>')[0] else x.replace('>', f' {N}>', 1)))
r = lambda t: f'<w:r><w:t xml:space="preserve">{t}</w:t></w:r>'
d.add_paragraph('Plain start.')
put(f'<w:p>{r("Before ")}<w:sdt><w:sdtPr><w:alias w:val="Client"/><w:tag w:val="client"/><w:text/></w:sdtPr><w:sdtContent>{r("Boxed words")}</w:sdtContent></w:sdt>{r(" after.")}</w:p>')
put(f'<w:sdt><w:sdtPr><w:docPartObj><w:docPartGallery w:val="Table of Contents"/></w:docPartObj></w:sdtPr><w:sdtContent><w:p>{r("Contents block")}</w:p></w:sdtContent></w:sdt>')
put(f'<w:p>{r("In ")}<w:smartTag w:uri="urn:x" w:element="City">{r("Oslo")}</w:smartTag>{r(" today.")}</w:p>')
put(f'<w:p>{r("Left")}<w:r><w:ptab w:relativeTo="margin" w:alignment="right" w:leader="dot"/></w:r>{r("Right")}</w:p>')
put(f'<w:p>{r("Sum: ")}<m:oMath><m:f><m:num><m:r><m:t>a</m:t></m:r></m:num><m:den><m:r><m:t>b</m:t></m:r></m:den></m:f></m:oMath></w:p>')
put(f'<w:p>{r("Tick ")}<w:sdt><w:sdtPr><w14:checkbox><w14:checked w14:val="1"/><w14:checkedState w14:val="2612" w14:font="MS Gothic"/><w14:uncheckedState w14:val="2610" w14:font="MS Gothic"/></w14:checkbox></w:sdtPr><w:sdtContent>{r("☒")}</w:sdtContent></w:sdt>{r(" done")}</w:p>')
put(f'<w:p><w:pPr><w:pStyle w:val="ListBullet"/><w:numPr><w:ilvl w:val="0"/><w:numId w:val="0"/></w:numPr></w:pPr>{r("A list style without its bullet")}</w:p>')
put(f'<w:p><w:r><w:fldChar w:fldCharType="begin"/></w:r><w:r><w:instrText xml:space="preserve"> DATE </w:instrText></w:r><w:r><w:fldChar w:fldCharType="separate"/></w:r>{r("1 May 2020")}<w:r><w:fldChar w:fldCharType="end"/></w:r></w:p>')
put(f'<w:p><w:r><w:rPr><w:vanish/></w:rPr><w:t>Hidden words</w:t></w:r><w:r><w:rPr><w:highlight w:val="yellow"/></w:rPr><w:t>Marked</w:t></w:r></w:p>')
q = d.add_paragraph('A word with a '); u = q.add_run('comment'); q.add_run(' on it.'); d.add_comment(u, text='Look here', author='Ann', initials='A')
t = d.add_table(3, 2); t.style = 'Light Grid Accent 1'; [setattr(t.cell(i, j), 'text', f'r{i}c{j}') for i in range(3) for j in range(2)]; t.cell(1, 0).merge(t.cell(2, 0)); t.rows[0]._tr.get_or_add_trPr().append(parse_xml(f'<w:tblHeader {N}/>'))
d.save(to + 'edges.docx')

w = openpyxl.Workbook(); s = w.active; s.title = "Bob's 2nd"
for i, v in enumerate(['007', '=1/0', '=A1&"x"', 1234567.891, 0.1 + 0.2, True, '=SUM(B1:B3)', 'line one\nline two', '1e5', '=NA()']): s.cell(i + 1, 1, v)
for i in range(1, 11): s.cell(i, 2, i * 10); s.cell(i, 3, i)
s['A1'].number_format = '@'; s['A1'].quotePrefix = True; s['A8'].alignment = openpyxl.styles.Alignment(wrap_text=True); s.column_dimensions['D'].width = 3; s['D1'] = 123456789; s['D2'] = 0.123456789
s['A200'] = 'far down'; s['AZ3'] = 'far right'; s.row_dimensions[5].hidden = True; s.column_dimensions['F'].hidden = True; s.freeze_panes = 'B2'
s.conditional_formatting.add('B1:B10', IconSetRule('3TrafficLights1', 'percent', [0, 33, 67])); s.conditional_formatting.add('C1:C10', DataBarRule('min', None, 'max', None, color='FF638EC6'))
v = DataValidation(type='list', formula1='"Yes,No"', allow_blank=True); s.add_data_validation(v); v.add('E1'); s['E1'] = 'Yes'; s['B2'].comment = Comment('Mind this', 'Ann'); s.merge_cells('H1:J2'); s['H1'] = 'joined'; s['H5'].hyperlink = 'https://example.com'; s['H5'] = 'site'
z = w.create_sheet('Table'); [z.append(x) for x in [['Name', 'Sum'], ['x', 1], ['y', 2]]]; z.add_table(Table(displayName='T1', ref='A1:B3', tableStyleInfo=TableStyleInfo(name='TableStyleMedium9', showRowStripes=True))); w.create_sheet('Gone').sheet_state = 'hidden'
w.defined_names['Rate'] = openpyxl.workbook.defined_name.DefinedName('Rate', attr_text="'Bob''s 2nd'!$B$2"); s['A11'] = '=Rate*2'
w.save(to + 'edges.xlsx')
open(to + 'edges.csv', 'wb').write('\ufeffcode;name;price\r\n007;"Bolt; long";1,50\r\n010;"Said ""hi""";2\r\n;;\r\n0123456789012345678;x;\r\n'.encode())
# A PDF whose page list says more pages than there are.
P = b'%PDF-1.4\n'; at = []
for i, o in enumerate([b'<</Type/Catalog/Pages 2 0 R>>', b'<</Type/Pages/Kids[3 0 R]/Count 3>>', b'<</Type/Page/Parent 2 0 R/MediaBox[0 0 200 200]/Resources<</Font<</F<</Type/Font/Subtype/Type1/BaseFont/Helvetica>>>>>>/Contents 4 0 R>>', b'<</Length 34>>stream\nBT /F 20 Tf 20 100 Td (Odd) Tj ET   \nendstream']): at.append(len(P)); P += b'%d 0 obj' % (i + 1) + o + b'endobj\n'
open(to + 'odd.pdf', 'wb').write(P + b'xref\n0 5\n0000000000 65535 f \n' + b''.join(b'%010d 00000 n \n' % a for a in at) + b'trailer<</Size 5/Root 1 0 R>>\nstartxref\n%d\n%%%%EOF' % len(P))
