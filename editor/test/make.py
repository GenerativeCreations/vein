"""Makes the files the editor is tried on, with other people's tools. pip install openpyxl python-docx reportlab pillow numpy pymupdf psd-tools"""
import datetime, sys, docx, numpy as np
from docx.shared import Pt, RGBColor
from openpyxl import Workbook
from openpyxl.styles import Alignment, Border, Font, PatternFill, Side
from openpyxl.chart import BarChart, Reference
from openpyxl.formatting.rule import CellIsRule, ColorScaleRule, IconSetRule
from openpyxl.worksheet.datavalidation import DataValidation
from openpyxl.comments import Comment
from openpyxl.workbook.defined_name import DefinedName
from openpyxl.worksheet.table import Table
from openpyxl.cell.rich_text import CellRichText, TextBlock
from openpyxl.cell.text import InlineFont
from reportlab.pdfgen import canvas
from PIL import Image
to = sys.argv[1] + '/'

w = Workbook(); s = w.active; s.title = 'Budget'
s.append(['Item', 'Qty', 'Price', 'Total', 'Due', 'Status'])
for i, (a, q, p) in enumerate([('Rent', 1, 1200), ('Food', 30, 14.5), ('Fuel', 12, 52.25), ('Phone', 1, 45)], 2):
    s.append([a, q, p, f'=B{i}*C{i}', datetime.date(2026, i, 15), 'Paid' if i % 2 else 'Open'])
s['D6'] = '=SUM(D2:D5)'; s['A6'] = 'Total'
for c in s[1]: c.font = Font(bold=True, color='FFFFFF', name='Arial', size=12); c.fill = PatternFill('solid', fgColor='1F3864'); c.alignment = Alignment(horizontal='center')
for r in range(2, 7): s.cell(r, 4).number_format = '"$"#,##0.00'; s.cell(r, 5).number_format = 'yyyy-mm-dd'
s['A8'] = 'Merged note'; s.merge_cells('A8:C9'); s['A8'].alignment = Alignment(wrap_text=True, vertical='top'); s['A8'].border = Border(left=Side('thin'), top=Side('thick', color='FF0000'))
s['A11'] = CellRichText('plain ', TextBlock(InlineFont(b=True, color='FF0000'), 'bold red'), ' end')
s['A12'] = 'site'; s['A12'].hyperlink = 'https://example.com/a'; s['B12'] = True; s['C12'] = '007'; s['D12'] = '=XLOOKUP("Food",A2:A5,B2:B5)'
s.column_dimensions['A'].width = 24; s.row_dimensions[1].height = 26; s.freeze_panes = 'B2'; s.sheet_properties.tabColor = 'E5566B'
s.conditional_formatting.add('C2:C5', CellIsRule(operator='greaterThan', formula=['50'], fill=PatternFill(bgColor='FFC7CE'), font=Font(color='9C0006')))
s.conditional_formatting.add('B2:B5', ColorScaleRule(start_type='min', start_color='FFFFFF', end_type='max', end_color='63BE7B'))
s.conditional_formatting.add('D2:D5', IconSetRule('3Arrows', 'percent', [0, 33, 67]))
d = DataValidation(type='list', formula1='"Paid,Open,Late"', allow_blank=True); s.add_data_validation(d); d.add('F2:F5')
s['A2'].comment = Comment('monthly', 'me')
ch = BarChart(); ch.add_data(Reference(s, min_col=4, min_row=1, max_row=5), titles_from_data=True); ch.set_categories(Reference(s, min_col=1, min_row=2, max_row=5)); s.add_chart(ch, 'H2')
t = w.create_sheet('Data')
for r in [['Name', 'N'], ['b', 2], ['a', 1], ['c', 3]]: t.append(r)
t.add_table(Table(displayName='T1', ref='A1:B4')); t['D1'] = '=Budget!D6*2'
w.create_sheet('Hidden').sheet_state = 'hidden'
w.defined_names['Rate'] = DefinedName('Rate', attr_text='Budget!$C$2')
w.save(to + 'book.xlsx')
open(to + 'list.csv', 'wb').write('name;amount;note\r\n"Ann";1.50;"a;b"\r\nBob;007;\r\nCéline;3;"said ""hi"""\r\n'.encode())
open(to + 'old.py', 'wb').write('# caf\xe9\r\nx = 1\r\nprint(x)\r\n'.encode('cp1252'))
open(to + 'notes.md', 'w').write('Title\n=====\n\nSome *words* and __bold__.\n\n* one\n* two\n    * deep\n\n1) first\n2) second\n\n| a | b |\n|---|:-:|\n| 1 | 2 |\n\n```js\nlet x = 1\n```\n\n<div>kept</div>\n')

