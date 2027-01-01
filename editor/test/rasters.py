"""TIFF, Targa, QOI, Netpbm and icons of every sort: python3 test/rasters.py make DIR, then node test/rasters.mjs DIR, then
python3 test/rasters.py check DIR. What was painted is there, and every other number of the file is the one it was."""
import io, os, struct, sys
import numpy as np, tifffile
from PIL import Image
W, H = 90, 60
y, x = np.mgrid[0:H, 0:W]
rgb = np.stack([(x * 255 // W), (y * 255 // H), ((x + y) * 7 % 256)], 2).astype(np.uint8)
gray = ((x * 3 + y * 5) % 256).astype(np.uint8)
two = ((x // 7 + y // 5) % 2).astype(bool)
deep = (rgb.astype(np.uint16) * 251 + 13)
def jpg(a): b = io.BytesIO(); Image.fromarray(a).save(b, 'JPEG'); return b.getvalue()
def tif(d, n, a, **k): tifffile.imwrite(f'{d}/{n}.tif', a, metadata=None, **k)
def make(d):
    os.makedirs(d, exist_ok=True)
    for c in (None, 'lzw', 'deflate', 'packbits'):
        tif(d, f'rgb-{c}', rgb, photometric='rgb', compression=c)
    for c in ('lzw', 'deflate'):
        tif(d, f'rgb-pred-{c}', rgb, photometric='rgb', compression=c, predictor=True)
        tif(d, f'rgb16-{c}', deep, photometric='rgb', compression=c, predictor=True)
        tif(d, f'rgb16-big-{c}', deep, photometric='rgb', compression=c, predictor=True, byteorder='>')
        tif(d, f'float-{c}', (rgb / 255).astype(np.float32), photometric='rgb', compression=c, predictor=True)
    tif(d, 'tiled', np.tile(rgb, (3, 3, 1)), photometric='rgb', tile=(64, 48), compression='deflate')
    tif(d, 'planar', np.moveaxis(rgb, 2, 0), photometric='rgb', planarconfig='separate', compression='lzw')
    tif(d, 'planar16-tiled', np.moveaxis(np.tile(deep, (3, 3, 1)), 2, 0), photometric='rgb', planarconfig='separate', tile=(64, 64))
    tif(d, 'bigtiff', deep, photometric='rgb', bigtiff=True, compression='deflate')
    tif(d, 'alpha', np.dstack([rgb, gray]), photometric='rgb', extrasamples=['unassalpha'])
    tif(d, 'alpha16', np.dstack([deep, gray.astype(np.uint16) * 257]), photometric='rgb', extrasamples=['unassalpha'], compression='lzw')
    tif(d, 'mask', np.dstack([rgb, gray]), photometric='rgb', extrasamples=['unspecified'])
    tif(d, 'gray', gray, photometric='minisblack', compression='lzw'); tif(d, 'gray-white', gray, photometric='miniswhite')
    tif(d, 'gray16', gray.astype(np.uint16) * 256 + 7, photometric='minisblack'); tif(d, 'gray16-color', gray.astype(np.uint16) * 256 + 7, photometric='minisblack')
    tif(d, 'heights', (gray * 9.5 - 300).astype(np.float32), photometric='minisblack', compression='deflate'); tif(d, 'half', (gray / 255).astype(np.float16), photometric='minisblack')
    tif(d, 'cmyk', np.dstack([rgb, gray // 2]), photometric='separated', compression='lzw')
    Image.fromarray(two).save(f'{d}/two-g4.tif', compression='group4'); Image.fromarray(two).save(f'{d}/two-g3.tif', compression='group3'); Image.fromarray(two).save(f'{d}/two-rle.tif', compression='tiff_ccitt'); Image.fromarray(two).save(f'{d}/two-color.tif', compression='group4')
    Image.fromarray(two).save(f'{d}/two-plain.tif'); Image.fromarray(rgb).save(f'{d}/jpeg.tif', compression='jpeg', quality=90)
    Image.fromarray(rgb).convert('P', palette=Image.ADAPTIVE, colors=200).save(f'{d}/table.tif', compression='tiff_lzw'); Image.fromarray(rgb).convert('P', palette=Image.ADAPTIVE, colors=200).save(f'{d}/table-in.tif')
    ex = Image.Exif(); ex[0x010e] = 'A note'; ex[0x0112] = 6; ex.get_ifd(0x8769)[0x9003] = '2026:12:31 10:00:00'
    Image.fromarray(rgb).save(f'{d}/turned.tif', exif=ex.tobytes(), dpi=(300, 300))
    with tifffile.TiffWriter(f'{d}/pages.tif') as t:
        t.write(deep, photometric='rgb', compression='lzw', description='first', resolution=(300, 300), resolutionunit=2); t.write(gray, photometric='minisblack'); t.write(two, photometric='miniswhite', compression='deflate'); t.write(np.tile(rgb, (2, 2, 1)), photometric='rgb', tile=(64, 64), compression='deflate')
    im = Image.fromarray(rgb); al = Image.fromarray(np.dstack([rgb, gray]), 'RGBA')
    im.save(f'{d}/a.tga'); im.save(f'{d}/rle.tga', compression='tga_rle'); al.save(f'{d}/alpha.tga', compression='tga_rle'); al.save(f'{d}/top.tga', orientation=1); Image.fromarray(gray).save(f'{d}/gray.tga'); im.convert('P', palette=Image.ADAPTIVE, colors=99).save(f'{d}/table.tga')
    im.save(f'{d}/a.ppm'); Image.fromarray(gray).save(f'{d}/a.pgm'); Image.fromarray(two).save(f'{d}/a.pbm')
    open(f'{d}/words.ppm', 'w').write(f'P3\n# made by hand\n{W} {H}\n255\n' + '\n'.join(' '.join(map(str, r)) for r in rgb.reshape(-1, 15)) + '\n')
    open(f'{d}/deep.pgm', 'wb').write(f'P5\n# 16 bits\n{W} {H}\n65535\n'.encode() + (gray.astype('>u2') * 256 + 7).tobytes()); open(f'{d}/a.pam', 'wb').write(f'P7\nWIDTH {W}\nHEIGHT {H}\nDEPTH 4\nMAXVAL 255\nTUPLTYPE RGB_ALPHA\nENDHDR\n'.encode() + np.dstack([rgb, gray]).tobytes())
    try: im.save(f'{d}/a.qoi'); al.save(f'{d}/alpha.qoi')
    except Exception as e: print('no QOI here', e)
    import zlib
    for n, a, mode in (('rgb', rgb, 2), ('rgb16', deep, 2), ('alpha', np.dstack([rgb, gray]), 6), ('alpha16', np.dstack([deep, gray.astype(np.uint16) * 257]), 6), ('gray', gray, 0), ('gray16', gray.astype(np.uint16) * 256 + 7, 0), ('graya', np.dstack([gray, gray.T.repeat(2, 1).repeat(2, 0)[:H, :W]]), 4)):
        raw = b''.join(b'\0' + r.astype('>u2' if a.dtype == np.uint16 else np.uint8).tobytes() for r in a); c = lambda t, b: struct.pack('>I', len(b)) + t + b + struct.pack('>I', zlib.crc32(t + b))
        open(f'{d}/{n}.png', 'wb').write(b'\x89PNG\r\n\x1a\n' + c(b'IHDR', struct.pack('>IIBBBBB', W, H, 16 if a.dtype == np.uint16 else 8, mode, 0, 0, 0)) + c(b'pHYs', struct.pack('>IIB', 11811, 11811, 1)) + c(b'tEXt', b'Title\0A note') + c(b'IDAT', zlib.compress(raw)) + c(b'tIME', bytes([7, 234, 12, 31, 1, 2, 3])) + c(b'IEND', b''))
    Image.fromarray(rgb).convert('P', palette=Image.ADAPTIVE, colors=200).save(f'{d}/table.png'); Image.fromarray(two).save(f'{d}/two.png')
    from PIL import ImageCms; wide = bytearray(ImageCms.ImageCmsProfile(ImageCms.createProfile('sRGB')).tobytes()); i = wide.index(b'rXYZ', 128); o = struct.unpack('>I', wide[i + 4:i + 8])[0]; wide[o + 8:o + 20] = struct.pack('>iii', int(.5151 * 65536), int(.2412 * 65536), int(-.0011 * 65536)); i = wide.index(b'gXYZ', 128); o = struct.unpack('>I', wide[i + 4:i + 8])[0]; wide[o + 8:o + 20] = struct.pack('>iii', int(.292 * 65536), int(.6922 * 65536), int(.0419 * 65536)); i = wide.index(b'bXYZ', 128); o = struct.unpack('>I', wide[i + 4:i + 8])[0]; wide[o + 8:o + 20] = struct.pack('>iii', int(.1571 * 65536), int(.0666 * 65536), int(.7841 * 65536))
    Image.fromarray(rgb).save(f'{d}/wide.png', icc_profile=bytes(wide)); tif(d, 'wide', rgb, photometric='rgb', iccprofile=bytes(wide))
    def dot(i, a=255): q = np.zeros((H, W, 4), np.uint8); q[..., :3] = (20, 60 + i * 9, 120); q[..., 3] = a; q[10:20, 5 + i * 8:15 + i * 8] = (250, 200, i * 20, 255); q[40:50, 70 - i * 5:80 - i * 5] = (i * 25, 0, 200, 255); return q
    def hole(i): q = np.zeros((H, W, 4), np.uint8); q[10 + i * 3:30 + i * 3, 10 + i * 5:40 + i * 5] = (250, i * 30, 40, 255); return q
    for n, f in (('moving', dot), ('holes', hole)):
        fr = [Image.fromarray(f(i)) for i in range(8)]
        fr[0].save(f'{d}/{n}.gif', save_all=True, append_images=fr[1:], duration=[70, 80, 90, 100, 110, 120, 130, 140], loop=0, disposal=2 if n == 'holes' else 1); fr[0].save(f'{d}/{n}.webp', save_all=True, append_images=fr[1:], duration=80, loop=3, lossless=True); fr[0].save(f'{d}/{n}-apng.png', save_all=True, append_images=fr[1:], duration=80, loop=2, disposal=1 if n == 'holes' else 0)
    Image.fromarray(gray).convert('P').save(f'{d}/still.gif'); Image.fromarray(np.dstack([rgb, gray])).save(f'{d}/still.webp', lossless=True, exact=True); im.save(f'{d}/photo.webp', quality=90); Image.fromarray(np.random.default_rng(3).integers(0, 255, (H, W, 4), np.uint8, endpoint=True)).save(f'{d}/noise.webp', lossless=True, exact=True)
    big = Image.fromarray(np.dstack([rgb, gray]), 'RGBA').resize((256, 256)); big.save(f'{d}/a.ico', sizes=[(256, 256), (48, 48), (32, 32), (16, 16)]); big.save(f'{d}/old.ico', sizes=[(48, 48), (32, 32), (16, 16)], bitmap_format='bmp')
    c = bytearray(open(f'{d}/old.ico', 'rb').read()); c[2] = 2
    for i in range(c[4]): c[10 + i * 16:14 + i * 16] = struct.pack('<HH', 3 + i, 5)
    open(f'{d}/a.cur', 'wb').write(c)
# What the page painted: a red disk, 12 wide, in the middle of the page (see rasters.mjs).
def disk(w, h, r): yy, xx = np.mgrid[0:h, 0:w]; return (xx + .5 - w / 2) ** 2 + (yy + .5 - h / 2) ** 2 < r * r
def read(p, i=0):
    if p.endswith('.tif'):
        try:
            with tifffile.TiffFile(p) as t: return t.pages[i].asarray(), t.pages[i]
        except Exception: pass
    if p.endswith('.pam'): return np.frombuffer(open(p, 'rb').read()[-W * H * 4:], np.uint8).reshape(H, W, 4), None
    im = Image.open(p); im.seek(i) if i else None; return np.array(im), im
def check(d):
    bad = 0
    def ok(what, yes, more=''):
        nonlocal bad
        if not yes: bad += 1
        print('ok  ' if yes else 'FAIL', what, '' if yes else more)
    for n in sorted(os.listdir(d)):
        if n.startswith('out') or n.endswith('.txt') or n.endswith(('.ico', '.cur', '.gif', '.webp', 'apng.png')): continue
        out = f'{d}/out-{n}'
        if not os.path.exists(out): ok(n + ' was written', False); continue
        try: a, pa = read(f'{d}/{n}'); b, pb = read(out)
        except Exception as e: ok(n, False, repr(e)); continue
        if n == 'turned.tif': a = np.rot90(a, -1)
        if a.ndim == 3 and a.shape[0] == 3: a = np.moveaxis(a, 0, 2)
        h, w = a.shape[:2]; far, near = ~disk(w, h, 8), disk(w, h, 5)
        if n in ('two-color.tif', 'gray16-color.tif', 'table.tif', 'table-in.tif', 'table.tga', 'table.png'):
            A = np.array(Image.open(f'{d}/{n}').convert('RGB')) if n != 'gray16-color.tif' else np.dstack([a] * 3); B = np.array(Image.open(out).convert('RGB')) if n[:4] != 'gray' else b
            ok(n + ' takes color and keeps the rest', B.ndim == 3 and (B[far] == A[far]).all() and B[h // 2, w // 2, 0] > 200 and B[h // 2, w // 2, 2] < 60, f'{B.shape} {B[h//2, w//2]} {(B[far] != A[far]).sum()}'); continue
        if n == 'jpeg.tif': ok(n, np.abs(a[far].astype(int) - b[far]).max() <= 1, np.abs(a[far].astype(int) - b[far]).max()); continue
        same = a.shape == b.shape and a.dtype == b.dtype and (a[far] == b[far]).all()
        ok(f'{n}: everything else is as it was', same, f'{a.shape} {a.dtype} {b.shape} {b.dtype} ' + (str((a[far] != b[far]).sum()) if a.shape == b.shape else ''))
        ok(f'{n}: what was painted is there', same and (a[near] != b[near]).any(axis=-1 if a.ndim == 3 else None).all() if n != 'a.pbm' and not n.startswith('two') else True)
        if hasattr(pa, 'compression') and hasattr(pb, 'compression') and hasattr(pb, 'tags'):
            fax = {2: 4, 3: 4}; ok(f'{n}: packed the same way', int(pb.compression) == fax.get(int(pa.compression), int(pa.compression)), f'{pa.compression} {pb.compression}')
            gone = [t.name for t in pa.tags if t.name not in {u.name for u in pb.tags} and not t.name.startswith(('Tile', 'Planar', 'Predictor', 'FillOrder', 'Orientation', 'Sub', 'T4'))]; ok(f'{n}: no fact is lost', not gone, gone)
    # Every page of a file with several.
    with tifffile.TiffFile(f'{d}/pages.tif') as a, tifffile.TiffFile(f'{d}/out-pages.tif') as b:
        ok('four pages, the others untouched', len(b.pages) == 4 and all((a.pages[i].asarray() == b.pages[i].asarray()).all() for i in (1, 2, 3)) and b.pages[0].description == 'first' and b.pages[3].is_tiled, [(len(b.pages), b.pages[0].description, b.pages[-1].is_tiled)])
    with tifffile.TiffFile(f'{d}/out2-pages.tif') as b: ok('a page deleted, one copied, one moved by the page', [p.shape for p in b.pages] == [(H, W, 3), (H, W, 3), (H, W), (120, 180, 3)] and (b.pages[1].asarray() == deep).all(), [p.shape for p in b.pages])
    with tifffile.TiffFile(f'{d}/out3-rgb16-lzw.tif') as b: ok('turned, mirrored and cropped with all 16 bits', (b.pages[0].asarray() == np.rot90(deep, -1)[:, ::-1][4:44, 6:46]).all(), b.pages[0].shape)
    e = Image.open(f'{d}/out-turned.tif').getexif(); ok('notes of the camera stay', e.get(0x010e) == 'A note' and e.get(0x0112, 1) == 1 and e.get_ifd(0x8769).get(0x9003) == '2026:12:31 10:00:00' and round(float(e[0x011a])) == 300, dict(e))
    for n in ('a.ico', 'old.ico'):
        p, q = Image.open(f'{d}/{n}', formats=['ICO']), Image.open(f'{d}/out-{n}', formats=['ICO']); ok(f'{n}: all sizes, one changed', sorted(p.ico.sizes()) == sorted(q.ico.sizes()) and all((np.array(p.ico.getimage(s).convert('RGBA')) == np.array(q.ico.getimage(s).convert('RGBA'))).all() == (s != (48, 48)) for s in p.ico.sizes()), (p.ico.sizes(), q.ico.sizes()))
    q = Image.open(f'{d}/out2-a.ico', formats=['ICO']); ok('an icon draws its other sizes', sorted(s[0] for s in q.ico.sizes()) == [16, 24, 32, 48, 64, 128, 256])
    p, q = (np.array(Image.open(f'{d}/{n}', formats=['ICO']).ico.getimage((16, 16)).convert('RGBA')) for n in ('old.ico', 'out3-old.ico')); p[3, 2:8] = (0, 255, 0, 255); ok('the pencil fills whole pixels and no others', (p == q).all(), np.argwhere((p != q).any(-1)).tolist()[:20])
    def film(p): im = Image.open(p); out = []; [(im.seek(i), out.append((np.array(im.convert('RGBA')), im.info.get('duration')))) for i in range(im.n_frames)]; return out, im.info.get('loop')
    for n in ('moving.gif', 'holes.gif', 'moving.webp', 'holes.webp', 'moving-apng.png', 'holes-apng.png', 'still.gif', 'still.webp', 'noise.webp'):
        (a, la), (b, lb) = film(f'{d}/{n}'), film(f'{d}/out-{n}'); at = 2 if len(a) > 1 else 0; far = ~disk(W, H, 8)
        def eq(p, q, m=slice(None)): p, q = p[m], q[m]; s = p[..., 3] > 0; return (p[..., 3] == q[..., 3]).all() and np.abs(p[s].astype(int) - q[s]).max(initial=0) <= (2 if n == 'still.gif' else 0)
        ok(f'{n}: one frame painted, all others the same, same times', len(a) == len(b) and la == lb and all(eq(p[0], q[0], far) if i == at else eq(p[0], q[0]) for i, (p, q) in enumerate(zip(a, b))) and [p[1] or None for p in a] == [q[1] or None for q in b] and b[at][0][H // 2, W // 2, 0] > 240 and b[at][0][H // 2, W // 2, 1] < 9, f'{len(a)} {len(b)} {la} {lb} {[eq(p[0], q[0]) for p, q in zip(a, b)]} {b[at][0][H//2, W//2]} {[q[1] for q in b]}')
        a, b = (os.path.getsize(f'{d}/{o}{n}') for o in ('', 'out-')); ok(f'{n}: about as small as it was', b < a * 1.6 + 1000, (a, b))
    a, b = (film(f'{d}/{n}')[0] for n in ('moving.gif', 'out2-moving.gif')); ok('frames deleted, turned around, and a text on all', len(b) == 7 and (b[0][0][:30] == a[7][0][:30]).all() and (b[6][0][:30] == a[0][0][:30]).all() and all((q[0][35:] != p[0][35:]).any() for p, q in zip(a[:2:-1], b)), len(b))
    a, b = (film(f'{d}/{n}')[0] for n in ('moving.gif', 'out3-moving.gif')); ok('a moving picture is turned as a whole', len(b) == 8 and all((np.rot90(p[0], -1) == q[0]).all() for p, q in zip(a, b)), [b[0][0].shape])
    for k in ('webp', 'png'): a, b = film(f'{d}/moving.gif'), film(f'{d}/out2-moving.{k}'); ok('a moving GIF saved as ' + k, len(a[0]) == len(b[0]) and all((p[0] == q[0]).all() for p, q in zip(a[0], b[0])) and [p[1] for p in a[0]] == [q[1] for q in b[0]], (len(b[0]), [q[1] for q in b[0]]))
    q = Image.open(f'{d}/out-rgb16.png'); ok('a PNG keeps its notes', q.text.get('Title') == 'A note' and round(q.info['dpi'][0]) == 300 if q.load() else 0)
    i, j = Image.open(f'{d}/wide.png'), Image.open(f'{d}/out-wide.png'); ok('a profile stays, and red is the red of a screen', i.info['icc_profile'] == j.info['icc_profile'] and np.abs(np.array(j)[H // 2, W // 2].astype(int) - (234, 51, 35)).max() < 4, np.array(j)[H // 2, W // 2])
    p, q = (open(f'{d}/{n}', 'rb').read() for n in ('a.cur', 'out-a.cur')); ok('a pointer keeps the spot it points with', p != q and p[:6] == q[:6] and all(p[10 + i * 16:14 + i * 16] == q[10 + i * 16:14 + i * 16] for i in range(3)), q[:54])
    for n in ('copy.tif', 'copy.tga', 'copy.qoi', 'copy.ico', 'copy.png'):
        q = np.array(Image.open(f'{d}/out-{n}').convert('RGB')); ok(f'saved as {n[5:]}', n == 'copy.ico' or (q == np.array(Image.open(f'{d}/out-copy.png').convert('RGB'))).all())
    sys.exit(bad > 0)
dict(make=make, check=check)[sys.argv[1]](sys.argv[2])
