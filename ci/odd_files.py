"""Makes a folder of awkward files for testing. Everything in it is invented here.

    python3 ci/odd_files.py <new folder> [--windows]
"""
import gzip, json, os, random, struct, sys, wave, zipfile, zlib
root = sys.argv[1]; win = "--windows" in sys.argv
os.makedirs(root)
random.seed(4)
def put(name, data=b""):
    p = os.path.join(root, name); os.makedirs(os.path.dirname(p), exist_ok=True)
    with open(p, "wb") as f: f.write(data if isinstance(data, bytes) else data.encode())
    return p
noise = random.randbytes
def png(w, h, bits=8, kind=2, body=None, cut=None):
    raw = body if body is not None else b"".join(b"\0" + bytes([(x * 7) % 256, (y * 5) % 256, 90][: {2: 3, 0: 1, 6: 3}[kind]] * w)[: w * {2: 3, 0: 1, 6: 4}[kind]].ljust(w * {2: 3, 0: 1, 6: 4}[kind], b"\x55") for y in range(h) for x in [y])
    c = lambda t, d: struct.pack(">I", len(d)) + t + d + struct.pack(">I", zlib.crc32(t + d))
    out = b"\x89PNG\r\n\x1a\n" + c(b"IHDR", struct.pack(">IIBBBBB", w, h, bits, kind, 0, 0, 0)) + c(b"IDAT", zlib.compress(raw)) + c(b"IEND", b"")
    return out[:cut]
every = "png jpg jpeg gif webp bmp ico svg tif heic avif mp4 mov mkv webm avi mp3 wav flac ogg m4a pdf docx xlsx pptx txt md json csv tsv html css js py rs c xml yaml toml ini log zip 7z exe lnk url msi dll ttf otf psd blend glb gguf db sqlite eml".split()
for e in every:
    if e in ("exe", "lnk", "msi", "url") and win: continue   # never something Windows could start
    put(f"empty/nothing.{e}")
    put(f"noise/noise.{e}", noise(3000))
    put(f"wrong/really-text.{e}", "This is only text.\n" * 20)
    put(f"wrong/really-picture.{e}", png(40, 30))