o = docx.Document(); o.add_heading('Quarterly report', 0); o.add_heading('Summary', 1)
p = o.add_paragraph('Sales were '); r = p.add_run('up'); r.bold = True; r.font.color.rgb = RGBColor(0xC0, 0, 0); p.add_run(' this quarter, by nine percent.').font.size = Pt(12)
for x in ['Apples', 'Pears']: o.add_paragraph(x, 'List Bullet')
for x in ['Plan', 'Build']: o.add_paragraph(x, 'List Number')
g = o.add_table(2, 2, 'Table Grid'); g.cell(0, 0).text = 'City'; g.cell(0, 1).text = 'Sales'; g.cell(1, 0).text = 'Oslo'; g.cell(1, 1).text = '12'
o.sections[0].header.paragraphs[0].text = 'Private'; o.add_page_break(); o.add_paragraph('Second page.'); o.save(to + 'report.docx')

c = canvas.Canvas(to + 'form.pdf', pagesize=(612, 792))
c.setFont('Helvetica-Bold', 22); c.drawString(72, 700, 'Lease agreement'); c.setFont('Times-Roman', 12)
for i in range(12): c.drawString(72, 660 - i * 18, f'Line {i + 1}: the tenant agrees to pay the rent on the first day of each month.')
f = c.acroForm; c.drawString(72, 400, 'Name:'); f.textfield(name='name', x=120, y=392, width=200, height=20, value='')
c.drawString(72, 360, 'Agree:'); f.checkbox(name='agree', x=120, y=355, size=16); f.choice(name='state', x=120, y=320, width=120, height=20, options=['California', 'Oregon'], value='Oregon')
c.showPage(); c.setFont('Helvetica', 14); c.drawString(72, 700, 'Second page SECRETWORD'); c.showPage()
c.setPageRotation(90); c.setFont('Helvetica', 14); c.drawString(72, 600, 'Third page, turned'); c.showPage(); c.save()

y, x = np.mgrid[0:600, 0:900]; a = np.stack([x / 900 * 255, y / 600 * 255, np.full_like(x, 120)], -1).astype('uint8'); a[200:400, 300:600] = [250, 250, 250]
im = Image.fromarray(a); e = Image.Exif(); e[0x010F] = 'CamCo'; e[0x0112] = 6
im.save(to + 'cam.jpg', quality=95, exif=e); im.save(to + 'pic.png', dpi=(300, 300))
import subprocess, os
import make_pivots; make_pivots.make(to + 'pivots.xlsx')
for f in ('make_charts.py', 'make_slides.py', 'make_review.py', 'make_words.py', 'make_edges.py'): subprocess.run([sys.executable, os.path.join(os.path.dirname(os.path.abspath(__file__)), f), sys.argv[1]], check=True)
from PIL import ImageDraw, ImageFilter
n = np.array(Image.fromarray(np.random.default_rng(1).integers(0, 255, (600, 900), 'uint8')).filter(ImageFilter.GaussianBlur(3))).astype(float) - 127
im = Image.fromarray(np.stack([90 + x / 9 + n * 2, 130 + y / 8 + n * 2, 110 + n * 2], -1).clip(0, 255).astype('uint8')); g = ImageDraw.Draw(im); g.ellipse((420, 250, 470, 300), fill=(250, 240, 40)); g.rectangle((150, 350, 330, 420), fill=(200, 30, 30)); im.save(to + 'scene.png')
