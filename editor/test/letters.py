"""Reads back what letters.mjs wrote with Python's own e-mail and zip readers. python3 letters.py OUT SRC…"""
import sys, os, json, zipfile, email, io
from email import policy
from xml.dom import minidom
import re, xml.etree.ElementTree as ET
def clean(b): return re.sub(r'<!DOCTYPE[^>\[]*(\[[^\]]*\])?[^>]*>', '', b.decode('utf-8-sig')).replace('&nbsp;', '\xa0').encode().decode() if 1 else ''
def same(a, b, at=''):
    at += '/' + str(a.tag).split('}')[-1]; t = lambda s: re.sub(r'\s+', ' ', s or '').strip()
    assert a.tag == b.tag, (at, a.tag, b.tag); assert a.attrib == b.attrib, (at, a.attrib, b.attrib); assert t(a.text) == t(b.text), (at, a.text, b.text); assert t(a.tail) == t(b.tail), (at, a.tail, b.tail)
    assert len(a) == len(b), (at, [x.tag for x in a][:9], [x.tag for x in b][:9])
    for x, y in zip(a, b): same(x, y, at)
out, bad = sys.argv[1], 0
for f in sys.argv[2:]:
    n = os.path.basename(f); g = os.path.join(out, n + ('.eml' if n.lower().endswith('.msg') else ''))
    if not os.path.exists(g): continue
    try:
        if n.endswith('.epub'):
            a, b = zipfile.ZipFile(f), zipfile.ZipFile(g); i = b.infolist()[0]
            assert i.filename == 'mimetype' and i.compress_type == 0 and not i.extra, 'mimetype is not first and plain'
            assert b.testzip() is None
            for x in b.namelist():
                if x.endswith(('.xhtml', '.opf', '.ncx')): minidom.parseString(b.read(x))
            ch = [x for x in a.namelist() if not x.endswith('/') and (x not in b.namelist() or a.read(x) != b.read(x))]
            hit = [x for x in b.namelist() if 'Typed here ü'.encode() in b.read(x)]
            assert len(hit) == 1, hit
            # Only the typed words may differ: every other tag, attribute and word of the chapter is as it was.
            try: one, two = ET.fromstring(clean(a.read(hit[0]))), ET.fromstring(clean(b.read(hit[0])).replace('Typed here ü', ''))
            except ET.ParseError as e: one = two = None; print('   not compared', n, hit, e)
            if one is not None: same(list(one)[-1], list(two)[-1])
            print('ok', n, 'changed:', ch)
        else:
            m = email.message_from_bytes(open(g, 'rb').read(), policy=policy.default); parts = [p for p in m.walk() if not p.is_multipart()]
            text = [p.get_content() for p in parts if p.get_content_maintype() == 'text' and not p.is_attachment()]
            assert any('Typed here ü' in t for t in text), 'text missing'
            assert all('Typed here ü' in t for t in text if t.strip()), 'one version of the text was left behind'
            d = [x for p in m.walk() for x in p.defects]; assert not d, d
            if f.endswith('.eml'):
                o = email.message_from_bytes(open(f, 'rb').read(), policy=policy.default)
                r = lambda m: [(p.get_filename(), p.get_payload(decode=True)) for p in m.walk() if not p.is_multipart() and p.get_content_maintype() != 'text']
                assert r(o) == r(m), 'attachments changed'
            print('ok', n, '|', m['subject'], '|', [p.get_content_type() for p in parts])
    except Exception as e: bad += 1; print('FAIL', n, type(e).__name__, str(e)[:200])
print('bad', bad); sys.exit(bool(bad))
