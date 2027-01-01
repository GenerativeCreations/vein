"""Every kind of file Vein says it opens, and one made-up sample of each ending.

    python3 ci/every_type.py <new folder> [folder with real camera files]

TYPES is the list that is counted: one line is one type, however many endings it has. ci/every_type_run.py opens each sample.
"""
import bz2, gzip, io, json, os, random, shutil, struct, subprocess, sys, tempfile, zipfile
from email.message import EmailMessage

# group: name: endings, the first is the usual one
TYPES = {
"text": """
Plain text: txt nfo | Log: log | INI settings: ini cfg conf properties editorconfig | TOML: toml | YAML: yaml yml | JSON: json jsonc json5 | XML: xml
Web page: html htm | CSS: css | SCSS: scss | Less: less | JavaScript: js mjs cjs jsx jse | TypeScript: ts mts cts tsx | Python: py pyw | Rust: rs | Blood: blood
C: c h | C++: cpp cc cxx hpp | Objective-C: m mm | C#: cs | Java: java | Kotlin: kt kts | Swift: swift | Go: go | Ruby: rb | PHP: php | Lua: lua
Shell script: sh bash zsh fish command | PowerShell: ps1 psm1 | SQL: sql | GraphQL: graphql | Protocol Buffers: proto | R: r | Julia: jl | Dart: dart | Scala: scala
Clojure: clj | Elixir: ex exs | Erlang: erl | Haskell: hs | OCaml: ml | Vue: vue | Svelte: svelte | Astro: astro | GDScript: gd | Godot shader: gdshader
GLSL shader: glsl vert frag | HLSL shader: hlsl | WebGPU shader: wgsl | Unity shader: shader cginc | LaTeX: tex | BibTeX: bib | SubRip subtitles: srt
WebVTT subtitles: vtt | SubStation subtitles: ass | AppleScript: applescript | VBScript: vbs | Windows Script: wsf wsh | Linux launcher: desktop | Patch: diff patch
Environment settings: env | Lock file: lock | Git rules: gitignore gitattributes | Dockerfile: dockerfile | Makefile: makefile | CMake: cmake | Gradle: gradle
Windows registry: reg | Windows setup: inf | reStructuredText: rst | Org mode: org | AsciiDoc: adoc | Unity file: unity prefab asset meta mat | Godot scene: tscn tres
Unreal project: uproject | Visual Studio solution: sln | Visual Studio project: csproj vcxproj | Property list: plist | Markdown: md markdown mdx | CSV: csv | TSV: tsv""",
"picture": """
PNG: png | JPEG: jpg jpeg jpe jfif | GIF: gif | WebP: webp | BMP: bmp | QOI: qoi | Netpbm: ppm pgm | Targa: tga | TIFF: tif tiff | Photoshop: psd | Large Photoshop: psb
Radiance HDR: hdr | DirectDraw texture: dds | SVG: svg | HEIC: heic heif | AVIF: avif | JPEG XL: jxl | OpenEXR: exr | Icon: ico""",
"camera": """
Canon CR2: cr2 | Canon CR3: cr3 | Canon CRW: crw | Nikon NEF: nef | Nikon NRW: nrw | Sony ARW: arw | Sony SR2: sr2 | Sony SRF: srf | Digital Negative: dng | Panasonic RW2: rw2
Olympus ORF: orf | Fujifilm RAF: raf | Pentax PEF: pef | Samsung SRW: srw | Hasselblad 3FR: 3fr | Epson ERF: erf | Kodak KDC: kdc | Minolta MRW: mrw | Sigma X3F: x3f
Phase One IIQ: iiq | Leaf MOS: mos | Leica RWL: rwl""",
"sound": """
MP3: mp3 | WAV: wav | FLAC: flac | AAC in MPEG-4: m4a | AAC: aac | Ogg Vorbis: ogg oga | Opus: opus | Speex: spx | Windows Media Audio: wma | AIFF: aiff aif aifc | Audiobook: m4b | Ringtone: m4r
Matroska audio: mka | Core Audio: caf | AMR: amr | Dolby Digital: ac3 | Sun audio: au""",
"film": """
MP4: mp4 m4v | QuickTime: mov | Matroska: mkv mk3d | WebM: webm | AVI: avi | Windows Media Video: wmv | MPEG: mpg mpeg m2v | 3GPP: 3gp | 3GPP2: 3g2 | AVCHD: mts m2ts | Ogg video: ogv | Flash video: f4v | DVD video: vob""",
"document": """
PDF: pdf | Word: docx docm dotx | Word 97: doc dot | Excel: xlsx xlsm xltx | Excel 97: xls xlt | PowerPoint: pptx pptm potx ppsx | PowerPoint 97: ppt pps pot | Rich Text: rtf | OpenDocument text: odt ott | OpenDocument spreadsheet: ods ots
OpenDocument slides: odp otp | Outlook message: msg | Email: eml | TrueType font: ttf | OpenType font: otf | Web font: woff woff2 | Visio: vsdx vstx | EPUB: epub""",
"model": "STL: stl | Wavefront: obj | PLY: ply | glTF binary: glb | glTF: gltf | VRM avatar: vrm | Blender: blend | FBX: fbx",
"archive": """
ZIP: zip | 7-Zip: 7z | RAR: rar | TAR: tar | Gzip: gz tgz | Bzip2: bz2 tbz tbz2 | XZ: xz txz | Zstandard: zst tzst | Windows cabinet: cab | Disc image: iso
Comic book: cbz cbr cb7 cbt | Android app: apk | iPhone app: ipa | Python wheel: whl | NuGet package: nupkg | Firefox add-on: xpi | VS Code extension: vsix | LHA: lha lzh | CPIO: cpio | XAR: xar""",
}
def kinds():
    for group, text in TYPES.items():
        for one in text.replace("\n", "|").split("|"):
            if one.strip(): name, ends = one.rsplit(":", 1); yield group, name.strip(), ends.split()