put("pictures/fine.png", png(320, 200)); put("pictures/cut short.png", png(320, 200, cut=400)); put("pictures/one pixel.png", png(1, 1))
put("pictures/very wide.png", png(6000, 2)); put("pictures/very tall.png", png(2, 6000)); put("pictures/grey.png", png(50, 50, kind=0)); put("pictures/see-through.png", png(50, 50, kind=6))
put("pictures/claims to be enormous.png", png(60000, 60000, body=b"\0" * 100)); put("pictures/claims zero.png", png(0, 0, body=b""))
put("pictures/bomb.png", png(20000, 20000, bits=1, kind=0, body=b"\0" * (20000 * 2501)))
put("pictures/loop.svg", '<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" viewBox="0 0 10 10"><g id="a"><use xlink:href="#a"/></g></svg>')
put("text/one long line.txt", "word " * 400000); put("text/many lines.log", "".join(f"{i} line\n" for i in range(300000)))
put("text/no newline at end.txt", "end"); put("text/only newlines.txt", "\n" * 5000); put("text/windows lines.txt", "a\r\nb\r\nc"); put("text/old mac lines.txt", "a\rb\rc")
put("text/utf16 little.txt", b"\xff\xfe" + "Grüße 日本語 🎉\nsecond".encode("utf-16-le")); put("text/utf16 big.txt", b"\xfe\xff" + "Grüße 日本語".encode("utf-16-be")); put("text/utf8 mark.txt", b"\xef\xbb\xbfhello")
put("text/latin1.txt", "café naïve".encode("latin-1")); put("text/broken utf8.txt", b"ok \xc3\x28 \xe2\x82 \xf0\x9f end"); put("text/zeros inside.txt", b"abc\0\0def"); put("text/right to left.txt", "שלום עולם مرحبا بالعالم")
put("text/stacked marks.txt", "Z" + "\u0351\u036e\u0321" * 200 + "algo\n" + "👩‍👩‍👧‍👦" * 50); put("text/control.txt", "".join(chr(c) for c in range(1, 32)) * 5); put("text/tabs.txt", "\t" * 300 + "x\n\tx")
put("data/deep.json", "[" * 100000 + "]" * 100000); put("data/broken.json", '{"a": [1, 2,'); put("data/big number.json", '{"a": 1e999999, "b": -0, "c": 123456789012345678901234567890}')
put("data/uneven.csv", 'a,b,c\n1,2\n1,2,3,4,5\n"open quote,1\n'); put("data/wide.csv", ",".join(f"c{i}" for i in range(3000)) + "\n" + ",".join("1" * 3000)); put("data/quotes.csv", 'x,y\n"a ""b"" c","line\nbreak"\n'); put("data/long.csv", "a,b\n" + "1,2\n" * 200000)
put("data/broken.md", "# \n\n```\nnever closed\n\n| a | b |\n|--\n| 1 |\n\n" + "> " * 500 + "deep\n" + "*" * 3000 + "\n" + "[a](" * 500); put("data/code.py", "def f(:\n  '''never closed\n" + "(" * 5000)
w = wave.open(os.path.join(root, "sound.wav"), "wb"); w.setnchannels(1); w.setsampwidth(2); w.setframerate(8000); w.writeframes(b"\0\x10" * 8000); w.close()
put("sound cut short.wav", open(os.path.join(root, "sound.wav"), "rb").read()[:60]); put("sound no samples.wav", open(os.path.join(root, "sound.wav"), "rb").read()[:44])
put("broken.pdf", "%PDF-1.7\n1 0 obj <<>> endobj\ntrailer <</Root 1 0 R>>"); put("broken.docx", noise(500))
with zipfile.ZipFile(os.path.join(root, "fine.zip"), "w") as z: z.writestr("../../escape.txt", "no"); z.writestr("a.txt", "yes")
names = ["no extension", ".hidden", ".only", "two  spaces.txt", "dots...many.txt", "UPPER.TXT", "a.b.c.tar.gz", "emoji 🎉🏳️‍🌈.txt", "日本語のファイル.txt", "שלום.txt", "é composed.txt", "e\u0301 apart.txt", "100% # & + = ; ' ! @ $ ^ ( ) [ ] { }.txt", "comma,pipe-ish.txt", "zero\u200bwidth.txt", "reversed\u202etxt.exe.txt", "-starts with dash.txt", "$HOME %PATH% `x`.txt", "x" * 200 + ".txt", "=1+1.txt", "file:name".replace(":", "-") + ".txt"]
if not win: names += ["back\\slash.txt", "colon:here.txt", "new\nline.txt", "pipe|bar.txt", 'quote".txt', "star*.txt", "trailing dot.", "trailing space ", "CON.txt"]
for n in names: put("names/" + n, "named oddly\n")
if not win:
    try:
        with open(os.path.join(root, "names").encode() + b"/bad-\xff-bytes.txt", "wb") as f: f.write(b"x")
    except OSError: pass   # Mac disks refuse such a name
deep = os.path.join(root, "deep")
for i in range(25 if win else 60): deep = os.path.join(deep, f"level{i:02}") if not win else os.path.join(deep, f"l{i}")
os.makedirs(deep); open(os.path.join(deep, "bottom.txt"), "w").write("bottom")
os.makedirs(os.path.join(root, "nothing here"))
for i in range(5000): put(f"five thousand/file {i:04}.txt", "x")
if not win:
    os.symlink("circle", os.path.join(root, "circle")); os.symlink("..", os.path.join(root, "up again")); os.symlink("/no/such/place", os.path.join(root, "leads nowhere.txt")); os.mkfifo(os.path.join(root, "pipe.txt"))
    with open(os.path.join(root, "huge and empty inside.bin"), "wb") as f: f.truncate(20 << 30)
    with open(os.path.join(root, "huge text.txt"), "wb") as f: f.write(b"start\n"); f.truncate(6 << 30)
    p = put("locked away.txt", "secret"); os.chmod(p, 0)
print(sum(len(f) for _, _, f in os.walk(root)), "files")
