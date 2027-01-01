"""Radiance, OpenEXR, DirectDraw, AVIF, JPEG XL and raw pictures: python3 test/lights.py make DIR, node test/rasters.mjs DIR '',
then python3 test/lights.py check DIR. A red disk was painted in the middle; what it does not touch keeps its very bytes.
Needs Pillow, numpy and OpenEXR from PyPI."""
import io, os, struct, subprocess, sys
import numpy as np
from PIL import Image
import OpenEXR
W, H = 96, 64
y, x = np.mgrid[0:H, 0:W]
rgb = np.stack([x * 255 // W, y * 255 // H, (x + y) * 255 // (W + H)], 2).astype(np.uint8)
lin = ((rgb / 255.0) ** 2.2 * 4).astype(np.float32); lin[5:9, 5:9] = 900; lin[50:60, 80:90] = 0
def rgbe(a): m = a.max(-1); e = np.where(m > 1e-32, np.floor(np.log2(np.maximum(m, 1e-38))) + 1, 0); o = np.zeros(a.shape[:2] + (4,), np.uint8); k = 256 / 2.0 ** e; o[..., :3] = np.minimum(255, a * k[..., None]); o[..., 3] = e + 128; o[m <= 1e-32] = 0; return o
def hdrfile(q, size, flat=True): h, w = q.shape[:2]; return b'#?RADIANCE\n# made by hand\nFORMAT=32-bit_rle_rgbe\nEXPOSURE=1.0\n\n' + size.encode() + b'\n' + q.tobytes()
def readhdr(p):
    b = open(p, 'rb').read(); i = b.index(b'\n\n') + 2; j = b.index(b'\n', i); s = b[i:j].split(); h, w = int(s[1]), int(s[3]); i = j + 1; o = np.zeros((h, w, 4), np.uint8)
    for r in range(h):
        if b[i:i + 2] != b'\2\2': o[r] = np.frombuffer(b[i:i + w * 4], np.uint8).reshape(w, 4); i += w * 4; continue
        i += 4
        for c in range(4):
            n = 0
            while n < w:
                k = b[i]; i += 1
                if k > 128: o[r, n:n + k - 128, c] = b[i]; i += 1; n += k - 128
                else: o[r, n:n + k, c] = np.frombuffer(b[i:i + k], np.uint8); i += k; n += k
            assert n == w
    assert i == len(b); return o, b[:b.index(b'\n\n')]
def dds(data, pf=None, dx=None, mips=1, cube=0, arr=1, pitch=0, top=0, w=W, h=H):
    f = 0x1007 | (0x20000 if mips > 1 else 0) | (8 if pitch else 0x80000)
    return b'DDS ' + struct.pack('<7I', 124, f, h, w, pitch or top or len(data), 0, mips) + b'Made by hand'.ljust(44, b'\0') + (pf or struct.pack('<2I4s5I', 32, 4, b'DX10', 0, 0, 0, 0, 0)) + struct.pack('<5I', 0x1000 | (0x400008 if mips > 1 else 0), 0xfe00 if cube else 0, 0, 0, 0) + (struct.pack('<5I', dx, 3, 4 if cube else 0, arr, 0) if dx else b'') + data
four = lambda c: struct.pack('<2I4s5I', 32, 4, c, 0, 0, 0, 0, 0)
loose = lambda bits, r, g, b, a=0, more=0x40: struct.pack('<8I', 32, more | (1 if a else 0), 0, bits, r, g, b, a)
def packed(a, kind): f = io.BytesIO(); Image.fromarray(a).save(f, 'DDS', pixel_format=kind); return f.getvalue()[148 if kind in ('BC5',) else 128:]
def chain(a, f): out, im = [], Image.fromarray(a); [(out.append(f(np.array(im.resize((max(1, W >> l), max(1, H >> l)), Image.BOX))))) for l in range(7)]; return b''.join(out)
gray = ((x * 3 + y * 5) % 256).astype(np.uint8); rgba = np.dstack([rgb, np.where(gray < 60, 0, gray)]).astype(np.uint8); solid = np.dstack([rgb, np.full((H, W), 255, np.uint8)])
bgra = lambda a: a[..., [2, 1, 0, 3]].tobytes()
def make(d):
    os.makedirs(d, exist_ok=True); put = lambda n, b: open(f'{d}/{n}', 'wb').write(b); q = rgbe(lin)
    put('plain.hdr', hdrfile(q, f'-Y {H} +X {W}')); put('up.hdr', hdrfile(q[::-1], f'+Y {H} +X {W}')); put('tall.hdr', hdrfile(np.rot90(q, -1), f'+X {W} +Y {H}'))
    put('pfm.pfm', b'PF\n%d %d\n-1.0\n' % (W, H) + lin[::-1].tobytes()); subprocess.run(['convert', f'{d}/pfm.pfm', f'{d}/magick.hdr'], check=True); os.remove(f'{d}/pfm.pfm')
    C = OpenEXR; P = {k: getattr(C, k + '_COMPRESSION') for k in ('NO', 'RLE', 'ZIPS', 'ZIP', 'PIZ', 'PXR24', 'B44', 'DWAA')}
    for k, c in P.items():
        for t, n in ((np.float16, 'h16'), (np.float32, 'float')):
            if k in ('B44', 'DWAA') and n == 'float': continue
            C.File({'compression': c, 'type': C.scanlineimage, 'comments': 'kept', 'dataWindow': (np.array([3, -5], np.int32), np.array([W + 2, H - 6], np.int32)), 'displayWindow': (np.array([0, 0], np.int32), np.array([W + 9, H + 9], np.int32))}, {'RGB': lin.astype(t)}).write(f'{d}/{k.lower()}-{n}.exr')
    many = {'RGBA': np.dstack([lin * .5, np.full((H, W), .5, np.float32)]).astype(np.float16), 'Z': (x * y + 1).astype(np.float32), 'N.X': (x / W).astype(np.float16), 'N.Y': (y / H).astype(np.float16)}
    for k in ('ZIP', 'PIZ'): C.File({'compression': P[k], 'type': C.scanlineimage}, {**many, **({'id': (x + y * 1000).astype(np.uint32)} if k == 'ZIP' else {})}).write(f'{d}/many-{k.lower()}.exr')
    C.File({'compression': P['ZIP'], 'type': C.scanlineimage}, {'Y': (gray / 100).astype(np.float16)}).write(f'{d}/luma.exr')
    C.File({'compression': P['PIZ'], 'type': C.tiledimage, 'tiles': C.TileDescription()}, {'RGB': lin}).write(f'{d}/tiled.exr')
    C.File([C.Part({'name': 'one', 'type': C.scanlineimage, 'compression': P['ZIP']}, {'RGB': lin}), C.Part({'name': 'two', 'type': C.scanlineimage, 'compression': P['ZIP']}, {'RGB': lin / 2})]).write(f'{d}/parts.exr')
    for k, c, a in (('DXT1', b'DXT1', solid), ('DXT3', b'DXT3', rgba), ('DXT5', b'DXT5', rgba)): put(f'{k}.dds', dds(packed(a, k), four(c))); put(f'{k}-small.dds', dds(chain(a, lambda q: packed(q, k)), four(c), mips=7, top=len(packed(a, k))))
    put('BC5.dds', dds(packed(rgb, 'BC5'), dx=83)); put('bgra.dds', dds(chain(rgba, bgra), loose(32, 0xff0000, 0xff00, 0xff, 0xff000000), mips=7, pitch=W * 4)); put('bgrx.dds', dds(bgra(solid), loose(32, 0xff0000, 0xff00, 0xff), pitch=W * 4)); put('bgr.dds', dds(rgb[..., ::-1].tobytes(), loose(24, 0xff0000, 0xff00, 0xff), pitch=W * 3))
    put('565.dds', dds((((rgb[..., 0].astype(np.uint16) >> 3) << 11) | ((rgb[..., 1].astype(np.uint16) >> 2) << 5) | (rgb[..., 2] >> 3)).astype('<u2').tobytes(), loose(16, 0xf800, 0x7e0, 0x1f), pitch=W * 2)); put('luma.dds', dds(gray.tobytes(), loose(8, 255, 0, 0, more=0x20000), pitch=W))
    put('four16.dds', dds(np.dstack([lin, np.ones((H, W))]).astype('<f2').tobytes(), dx=10, pitch=W * 8)); put('ten.dds', dds(((rgb[..., 0].astype('<u4') * 4) | (rgb[..., 1].astype('<u4') * 4 << 10) | (rgb[..., 2].astype('<u4') * 4 << 20) | (3 << 30)).astype('<u4').tobytes(), dx=24, pitch=W * 4))
    put('cube.dds', dds(b''.join(packed(np.roll(solid, i * 9, 1), 'DXT1') for i in range(6)), four(b'DXT1'), cube=1, top=W * H // 2)); put('row.dds', dds(b''.join(packed(np.roll(solid, i * 9, 1), 'DXT1') for i in range(3)), dx=71, arr=3, top=W * H // 2))
    rng = np.random.default_rng(4); b = rng.integers(0, 256, (W * H // 16, 16), np.uint8); b[:, 0] = (b[:, 0] & 128) | 64; put('BC7.dds', dds(b.tobytes(), dx=98)); b[:, 0] = (b[:, 0] & 0xe0) | 3; put('BC6H.dds', dds(b.tobytes(), dx=95))
    im = Image.fromarray(rgb); im.save(f'{d}/a.avif', quality=90, subsampling='4:4:4'); Image.fromarray(rgba).save(f'{d}/alpha.avif', quality=90)
def disk(w, h, r): yy, xx = np.mgrid[0:h, 0:w]; return (xx + .5 - w / 2) ** 2 + (yy + .5 - h / 2) ** 2 < r * r
def look(p): return np.array(Image.open(p).convert('RGB')).astype(int)
def check(d):
    bad = 0
    def ok(what, yes, more=''):
        nonlocal bad
        bad += not yes; print('ok  ' if yes else 'FAIL', what, '' if yes else more)
    far, near = ~disk(W, H, 8), disk(W, H, 5); red = lambda a: a[..., 0].min() > 200 and a[..., 1:].max() < 60
    for n in sorted(os.listdir(d)):
        if n.startswith('out') or n.endswith('.txt'): continue
        a, o = f'{d}/{n}', f'{d}/out-{n}'
        if not os.path.exists(o): ok(n + ' was written', False); continue
        try:
            if n.endswith('.hdr'):
                q, head = readhdr(o); p = readhdr(a)[0] if n == 'magick.hdr' else rgbe(lin); v = q[H // 2, W // 2]
                ok(f'{n}: every other pixel keeps its bytes', q.shape == p.shape and (q[far] == p[far]).all(), (q.shape, (q != p).any(-1).sum())); ok(f'{n}: red is there and the head stays', v[0] > 127 and v[1] == v[2] == 0 and (n == 'magick.hdr' or b'made by hand' in head), (v, head))
                continue
            if n.endswith('.exr'):
                p, q = OpenEXR.File(a, separate_channels=True), OpenEXR.File(o, separate_channels=True); pc, qc = p.channels(), q.channels(); k = 'dwaa' in n or 'tiled' in n
                if n == 'luma.exr': ok('luma.exr takes color', set(qc) == set('RGB') and all((qc[c].pixels[far] == pc['Y'].pixels[far]).all() for c in 'RGB') and qc['R'].pixels[H // 2, W // 2] > 1 > .01 > qc['G'].pixels[H // 2, W // 2], list(qc)); continue
                ok(f'{n}: every other number is the one it was', set(pc) == set(qc) and all(pc[c].pixels.dtype == qc[c].pixels.dtype and ((pc[c].pixels[far] == qc[c].pixels[far]) | (k and np.isclose(pc[c].pixels[far], qc[c].pixels[far], rtol=.02))).all() for c in pc), [(c, qc[c].pixels.dtype, int((pc[c].pixels[far] != qc[c].pixels[far]).sum())) for c in pc if c in qc] + [list(qc)])
                R, G = qc['R'].pixels[near], qc['G'].pixels[near]; ok(f'{n}: red is there', R.min() > 1 and np.abs(G).max() < .01, (R.min(), G.max()))
                if 'many' in n: ok(f'{n}: painted over, it is no longer half seen through, and the depth stays', (qc['A'].pixels[near] == 1).all() and (qc['Z'].pixels == pc['Z'].pixels).all(), qc['A'].pixels[H // 2, W // 2])
                h1, h2 = p.header(), q.header(); gone = [z for z in h1 if z not in h2 and z not in ('tiles', 'type', 'name', 'chunkCount', 'version')]; ok(f'{n}: no fact is lost, the place stays', not gone and all(str(h1[z]) == str(h2[z]) for z in ('dataWindow', 'displayWindow')), (gone, h1['dataWindow'], h2['dataWindow']))
                continue
            if n.endswith('.avif'): A, B = look(a), look(o); ok(f'{n}: looks as it did, with red', A.shape == B.shape and np.abs(A - B)[far].mean() < 3 and red(B[disk(W, H, 3)]), (np.abs(A - B)[far].mean(), B[H // 2, W // 2])); continue
            if n.endswith('.dds'):
                p, q = open(a, 'rb').read(), open(o, 'rb').read(); ten = p[84:88] == b'DX10'; i = 148 if ten else 128; ok(f'{n}: same head, same length', p[:i] == q[:i] and len(p) == len(q), (len(p), len(q)))
                name = n.split('.')[0].split('-')[0]; size = {'DXT1': 8, 'cube': 8, 'row': 8}.get(name, 16 if name[:2] in ('DX', 'BC') else 0); side = 4 if size else 1; size = size or {'bgr': 3, '565': 2, 'luma': 1, 'four16': 8}.get(name, 4)
                P, Q = (np.frombuffer(z[i:], np.uint8) for z in (p, q)); at, wrong, hit = 0, 0, 0; page = {'cube': 6, 'row': 3}.get(name, 1)
                for l in range(7 if 'small' in n or n == 'bgra.dds' else 1):
                    w, h = max(1, W >> l), max(1, H >> l); bw, bh = -(-w // side), -(-h // side); m = bw * bh * size; D = (P[at:at + m] != Q[at:at + m]).reshape(bh, bw, size).any(-1); r = 7 / 2 ** l + 1; yy, xx = np.mgrid[0:bh, 0:bw]; cx, cy = np.clip(w / 2, xx * side, xx * side + side), np.clip(h / 2, yy * side, yy * side + side); T = (cx - w / 2) ** 2 + (cy - h / 2) ** 2 <= (r + 1) ** 2; wrong += (D & ~T).sum(); hit += D.any(); at += m
                wrong += (P[at:] != Q[at:]).sum() if page > 1 else 0
                ok(f'{n}: only what was painted over is new, in the small copies too', wrong == 0 and hit >= 1, (wrong, hit)); z = None
                if name in ('four16',): z = np.frombuffer(q[i:], '<f2').reshape(H, W, 4)[near]; ok(f'{n}: red is there', z[:, 0].min() > 1 and z[:, 1].max() < .01, z[0]); continue
                if name in ('ten',): z = np.frombuffer(q[i:], '<u4').reshape(H, W)[near]; ok(f'{n}: red is there', (z == (1023 | 3 << 30)).all(), z[0]); continue
                if name in ('565',): z = np.frombuffer(q[i:], '<u2').reshape(H, W)[near]; ok(f'{n}: red is there', (z == 0xf800).all(), z[0]); continue
                if name in ('luma',): z = np.frombuffer(q[i:], np.uint8).reshape(H, W)[near]; ok(f'{n}: red as a gray', (z == 76).all(), z[0]); continue
                B = look(o)[disk(W, H, 4)]; ok(f'{n}: red is there for another reader', red(B) if name != 'BC5' else B[:, 0].min() > 200 and B[:, 1].max() < 60, B[:3].tolist())
        except Exception as e: ok(n, False, repr(e))
    sys.exit(bad > 0)
dict(make=make, check=check)[sys.argv[1]](sys.argv[2])