WORDS = "Willow bench notes"
CODE = {
"txt": WORDS + "\nThe bench stands by the pond.\n", "log": "2026-05-01 09:12:03 INFO  bench painted\n2026-05-01 09:14:40 WARN  paint is wet\n",
"ini": "; bench\n[garden]\nbench = willow\nseats = 3\n", "toml": '[garden]\nbench = "willow"\nseats = 3\n', "yaml": "garden:\n  bench: willow\n  seats: 3\n",
"json": '{\n  "bench": "willow",\n  "seats": 3\n}\n', "xml": '<?xml version="1.0"?>\n<garden>\n  <bench seats="3">willow</bench>\n</garden>\n',
"html": "<!doctype html>\n<html><body><h1>Willow bench</h1><p>Three seats.</p></body></html>\n", "css": ".bench {\n  color: #3a7d44;\n  width: 120px;\n}\n",
"scss": "$willow: #3a7d44;\n.bench {\n  &:hover { color: $willow; }\n}\n", "less": "@willow: #3a7d44;\n.bench { color: @willow; }\n",
"js": "// seats\nexport function seats(bench) {\n  return bench.planks * 3;\n}\n", "ts": "interface Bench { planks: number }\nexport const seats = (b: Bench): number => b.planks * 3;\n",
"py": "def seats(planks):\n    \"\"\"Three to a plank.\"\"\"\n    return planks * 3\n", "rs": "/// Seats on a bench.\npub fn seats(planks: u32) -> u32 {\n    planks * 3\n}\n",
"blood": "/// Seats on a bench.\npub fn seats(planks: u32) -> u32 { planks * 3 }\n", "c": "#include <stdio.h>\n\nint main(void) {\n    printf(\"%d seats\\n\", 3);\n    return 0;\n}\n",
"cpp": "#include <iostream>\n\nclass Bench {\npublic:\n    int seats() const { return 3; }\n};\n", "m": "#import <Foundation/Foundation.h>\n\n@interface Bench : NSObject\n@property int seats;\n@end\n",
"cs": "public class Bench\n{\n    public int Seats { get; set; } = 3;\n}\n", "java": "public class Bench {\n    private final int seats = 3;\n    public int seats() { return seats; }\n}\n",
"kt": "data class Bench(val planks: Int) {\n    val seats get() = planks * 3\n}\n", "swift": "struct Bench {\n    let planks: Int\n    var seats: Int { planks * 3 }\n}\n",
"go": "package garden\n\n// Seats on a bench.\nfunc Seats(planks int) int {\n\treturn planks * 3\n}\n", "rb": "class Bench\n  def seats\n    planks * 3\n  end\nend\n",
"php": "<?php\nfunction seats(int $planks): int {\n    return $planks * 3;\n}\n", "lua": "local function seats(planks)\n  return planks * 3\nend\n", "sh": "#!/bin/sh\n# Counts seats.\nfor plank in 1 2 3; do\n  echo \"$plank\"\ndone\n",
"ps1": "function Get-Seats($planks) {\n    return $planks * 3\n}\n", "sql": "SELECT name, seats\nFROM bench\nWHERE seats > 2;\n", "graphql": "type Bench {\n  name: String!\n  seats: Int\n}\n",
"proto": 'syntax = "proto3";\nmessage Bench {\n  string name = 1;\n  int32 seats = 2;\n}\n', "r": "seats <- function(planks) {\n  planks * 3\n}\n", "jl": "function seats(planks)\n    planks * 3\nend\n",
"dart": "class Bench {\n  final int seats = 3;\n}\n", "scala": "case class Bench(planks: Int) {\n  def seats: Int = planks * 3\n}\n", "clj": "(defn seats [planks]\n  (* planks 3))\n",
"ex": "defmodule Bench do\n  def seats(planks), do: planks * 3\nend\n", "erl": "-module(bench).\n-export([seats/1]).\nseats(Planks) -> Planks * 3.\n", "hs": "seats :: Int -> Int\nseats planks = planks * 3\n",
"ml": "let seats planks = planks * 3\n", "vue": "<template>\n  <p>{{ seats }} seats</p>\n</template>\n<script setup>\nconst seats = 3\n</script>\n", "svelte": "<script>\n  let seats = 3;\n</script>\n<p>{seats} seats</p>\n",
"astro": "---\nconst seats = 3;\n---\n<p>{seats} seats</p>\n", "gd": "extends Node2D\n\nvar seats := 3\n\nfunc _ready():\n\tprint(seats)\n", "gdshader": "shader_type canvas_item;\nvoid fragment() {\n\tCOLOR.rgb *= 0.5;\n}\n",
"glsl": "#version 330\nout vec4 color;\nvoid main() { color = vec4(0.2, 0.5, 0.3, 1.0); }\n", "hlsl": "float4 main(float2 uv : TEXCOORD) : SV_Target {\n    return float4(uv, 0, 1);\n}\n",
"wgsl": "@fragment\nfn main() -> @location(0) vec4<f32> {\n  return vec4<f32>(0.2, 0.5, 0.3, 1.0);\n}\n", "shader": 'Shader "Garden/Willow" {\n    SubShader {\n        Pass { Color (0.2, 0.5, 0.3, 1) }\n    }\n}\n',
"tex": "\\documentclass{article}\n\\begin{document}\nThe willow bench has $3$ seats.\n\\end{document}\n", "bib": "@book{willow,\n  title = {Willow Benches},\n  year = {2026}\n}\n",
"srt": "1\n00:00:01,000 --> 00:00:03,000\nThe bench is wet.\n", "vtt": "WEBVTT\n\n00:01.000 --> 00:03.000\nThe bench is wet.\n", "ass": "[Script Info]\nTitle: Bench\n\n[Events]\nDialogue: 0,0:00:01.00,0:00:03.00,Default,,0,0,0,,The bench is wet.\n",
"applescript": 'tell application "Finder"\n    display dialog "The bench is wet."\nend tell\n', "vbs": 'Dim seats\nseats = 3\nMsgBox seats & " seats"\n', "wsf": '<job>\n  <script language="VBScript">\n    WScript.Echo "bench"\n  </script>\n</job>\n',
"desktop": "[Desktop Entry]\nType=Application\nName=Bench\nExec=bench\n", "diff": "--- a/bench.txt\n+++ b/bench.txt\n@@ -1 +1 @@\n-oak\n+willow\n", "env": "BENCH=willow\nSEATS=3\n", "lock": '[[package]]\nname = "bench"\nversion = "1.0.3"\n',
"gitignore": "out/\n*.log\n", "dockerfile": 'FROM alpine:3\nRUN apk add willow\nCMD ["bench"]\n', "makefile": "bench: planks\n\tcc -o bench planks.c\n", "cmake": "cmake_minimum_required(VERSION 3.20)\nproject(bench C)\nadd_executable(bench main.c)\n",
"gradle": "plugins { id 'java' }\ndependencies { implementation 'garden:bench:1.0' }\n", "reg": 'Windows Registry Editor Version 5.00\n\n[HKEY_CURRENT_USER\\Software\\Bench]\n"Seats"=dword:00000003\n', "inf": "[Version]\nSignature=\"$Windows NT$\"\nClass=Bench\n",
"rst": "Willow bench\n============\n\n* three seats\n* one coat of paint\n", "org": "* Willow bench\n** TODO paint it\n", "adoc": "= Willow bench\n\n* three seats\n", "unity": "%YAML 1.1\n--- !u!1 &100\nGameObject:\n  m_Name: Bench\n",
"tscn": '[gd_scene format=3]\n\n[node name="Bench" type="Node2D"]\n', "uproject": '{\n  "FileVersion": 3,\n  "EngineAssociation": "5.4"\n}\n', "sln": "Microsoft Visual Studio Solution File, Format Version 12.00\nProject(\"{1}\") = \"Bench\", \"Bench.csproj\", \"{2}\"\nEndProject\n",
"csproj": '<Project Sdk="Microsoft.NET.Sdk">\n  <PropertyGroup>\n    <OutputType>Exe</OutputType>\n  </PropertyGroup>\n</Project>\n',
"plist": '<?xml version="1.0" encoding="UTF-8"?>\n<plist version="1.0"><dict><key>Seats</key><integer>3</integer></dict></plist>\n', "md": "# Willow bench\n\nIt has **three** seats.\n\n- paint\n- sand\n",
"csv": "bench,seats\nwillow,3\noak,2\n", "tsv": "bench\tseats\nwillow\t3\noak\t2\n",
}

