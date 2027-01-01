"""Puts Vein.exe together: the program, the browser's half (web/veinweb.c), the part that hears, the part that plays, the editor (editor/), then the word table.

    python3 tools/ship.py Vein.exe VeinWeb.dll tinyasr.dll veinplay.dll editor/out/editor.html assets/meaning.vec out/Vein.exe

tinyasr.dll comes from tools/ear.sh. Without it ("-" in its place) Vein works, but cannot listen.
veinplay.dll comes from play/build.sh. Without it ("-" too) Vein plays only what Windows can.
"""
import struct, sys
exe, dll, ear, play, page, table, out = sys.argv[1:]
def part(name, path):
    b = open(path, "rb").read()
    return name + struct.pack("<I", len(b)) + b
p = open(page, "rb").read()
with open(out, "wb") as f:
    f.write(open(exe, "rb").read() + part(b"VEINWEB1", dll) + (part(b"VEINEAR1", ear) if ear != "-" else b"") + (part(b"VEINPLY1", play) if play != "-" else b""))
    f.write(p + struct.pack("<I", len(p)) + b"VEINEDT1" + open(table, "rb").read()) # these two are found from the end
