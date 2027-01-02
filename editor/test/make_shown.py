"""Files that are only shown, in DIR/shown: one of each kind, and a report, a workbook and slides as older programs keep them.

python3 test/make_shown.py DIR, after test/make.py. Needs soffice, avifenc and cjxl.
"""
import os, shutil, subprocess, sys, zipfile
to = sys.argv[1].rstrip('/') + '/'
sys.path.insert(0, os.path.join(os.path.dirname(os.path.abspath(__file__)), '../../ci'))
import every_type
shutil.rmtree(to + 'shown', ignore_errors=True); m = every_type.Maker(to + 'shown', None)
for e in ('eml', 'msg', 'vsdx', 'ttf', 'otf', 'woff', 'woff2', 'odp', 'rtf'): m.document(e, e)
for e in ('svg', 'avif', 'jxl', 'exr', 'ico'): m.picture(e, e)
for e, f in (('doc', 'report.docx'), ('odt', 'report.docx'), ('xls', 'book.xlsx'), ('ods', 'book.xlsx'), ('ppt', 'deck.pptx')):
    subprocess.run(['soffice', f'-env:UserInstallation=file://{m.t}/lo', '--headless', '--convert-to', e, '--outdir', to + 'shown', to + f], check=True, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
# A template differs from a drawing in the name of its kind.
with zipfile.ZipFile(to + 'shown/bench.vsdx') as a, zipfile.ZipFile(to + 'shown/bench.vstx', 'w', zipfile.ZIP_DEFLATED) as z:
    for n in a.namelist(): z.writestr(n, a.read(n).replace(b'visio.drawing.main', b'visio.template.main'))
# The same as OpenDocument, to be edited.
for e, f in (('ods', 'book.xlsx'), ('ods', 'charts.xlsx'), ('odt', 'review.docx')):
    subprocess.run(['soffice', f'-env:UserInstallation=file://{m.t}/lo', '--headless', '--convert-to', e, '--outdir', to, to + f], check=True, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
# The least an OpenDocument table may hold, and how one program leaves parts out that another always writes.
with zipfile.ZipFile(to + 'shown/least.ods', 'w') as z: z.writestr('content.xml', '<office:document-content xmlns:office="urn:oasis:names:tc:opendocument:xmlns:office:1.0" xmlns:table="urn:oasis:names:tc:opendocument:xmlns:table:1.0" xmlns:text="urn:oasis:names:tc:opendocument:xmlns:text:1.0"><office:body><office:spreadsheet>' + ''.join(f'<table:table><table:table-row><table:table-cell office:value-type="string"><text:p>{w}</text:p></table:table-cell><table:table-cell office:value-type="float" office:value="12"><text:p>12</text:p></table:table-cell></table:table-row></table:table>' for w in ('Pond', 'Oak')) + '</office:spreadsheet></office:body></office:document-content>')
for e in ('odt', 'odp', 'ods'):
    with zipfile.ZipFile(to + {'odt': 'shown/report.odt', 'odp': 'shown/bench.odp', 'ods': 'shown/book.ods'}[e]) as a, zipfile.ZipFile(to + f'shown/bare.{e}', 'w') as z:
        for n in a.namelist():
            if n == 'content.xml' or n.startswith('Pictures/'): z.writestr(n, a.read(n))
b = bytearray(open(to + 'shown/report.doc', 'rb').read()); b[2000:6000] = bytes(4000); open(to + 'shown/broken.doc', 'wb').write(b)
open(to + 'shown/bad.eml', 'w').write('From: Eve <eve@example.com>\nSubject: Look\nContent-Type: text/html\n\n<p>Hello <b>you</b></p><script>parent.document.title="taken"</script><img src="https://example.com/seen.png" onerror="parent.document.body.remove()"><form action="https://example.com"><button>Send</button></form>')