_W, _X, _P = b"vnd.openxmlformats-officedocument.wordprocessingml.document.main", b"vnd.openxmlformats-officedocument.spreadsheetml.sheet.main", b"vnd.openxmlformats-officedocument.presentationml.presentation.main"
TWINS = {"docm": (_W, b"vnd.ms-word.document.macroEnabled.main"), "dotx": (_W, _W.replace(b"document.main", b"template.main")), "xlsm": (_X, b"vnd.ms-excel.sheet.macroEnabled.main"), "xltx": (_X, _X.replace(b"sheet.main", b"template.main")),
    "pptm": (_P, b"vnd.ms-powerpoint.presentation.macroEnabled.main"), "potx": (_P, _P.replace(b"presentation.main", b"template.main")), "ppsx": (_P, _P.replace(b"presentation.main", b"slideshow.main")), **{e: (b"", b"") for e in "dot xlt pps pot ott ots otp vstx".split()}}
def run(*a, **k): subprocess.run(list(a), check=True, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL, **k)
FF = ["ffmpeg", "-y", "-hide_banner"]
class Maker:
    def __init__(s, root, raws):
        from PIL import Image, ImageDraw
        s.root, s.raws, s.t = root, raws, tempfile.mkdtemp(); os.makedirs(root)
        im = Image.new("RGB", (480, 320), (146, 196, 222)); d = ImageDraw.Draw(im)
        d.rectangle((0, 210, 480, 320), fill=(92, 148, 82)); d.ellipse((380, 30, 440, 90), fill=(250, 214, 90)); d.rectangle((120, 170, 340, 190), fill=(150, 96, 52)); d.rectangle((135, 190, 150, 240), fill=(120, 74, 40)); d.rectangle((310, 190, 325, 240), fill=(120, 74, 40))
        s.im = im; s.png = s.t + "/pic.png"; im.save(s.png)
        s.wav = s.t + "/tone.wav"; run(*FF, "-f", "lavfi", "-i", "sine=440:d=3", "-ar", "44100", "-ac", "2", s.wav)
        s.mov = s.t + "/film.mkv"; run(*FF, "-f", "lavfi", "-i", "testsrc2=s=640x360:r=25:d=3", "-i", s.wav, "-c:v", "ffv1", "-c:a", "pcm_s16le", s.mov)
        s.inner = s.t + "/inner"; os.makedirs(s.inner + "/garden"); open(s.inner + "/bench.txt", "w").write(CODE["txt"]); shutil.copy(s.png, s.inner + "/garden/bench.png")
    def put(s, e, b): open(f"{s.root}/bench.{e}", "wb").write(b)
    def make(s, group, ends):
        for e in ends: getattr(s, group)(e, ends[0])
    def text(s, e, first):
        b = CODE.get(e, CODE[first])
        if e == "dockerfile" or e == "makefile": open(f"{s.root}/{e.capitalize()}", "w").write(b)
        s.put(e, b.encode())
    def picture(s, e, first):
        o = f"{s.root}/bench.{e}"; im = s.im
        if first in ("png", "gif", "webp", "bmp", "ppm", "tga", "tif", "ico", "jpg", "dds"):
            fmt = {"ppm": "PPM", "tga": "TGA", "tif": "TIFF", "ico": "ICO", "jpg": "JPEG", "dds": "DDS"}.get(first, first.upper()); (im.convert("L") if e == "pgm" else im.resize((256, 256)) if e == "ico" else im).save(o, fmt, **({"compression": "tiff_lzw"} if first == "tif" else {}))
        elif first == "qoi": run(*FF, "-i", s.png, "-c:v", "qoi", "-f", "image2", "-update", "1", o)
        elif first in ("hdr", "exr"):  # These two hold light, not the numbers a screen takes.
            im = s.im.transpose(1); light = [(v / 255 / 12.92 if v <= 10 else ((v / 255 + 0.055) / 1.055) ** 2.4) for v in range(256)]; raw = s.t + "/light.pfm"
            open(raw, "wb").write(b"PF\n%d %d\n-1.0\n" % im.size + struct.pack(f"<{im.width * im.height * 3}f", *(light[v] for v in im.tobytes()))); run(*FF, "-i", raw, "-pix_fmt", "gbrpf32le", "-c:v", first, "-f", "image2", "-update", "1", o)
        elif first in ("psd", "psb"): s.put(e, psd(im, first == "psb"))
        elif first == "svg": s.put(e, b'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 480 320"><rect width="480" height="320" fill="#92c4de"/><rect y="210" width="480" height="110" fill="#5c9452"/><circle cx="410" cy="60" r="30" fill="#fad65a"/><rect x="120" y="170" width="220" height="20" fill="#966034"/></svg>')
        elif first == "heic": import pillow_heif; pillow_heif.from_pillow(im).save(o, quality=80)
        elif first == "avif": run("avifenc", s.png, o)
        elif first == "jxl": run("cjxl", s.png, o)
    def camera(s, e, first):
        for n in os.listdir(s.raws) if s.raws else []:
            if n.lower().endswith("." + e): shutil.copy(f"{s.raws}/{n}", f"{s.root}/bench.{e}"); return
        print("no real camera file for", e)
    def sound(s, e, first):
        o, a = f"{s.root}/bench.{e}", {"mp3": [], "wav": [], "flac": [], "m4a": ["-c:a", "aac"], "aac": ["-c:a", "aac", "-f", "adts"], "ogg": ["-c:a", "libvorbis", "-f", "ogg"], "opus": ["-c:a", "libopus"], "spx": ["-c:a", "libspeex", "-ar", "32000", "-ac", "1", "-f", "ogg"],
            "wma": [], "aiff": ["-f", "aiff"], "m4b": ["-c:a", "aac", "-f", "ipod"], "m4r": ["-c:a", "aac", "-f", "ipod"], "mka": ["-c:a", "libvorbis", "-f", "matroska"], "caf": ["-c:a", "pcm_s16be"], "ac3": [], "au": []}
        if e == "amr": s.put(e, amr()); return
        run(*FF, "-i", s.wav, *a[first], o)
    def film(s, e, first):
        o, x = f"{s.root}/bench.{e}", ["-c:v", "libx264", "-pix_fmt", "yuv420p", "-c:a", "aac"]
        a = {"mp4": x + ["-f", "mp4"], "mov": x, "mkv": x + ["-f", "matroska"], "webm": ["-c:v", "libvpx-vp9", "-b:v", "500k", "-c:a", "libopus"], "avi": ["-c:v", "mpeg4", "-vtag", "XVID", "-c:a", "libmp3lame"], "wmv": ["-c:v", "wmv2", "-c:a", "wmav2"], "mpg": ["-c:v", "mpeg2video", "-c:a", "mp2", "-f", "vob" if e == "vob" else "mpeg"],
             "3gp": x + ["-f", "3gp"], "3g2": x + ["-f", "3g2"], "mts": ["-c:v", "libx264", "-pix_fmt", "yuv420p", "-c:a", "ac3", "-f", "mpegts", "-mpegts_m2ts_mode", "1"], "ogv": ["-c:v", "libtheora", "-c:a", "libvorbis", "-f", "ogg"], "f4v": x + ["-f", "f4v"], "vob": ["-c:v", "mpeg2video", "-c:a", "ac3", "-f", "vob"]}[first]
        if e == "m2v": a = ["-c:v", "mpeg2video", "-an", "-f", "mpeg2video"]
        run(*FF, "-i", s.mov, *a, o)
    def document(s, e, first):
        o = f"{s.root}/bench.{e}"
        if e in TWINS:  # The same file under the name of its twin, and for Office with the word inside that says which one it is.
            b = open(f"{s.root}/bench.{first}", "rb").read(); was, now = TWINS[e]
            if was:
                z = zipfile.ZipFile(io.BytesIO(b)); w = io.BytesIO(); y = zipfile.ZipFile(w, "w", zipfile.ZIP_DEFLATED)
                for i in z.namelist(): d = z.read(i); y.writestr(i, d.replace(was, now) if i == "[Content_Types].xml" else d)
                y.close(); b = w.getvalue()
            s.put(e, b)
        elif e in ("woff", "woff2"):
            from fontTools.ttLib import TTFont
            f = TTFont(io.BytesIO(font("ttf"))); f.flavor = e; f.save(o)
        elif e == "eml":
            m = EmailMessage(); m["From"] = "Ana <ana@example.com>"; m["To"] = "Ben <ben@example.com>"; m["Subject"] = WORDS; m["Date"] = "Fri, 01 May 2026 09:12:03 +0000"; m.set_content("The bench is dry now.\n"); m.add_alternative("<p>The bench is <b>dry</b> now.</p>", subtype="html"); m.add_attachment(open(s.png, "rb").read(), "image", "png", filename="bench.png"); s.put(e, m.as_bytes())
        elif e in ("ttf", "otf"): s.put(e, font(e))
        elif e == "msg": s.put(e, msg())
        elif e == "vsdx": s.put(e, vsdx())
        elif e == "epub":
            z = zipfile.ZipFile(o, "w"); z.writestr("mimetype", "application/epub+zip"); z.writestr("META-INF/container.xml", '<?xml version="1.0"?><container version="1.0" xmlns="urn:oasis:names:tc:opendocument:xmlns:container"><rootfiles><rootfile full-path="b.opf" media-type="application/oebps-package+xml"/></rootfiles></container>')
            z.writestr("b.opf", '<?xml version="1.0"?><package xmlns="http://www.idpf.org/2007/opf" version="3.0" unique-identifier="i"><metadata xmlns:dc="http://purl.org/dc/elements/1.1/"><dc:identifier id="i">b</dc:identifier><dc:title>Willow bench</dc:title><dc:language>en</dc:language></metadata><manifest><item id="a" href="a.xhtml" media-type="application/xhtml+xml"/></manifest><spine><itemref idref="a"/></spine></package>')
            z.writestr("a.xhtml", '<html xmlns="http://www.w3.org/1999/xhtml"><head><title>One</title></head><body><h1>One</h1><p>The bench stands by the pond.</p></body></html>'); z.close()
        else:
            kind = {"docx": "w", "doc": "w", "rtf": "w", "odt": "w", "pdf": "w", "xlsx": "c", "xls": "c", "ods": "c", "pptx": "i", "ppt": "i", "odp": "i"}[e]
            src = s.t + {"w": "/w.html", "c": "/c.csv", "i": "/i.fodp"}[kind]
            open(src, "w").write({"w": "<html><body><h1>Willow bench</h1><p>The bench has <b>three</b> seats and stands by the pond.</p><table border=1><tr><td>willow</td><td>3</td></tr><tr><td>oak</td><td>2</td></tr></table></body></html>", "c": "bench,seats,price\nwillow,3,120.5\noak,2,=B3*40\n", "i": FODP}[kind])
            flt = {"w": {"docx": "docx:MS Word 2007 XML", "doc": "doc:MS Word 97", "rtf": "rtf:Rich Text Format", "odt": "odt:writer8", "pdf": "pdf:writer_web_pdf_Export"}, "c": {}, "i": {}}[kind].get(e, e)
            run("soffice", f"-env:UserInstallation=file://{s.t}/lo", "--headless", *(["--infilter=HTML (StarWriter)"] if kind == "w" else []), "--convert-to", flt, "--outdir", s.t + "/out", src); shutil.copy(f"{s.t}/out/{kind}.{e}", o)
    def model(s, e, first):
        P = [(-1, 0, -1), (1, 0, -1), (1, 0, 1), (-1, 0, 1), (0, 1.6, 0)]; F = [(0, 1, 2), (0, 2, 3), (1, 0, 4), (2, 1, 4), (3, 2, 4), (0, 3, 4)]
        if e in ("blend", "fbx"): s.put(e, open(os.path.join(os.path.dirname(os.path.abspath(__file__)), "models", {"blend": "bench_53.blend", "fbx": "bench.fbx"}[e]), "rb").read()); return
        if e == "stl": s.put(e, ("solid b\n" + "".join("facet normal 0 0 0\nouter loop\n" + "".join("vertex %g %g %g\n" % P[i] for i in f) + "endloop\nendfacet\n" for f in F) + "endsolid b\n").encode())
        elif e == "obj": s.put(e, ("".join("v %g %g %g\n" % p for p in P) + "".join("f %d %d %d\n" % tuple(i + 1 for i in f) for f in F)).encode())
        elif e == "ply": s.put(e, ("ply\nformat ascii 1.0\nelement vertex 5\nproperty float x\nproperty float y\nproperty float z\nelement face 6\nproperty list uchar int vertex_indices\nend_header\n" + "".join("%g %g %g\n" % p for p in P) + "".join("3 %d %d %d\n" % f for f in F)).encode())
        else:
            import base64
            b = b"".join(struct.pack("<3f", *p) for p in P) + b"".join(struct.pack("<3H", *f) for f in F)
            j = {"asset": {"version": "2.0"}, "scene": 0, "scenes": [{"nodes": [0]}], "nodes": [{"mesh": 0}], "meshes": [{"primitives": [{"attributes": {"POSITION": 0}, "indices": 1}]}], "buffers": [{"byteLength": len(b)}], "bufferViews": [{"buffer": 0, "byteLength": 60}, {"buffer": 0, "byteOffset": 60, "byteLength": 36}],
                 "accessors": [{"bufferView": 0, "componentType": 5126, "count": 5, "type": "VEC3", "min": [-1, 0, -1], "max": [1, 1.6, 1]}, {"bufferView": 1, "componentType": 5123, "count": 18, "type": "SCALAR"}]}
            if e == "gltf": j["buffers"][0]["uri"] = "data:application/octet-stream;base64," + base64.b64encode(b).decode(); s.put(e, json.dumps(j).encode()); return
            t = json.dumps(j).encode(); t += b" " * (-len(t) % 4); s.put(e, struct.pack("<4sII", b"glTF", 2, 20 + len(t) + 8 + len(b)) + struct.pack("<I4s", len(t), b"JSON") + t + struct.pack("<I4s", len(b), b"BIN\0") + b)
    def archive(s, e, first):
        o = os.path.abspath(f"{s.root}/bench.{e}"); names = ["bench.txt", "garden/bench.png"]
        zips = ("zip", "cbz", "apk", "ipa", "whl", "nupkg", "xpi", "vsix"); tar = lambda *a: run("bsdtar", *a, "-cf", o, *names, cwd=s.inner)
        if e in ("cbr", "rar"): s.put(e, rar([(n, open(f"{s.inner}/{n}", "rb").read()) for n in names]))
        elif e in zips: tar("--format", "zip")
        elif e in ("7z", "cb7"): tar("--format", "7zip")
        elif e in ("tar", "cbt"): tar()
        elif e == "gz": s.put("txt.gz", gzip.compress(CODE["txt"].encode()))
        elif e == "bz2": s.put("tar.bz2", b""); o = f"{s.root}/bench.tar.bz2"; o = os.path.abspath(o); tar("-j")
        elif e == "xz": o = os.path.abspath(f"{s.root}/bench.tar.xz"); tar("-J")
        elif e == "zst": o = os.path.abspath(f"{s.root}/bench.tar.zst"); tar("--zstd")
        elif e == "tgz": tar("-z")
        elif e in ("tbz", "tbz2"): tar("-j")
        elif e == "txz": tar("-J")
        elif e == "tzst": tar("--zstd")
        elif e == "cab": run("gcab", "-c", o, *names, cwd=s.inner)
        elif e == "iso": tar("--format", "iso9660")
        elif e == "cpio": tar("--format", "cpio")
        elif e == "xar": tar("--format", "xar")
        elif e in ("lha", "lzh"): s.put(e, lha([(n, open(f"{s.inner}/{n}", "rb").read()) for n in names]))

