"""Opens a sample of every kind of file in Vein through its agent door, and keeps a picture of each as proof.

    python3 ci/every_type.py <samples>
    python3 ci/every_type_run.py <samples> <how that folder is called inside Vein> <new folder for pictures> <vein --mcp command...>

Vein must be open already. SHOT="import -window root" takes the pictures with another program; ONLY="psd msg" opens only those;
WAIT=2.5 is how long each gets, in seconds. Look at the pictures: only what shows its contents counts as opened.
"""
import base64, json, os, shlex, subprocess, sys, time
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from every_type import kinds
root, seen, out, cmd = sys.argv[1], sys.argv[2], sys.argv[3], sys.argv[4:]
os.makedirs(out); sep = "\\" if "\\" in seen else "/"
shot, only, wait = os.environ.get("SHOT", ""), os.environ.get("ONLY", "").split(), float(os.environ.get("WAIT", "2.5"))
p = subprocess.Popen(cmd, stdin=subprocess.PIPE, stdout=subprocess.PIPE, text=True, encoding="utf-8", creationflags=0x08000000 if os.name == "nt" else 0); n = 0
def rpc(m, a):
    global n; n += 1; p.stdin.write(json.dumps({"jsonrpc": "2.0", "id": n, "method": m, "params": a}) + "\n"); p.stdin.flush(); l = p.stdout.readline()
    if not l: sys.exit("VEIN IS GONE")
    return json.loads(l)
def call(t, **a): return rpc("tools/call", {"name": t, "arguments": a}).get("result", {}).get("content", [{}])
def said(c): return "\n".join(x.get("text", "") for x in c)
rpc("initialize", {"protocolVersion": "2025-06-18", "clientInfo": {"name": "Vein types"}})
files, rows = sorted(os.listdir(root)), []
for group, name, ends in kinds():
    for e in ends:
        if only and e not in only: continue
        f = next((x for x in files if x.lower() == e or x.lower().endswith("." + e)), None)
        row = {"group": group, "type": name, "ending": e, "file": f}; rows.append(row)
        if not f: row["note"] = "no sample"; continue
        t = said(call("open", path=seen + sep + f)); time.sleep(wait)
        try: j = json.loads(said(call("look"))); row["kind"] = next(q for q in j["tabs"][j["active_tab"]]["panes"] if q["pane"] == j["pane"]); row["files"] = [x["name"] if isinstance(x, dict) else x for x in j.get("files", [])][:9]
        except Exception as x: row["note"] = repr(x)[:200] + t[:200]
        to = os.path.join(out, f"{group}-{e}.png")
        if shot: subprocess.run(shlex.split(shot) + [to])
        else:
            for x in call("picture"):
                if x.get("data"): open(to, "wb").write(base64.b64decode(x["data"]))
        with open(os.path.join(out, "all.json"), "w") as w: json.dump(rows, w, indent=1)
print(len(rows), "endings opened")
