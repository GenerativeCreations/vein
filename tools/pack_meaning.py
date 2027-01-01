#!/usr/bin/env python3
"""Packs a Model2Vec model into the small table Vein searches with.

  pack_meaning.py MODEL_DIR meaning.vec     make the table
  cat Vein meaning.vec > Vein-with-search   Vein reads it from the end of its own file

Table: count, width, bytes of names; names one per line; a float scale per row; one signed byte
per number. Then its length and the mark VEINVEC1.
"""
import json, struct, sys
import numpy as np

src, out = sys.argv[1:3]
raw = open(f"{src}/model.safetensors", "rb").read()
n = struct.unpack("<Q", raw[:8])[0]
head = json.loads(raw[8:8 + n])
key = next(k for k in head if k != "__metadata__")
t = head[key]
kinds = {"F32": np.float32, "F16": np.float16}
a, b = t["data_offsets"]
m = np.frombuffer(raw[8 + n + a:8 + n + b], kinds[t["dtype"]]).reshape(t["shape"]).astype(np.float32)
vocab = json.load(open(f"{src}/tokenizer.json"))["model"]["vocab"]
words = [""] * len(m)
for w, i in vocab.items():
    words[i] = w
keep = [i for i, w in enumerate(words) if w and not (w.startswith("[") and w.endswith("]"))]
m = m[keep]
words = [words[i] for i in keep]
assert not any("\n" in w for w in words)
scale = np.maximum(np.abs(m).max(axis=1), 1e-9) / 127.0
cells = np.clip(np.rint(m / scale[:, None]), -127, 127).astype(np.int8)
names = ("\n".join(words) + "\n").encode()
table = struct.pack("<III", len(m), m.shape[1], len(names)) + names + scale.astype("<f4").tobytes() + cells.tobytes()
open(out, "wb").write(table + struct.pack("<I", len(table)) + b"VEINVEC1")
print(len(m), "words,", m.shape[1], "wide,", len(table), "bytes")
