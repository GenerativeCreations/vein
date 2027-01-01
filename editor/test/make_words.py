"""PDFs whose own words the editor changes: justified columns, a turned line, words inside a form, and a file from LibreOffice."""
import sys, subprocess, os
from reportlab.pdfgen import canvas
from reportlab.platypus import Paragraph, Frame
from reportlab.lib.styles import ParagraphStyle
from reportlab.pdfbase import pdfmetrics
from reportlab.pdfbase.ttfonts import TTFont
import docx
to = sys.argv[1] + '/'
D = '/usr/share/fonts/truetype/dejavu/'
pdfmetrics.registerFont(TTFont('Dj', D + 'DejaVuSans.ttf')); pdfmetrics.registerFont(TTFont('DjB', D + 'DejaVuSans-Bold.ttf')); pdfmetrics.registerFontFamily('Dj', normal='Dj', bold='DjB', italic='Dj', boldItalic='DjB')
s = 'The quarterly report shows that revenue grew in every region, and that the northern offices did better than anyone had planned at the start of the year. '
c = canvas.Canvas(to + 'words.pdf', pagesize=(612, 792))
c.setFillColorRGB(.93, .95, 1); c.rect(60, 640, 240, 110, stroke=0, fill=1); c.setFillColorRGB(0, 0, 0)
Frame(60, 560, 240, 190, showBoundary=0).addFromList([Paragraph(s + 'It ends <b>here</b>.', ParagraphStyle('j', fontName='Times-Roman', fontSize=11, leading=14, alignment=4))], c)
Frame(320, 560, 240, 190, showBoundary=0).addFromList([Paragraph(s.replace('quarterly', '<b>quarterly</b>'), ParagraphStyle('l', fontName='Dj', fontSize=10, leading=13))], c)
c.saveState(); c.translate(80, 300); c.rotate(30); c.setFont('Helvetica-Bold', 16); c.drawString(0, 0, 'Turned words'); c.restoreState()
c.beginForm('stamp'); c.setFont('Helvetica', 12); c.setFillColorRGB(.7, 0, 0); c.drawString(0, 0, 'Inside a form'); c.endForm()
c.saveState(); c.translate(320, 400); c.scale(1.5, 1.5); c.doForm('stamp'); c.restoreState(); c.saveState(); c.translate(320, 300); c.doForm('stamp'); c.restoreState()
c.setFont('Courier', 10)
for i, r in enumerate(['Item      Price', 'Apples     3.50', 'Pears     12.00']): c.drawString(60, 200 - i * 12, r)
c.drawCentredString(440, 200, 'A centered first line'); c.drawCentredString(440, 188, 'and a second'); c.showPage(); c.save()
o = docx.Document(); o.add_heading('Offer for the garden', 1); p = o.add_paragraph('We will plant twelve trees and '); p.add_run('forty').bold = True; p.add_run(' bushes along the wall, and water them for the first summer. ' + s); o.add_paragraph('Price: 4,200 euros'); o.save(to + 'offer.docx')
subprocess.run(['soffice', '--headless', '--convert-to', 'pdf', '--outdir', to, to + 'offer.docx'], check=True, capture_output=True)