FODP = """<?xml version="1.0" encoding="UTF-8"?><office:document xmlns:office="urn:oasis:names:tc:opendocument:xmlns:office:1.0" xmlns:draw="urn:oasis:names:tc:opendocument:xmlns:drawing:1.0" xmlns:text="urn:oasis:names:tc:opendocument:xmlns:text:1.0" xmlns:svg="urn:oasis:names:tc:opendocument:xmlns:svg-compatible:1.0" office:version="1.2" office:mimetype="application/vnd.oasis.opendocument.presentation"><office:body><office:presentation>
<draw:page draw:name="One"><draw:frame svg:x="3cm" svg:y="3cm" svg:width="20cm" svg:height="4cm"><draw:text-box><text:p>Willow bench</text:p></draw:text-box></draw:frame></draw:page>
<draw:page draw:name="Two"><draw:frame svg:x="3cm" svg:y="3cm" svg:width="20cm" svg:height="4cm"><draw:text-box><text:p>Three seats by the pond</text:p></draw:text-box></draw:frame></draw:page></office:presentation></office:body></office:document>"""

def psd(im, big):
    w, h = im.size; b = im.tobytes(); planes = b"".join(b[c::3] for c in range(3)); n = ">Q" if big else ">I"
    return b"8BPS" + struct.pack(">H6xHIIHH", 2 if big else 1, 3, h, w, 8, 3) + struct.pack(">II", 0, 0) + struct.pack(n, 0) + struct.pack(">H", 0) + planes
