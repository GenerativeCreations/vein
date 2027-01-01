"""A Word file with comments, tracked changes, headers, footers and page numbers, for the review job in edit.mjs."""
import docx, sys
from docx.shared import Pt
from docx.oxml.ns import qn
from docx.oxml import OxmlElement, parse_xml
W='xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"'
D=sys.argv[1]+'/'
o=docx.Document(); s=o.sections[0]; s.different_first_page_header_footer=True
s.first_page_header.paragraphs[0].text='Cover page only'
s.header.paragraphs[0].text='Annual report\tDraft'
f=s.footer.paragraphs[0]; f.add_run('Page ')
for t,x in (('begin',None),(None,' PAGE '),('separate',None),('t','1'),('end',None)):
    r=f.add_run()
    if t=='t': r.text=x
    elif t: e=OxmlElement('w:fldChar'); e.set(qn('w:fldCharType'),t); r._r.append(e)
    else: e=OxmlElement('w:instrText'); e.text=x; r._r.append(e)
f.add_run(' of '); f._p.append(parse_xml(f'<w:fldSimple {W} w:instr=" NUMPAGES "><w:r><w:t>9</w:t></w:r></w:fldSimple>'))
o.add_heading('Title',1)
p=o.add_paragraph('The quick '); r=p.add_run('brown fox'); r.bold=True; p.add_run(' jumps over the lazy dog.')
c=o.add_comment(runs=[r],text='Is it really brown?',author='Ann Lee',initials='AL')
q=o.add_paragraph('Second paragraph with a range that goes on ')
q2=o.add_paragraph('into the third paragraph.')
o.add_comment(runs=[q.runs[0],q2.runs[0]],text='Two paragraphs here.\nAnd two lines.',author='Bob',initials='B')
t=parse_xml(f'<w:p {W}><w:r><w:t xml:space="preserve">Kept </w:t></w:r><w:ins w:id="50" w:author="Ann Lee" w:date="2026-05-01T10:00:00Z"><w:r><w:t xml:space="preserve">added words </w:t></w:r></w:ins><w:del w:id="51" w:author="Bob" w:date="2026-05-02T10:00:00Z"><w:r><w:delText xml:space="preserve">removed words </w:delText></w:r></w:del><w:r><w:rPr><w:b/><w:rPrChange w:id="52" w:author="Bob" w:date="2026-05-02T10:00:00Z"><w:rPr/></w:rPrChange></w:rPr><w:t>made bold.</w:t></w:r></w:p>')
o.element.body.insert(len(o.element.body)-1,t)
long='This is a long paragraph that has to run over the end of a sheet of paper, as in any real report. '
for i in range(9): o.add_paragraph(f'{i} '+long*(9 if i%3 else 22))
tb=o.add_table(rows=30,cols=3); tb.style='Table Grid'
for i,row in enumerate(tb.rows):
    for j,k in enumerate(row.cells): k.text=f'r{i}c{j}'
o.add_paragraph('After the table.')
o.save(D+'review.docx')
