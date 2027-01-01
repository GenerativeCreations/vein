"""Opens every awkward file in Vein through its agent door and says what broke or was slow.

    python3 ci/odd_run.py <folder> <how that folder is called inside Vein> <vein --mcp command...>
"""
import json, os, subprocess, sys, time
root, seen, cmd = sys.argv[1], sys.argv[2], sys.argv[3:]
sep = "\\" if "\\" in seen else "/"
p = subprocess.Popen(cmd, stdin=subprocess.PIPE, stdout=subprocess.PIPE, text=True, encoding="utf-8")
n = 0
def rpc(m, a):
    global n; n += 1
    p.stdin.write(json.dumps({"jsonrpc": "2.0", "id": n, "method": m, "params": a}) + "\n"); p.stdin.flush()
    l = p.stdout.readline()
    if not l: print("VEIN IS GONE at", last); sys.exit(1)
    return json.loads(l)
def call(t, **a):
    r = rpc("tools/call", {"name": t, "arguments": a}); r = r.get("result") or r
    c = (r.get("content") or [{}])[0]; return r.get("isError", False), c.get("text", c.get("type", str(r)))
last = "start"; rpc("initialize", {"protocolVersion": "2025-06-18", "clientInfo": {"name": "Odd files"}}); call("look")
bad = slow = done = 0
def check(what, limit, t, **a):
    global last, bad, slow, done
    last = what; t0 = time.time(); err, text = call(t, **a); took = time.time() - t0; done += 1
    if took > limit: slow += 1; print(f"SLOW {took:.1f}s {what!r}")
    return err, text
where = lambda full: seen + sep + os.path.relpath(full, root).replace("/", sep) if full != root else seen
only = os.environ.get("ONLY", "")
for d, ds, fs in os.walk(root):
    ds.sort()
    if only not in d and d != root: continue
    err, text = check(d, 2, "open", path=where(d))
    try: j = json.loads(text)
    except Exception: bad += 1; print("NOT SHOWN", repr(d), text[:150]); continue
    if j.get("files_in_all") != len(ds) + len([f for f in fs]): 
        if j.get("files_in_all", 0) != len([x for x in ds + fs if not x.startswith(".")]): print("COUNT", repr(d), j.get("files_in_all"), len(ds) + len(fs))
    if "five thousand" in d: fs = fs[:3]
    for f in sorted(fs):
        full = os.path.join(d, f)
        try: full.encode()
        except UnicodeEncodeError: continue
        err, text = check(full, 2.5, "open", path=where(full))
        if err: bad += 1; print("NOT SHOWN", repr(full), text[:150]); continue
        try: j = json.loads(text)
        except Exception: bad += 1; print("BAD ANSWER", repr(full), text[:100]); continue
        if os.path.basename(j["path"]) != f and sep == "/": print("WRONG FILE", repr(full), repr(j["path"]))
        err, text = check("read " + full, 2.5, "read", path=where(full))
print(f"{done} calls, {bad} bad, {slow} slow")