def amr():  # 3 s of the codec's own rest frames and a few with random bits, 12.2 kbit/s
    r = random.Random(1); return b"#!AMR\n" + b"".join(b"\x3c" + r.randbytes(31) for _ in range(150))
def font(kind):
    from fontTools.fontBuilder import FontBuilder
    from fontTools.pens.ttGlyphPen import TTGlyphPen
    from fontTools.pens.t2CharStringPen import T2CharStringPen
    names = [".notdef", "space"] + [chr(c) for c in range(65, 91)] + [chr(c) for c in range(97, 123)]
    f = FontBuilder(1000, isTTF=kind == "ttf"); f.setupGlyphOrder(names); f.setupCharacterMap({32: "space", **{ord(n): n for n in names[2:]}})
    def draw(pen, n):
        if n == "space": return
        k = ord(n[0]); top = 700 if n.isupper() else 480
        for i in range(3):
            if k >> i & 1 or i == 0: x = 80 + i * 150; pen.moveTo((x, 0)); pen.lineTo((x, top)); pen.lineTo((x + 90, top)); pen.lineTo((x + 90, 0)); pen.closePath()
        if k & 8: pen.moveTo((80, top // 2)); pen.lineTo((80, top // 2 + 80)); pen.lineTo((470, top // 2 + 80)); pen.lineTo((470, top // 2)); pen.closePath()
    gl = {}
    for n in names:
        p = TTGlyphPen(None) if kind == "ttf" else T2CharStringPen(560, None); draw(p, n); gl[n] = p.glyph() if kind == "ttf" else p.getCharString()
    if kind == "ttf": f.setupGlyf(gl)
    else: f.setupCFF("Bench-Regular", {"FullName": "Bench Regular"}, gl, {})
    f.setupHorizontalMetrics({n: (560, 80) for n in names}); f.setupHorizontalHeader(ascent=800, descent=-200); f.setupNameTable({"familyName": "Bench", "styleName": "Regular", "fullName": "Bench Regular", "psName": "Bench-Regular"}); f.setupOS2(sTypoAscender=800, usWinAscent=800, usWinDescent=200); f.setupPost()
    o = io.BytesIO(); f.save(o); return o.getvalue()
def vsdx():
    o = io.BytesIO(); z = zipfile.ZipFile(o, "w"); V = "http://schemas.microsoft.com/office/visio/2012/main"; R = "http://schemas.openxmlformats.org/officeDocument/2006/relationships"; P = "http://schemas.openxmlformats.org/package/2006"; M = "http://schemas.microsoft.com/visio/2010/relationships"
    z.writestr("[Content_Types].xml", f'<?xml version="1.0"?><Types xmlns="{P}/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/visio/document.xml" ContentType="application/vnd.ms-visio.drawing.main+xml"/><Override PartName="/visio/pages/pages.xml" ContentType="application/vnd.ms-visio.pages+xml"/><Override PartName="/visio/pages/page1.xml" ContentType="application/vnd.ms-visio.page+xml"/></Types>')
    z.writestr("_rels/.rels", f'<?xml version="1.0"?><Relationships xmlns="{P}/relationships"><Relationship Id="r1" Type="{M}/document" Target="visio/document.xml"/></Relationships>'); z.writestr("visio/document.xml", f'<?xml version="1.0"?><VisioDocument xmlns="{V}" xmlns:r="{R}"/>')
    z.writestr("visio/_rels/document.xml.rels", f'<?xml version="1.0"?><Relationships xmlns="{P}/relationships"><Relationship Id="r1" Type="{M}/pages" Target="pages/pages.xml"/></Relationships>')
    z.writestr("visio/pages/pages.xml", f'<?xml version="1.0"?><Pages xmlns="{V}" xmlns:r="{R}"><Page ID="0" Name="Garden"><PageSheet><Cell N="PageWidth" V="8.5"/><Cell N="PageHeight" V="11"/></PageSheet><Rel r:id="r1"/></Page></Pages>'); z.writestr("visio/pages/_rels/pages.xml.rels", f'<?xml version="1.0"?><Relationships xmlns="{P}/relationships"><Relationship Id="r1" Type="{M}/page" Target="page1.xml"/></Relationships>')
    box = lambda i, x, y, t: f'<Shape ID="{i}" Type="Shape"><Cell N="PinX" V="{x}"/><Cell N="PinY" V="{y}"/><Cell N="Width" V="2"/><Cell N="Height" V="1"/><Cell N="LocPinX" V="1"/><Cell N="LocPinY" V="0.5"/><Cell N="FillForegnd" V="#d8e8c8"/><Section N="Geometry" IX="0"><Row T="MoveTo" IX="1"><Cell N="X" V="0"/><Cell N="Y" V="0"/></Row><Row T="LineTo" IX="2"><Cell N="X" V="2"/><Cell N="Y" V="0"/></Row><Row T="LineTo" IX="3"><Cell N="X" V="2"/><Cell N="Y" V="1"/></Row><Row T="LineTo" IX="4"><Cell N="X" V="0"/><Cell N="Y" V="1"/></Row><Row T="LineTo" IX="5"><Cell N="X" V="0"/><Cell N="Y" V="0"/></Row></Section><Text>{t}</Text></Shape>'
    z.writestr("visio/pages/page1.xml", f'<?xml version="1.0"?><PageContents xmlns="{V}" xmlns:r="{R}"><Shapes>{box(1, 2.5, 9, "Willow bench")}{box(2, 6, 9, "Pond")}<Shape ID="3" Type="Shape"><Cell N="BeginX" V="3.5"/><Cell N="BeginY" V="9"/><Cell N="EndX" V="5"/><Cell N="EndY" V="9"/><Cell N="PinX" V="4.25"/><Cell N="PinY" V="9"/><Cell N="Width" V="1.5"/><Cell N="Height" V="0"/><Cell N="LocPinX" V="0.75"/><Cell N="LocPinY" V="0"/><Section N="Geometry" IX="0"><Cell N="NoFill" V="1"/><Row T="MoveTo" IX="1"><Cell N="X" V="0"/><Cell N="Y" V="0"/></Row><Row T="LineTo" IX="2"><Cell N="X" V="1.5"/><Cell N="Y" V="0"/></Row></Section></Shape></Shapes></PageContents>'); z.close(); return o.getvalue()
def msg():
    """An Outlook message: a compound file with a stream for each property."""
    u = lambda s: s.encode("utf-16-le"); S = [("__properties_version1.0", b"\0" * 32 + struct.pack("<IIQ", 0x00390040, 6, 134221435230000000))]
    for tag, t in ((0x001A, "IPM.Note"), (0x0037, WORDS), (0x0C1A, "Ana"), (0x0C1F, "ana@example.com"), (0x0E04, "Ben"), (0x1000, "The bench is dry now.\r\n")): S.append((f"__substg1.0_{tag:04X}001F", u(t)))
    # every stream is padded past 4096 bytes would change its length, so small ones go in the mini stream
    mini = b""; ent = []
    for n, d in S: ent.append((n, 2, len(mini) // 64, len(d))); mini += d + b"\0" * (-len(d) % 64)
    mn = len(mini) // 64; mfat = []
    for n, d in S: k = (len(d) + 63) // 64; b = len(mfat); mfat += [b + i + 1 for i in range(k - 1)] + [0xFFFFFFFE]
    order = sorted(range(len(ent)), key=lambda i: (len(ent[i][0]), ent[i][0].upper())); rows = [("Root Entry", 5, None, len(mini))] + [ent[i] for i in order]
    ds = (len(rows) * 128 + 511) // 512; ms = (len(mini) + 511) // 512; dirs = b""
    def tree(lo, hi):
        if lo >= hi: return 0xFFFFFFFF
        m = (lo + hi) // 2; kids[m] = (tree(lo, m), tree(m + 1, hi)); return m
    kids = {}; top = tree(1, len(rows))
    for i, (n, t, at, size) in enumerate(rows):
        l, r = kids.get(i, (0xFFFFFFFF, 0xFFFFFFFF)); dirs += u(n).ljust(64, b"\0") + struct.pack("<HBBIII", len(n) * 2 + 2, t, 1, l, r, top if i == 0 else 0xFFFFFFFF) + (bytes.fromhex("0b0d020000000000c000000000000046") if i == 0 else b"\0" * 16) + b"\0" * 20 + struct.pack("<IQ", 2 + ds if i == 0 else at, size)
    dirs += (b"\0" * 68 + b"\xff" * 12 + b"\0" * 48) * ((-len(rows)) % 4)
    fat = [0xFFFFFFFD] + [2 + i for i in range(ds - 1)] + [0xFFFFFFFE] + [2 + ds + i for i in range(ms - 1)] + [0xFFFFFFFE] + [0xFFFFFFFE]
    fat[1:1 + ds] = [1 + i + 1 for i in range(ds - 1)] + [0xFFFFFFFE]; fat[1 + ds:1 + ds + ms] = [1 + ds + i + 1 for i in range(ms - 1)] + [0xFFFFFFFE]; fat[1 + ds + ms:] = [0xFFFFFFFE]
    dirs = dirs[:116] + struct.pack("<I", 1 + ds) + dirs[120:]
    head = bytes.fromhex("d0cf11e0a1b11ae1") + b"\0" * 16 + struct.pack("<HHHHH6xIIIIIIIIII", 0x3E, 3, 0xFFFE, 9, 6, 0, 1, 1, 0, 4096, 1 + ds + ms, 1, 0xFFFFFFFE, 0, 0) + b"\xff" * 432
    return head + b"".join(struct.pack("<I", v) for v in fat).ljust(512, b"\xff") + dirs + mini.ljust(ms * 512, b"\0") + b"".join(struct.pack("<I", v) for v in mfat).ljust(512, b"\xff")
def rar(files):
    """RAR 4 without packing, which any program that reads RAR understands."""
    import zlib
    c = lambda b: struct.pack("<H", zlib.crc32(b) & 0xFFFF); out = b"Rar!\x1a\x07\0"; h = b"\x73" + struct.pack("<HHHI", 0, 13, 0, 0); out += c(h) + h
    for n, d in files: n = n.replace("/", "\\").encode(); h = b"\x74" + struct.pack("<HHIIBIIBBHI", 0x8000, 32 + len(n), len(d), len(d), 2, zlib.crc32(d), 0x5CA14985, 20, 0x30, len(n), 0x20) + n; out += c(h) + h + d
    h = b"\x7b" + struct.pack("<HH", 0x4000, 7); return out + c(h) + h
def lha(files):
    def crc(b):
        r = 0
        for x in b:
            r ^= x
            for _ in range(8): r = r >> 1 ^ (0xA001 if r & 1 else 0)
        return r
    out = b""
    for n, d in files: n = n.encode(); b = b"-lh0-" + struct.pack("<III", len(d), len(d), 0x5CA14985) + b"\x20\0" + bytes([len(n)]) + n + struct.pack("<H", crc(d)); out += bytes([len(b), sum(b) & 255]) + b + d
    return out + b"\0"

if __name__ == "__main__":
    m = Maker(sys.argv[1], sys.argv[2] if len(sys.argv) > 2 else ""); n = 0
    for group, name, ends in kinds():
        n += 1
        try: m.make(group, ends)
        except Exception as x: print("NOT MADE", name, repr(x)[:300])
    shutil.rmtree(m.t); print(n, "types,", len(os.listdir(m.root)), "files")
