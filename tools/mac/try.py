# Tries a Mac build of Vein with made-up files, through the agent connection: python3 -I tools/mac/try.py Vein.app FOLDER
# editor/test/samples has the files for Word, Excel, PowerPoint, PDF and pictures. FOLDER is made here and holds the files, settings and pictures of the window.
import subprocess,json,os,time,sys,threading,shutil
X=os.path.join(os.path.abspath(sys.argv[1]),'Contents/MacOS/Vein'); H=os.path.abspath(sys.argv[2]); DOCS=os.path.join(os.path.dirname(os.path.abspath(__file__)),'../../editor/test/samples'); D=os.path.join(H,'files')
def sh(*k,**o): return subprocess.run(k,capture_output=True,text=True,**o).stdout
if sh('pgrep','-x','Vein').strip(): sys.exit('STOP: a Vein is already running; nothing was started')
kinds=sh('osascript','-e','clipboard info'); texty=not kinds.strip() or ('string' in kinds.lower() and not any(k in kinds for k in ('furl','PNGf','TIFF','picture','RTF','HTML','styl')))
def clip(): return sh('pbpaste')
old=clip() if texty else None; print('clipboard is used:',texty)
shutil.rmtree(D,ignore_errors=True)
def put(p,s): os.makedirs(os.path.dirname(p),exist_ok=True); open(p,'w').write(s)
for n in ('one.txt','two.txt','three.txt'): put(os.path.join(D,n),n*50)
put(os.path.join(D,'sub dir','deep','n.txt'),'deep'); os.makedirs(os.path.join(D,'into'))
env=dict(os.environ,VEIN_HOME=os.path.join(H,'settings'),VEIN_BRAIN=os.path.join(H,'data','brain')); shutil.rmtree(env['VEIN_HOME'],ignore_errors=True); os.makedirs(env['VEIN_HOME'],exist_ok=True); os.makedirs(os.path.join(H,'data'),exist_ok=True)
v=subprocess.Popen([X,'--keep','--size','1240x800','--demo','wait 3;'+'allow;wait 1;'*220+'wait 5',D],env=env)
time.sleep(5)
class A:
    def __init__(s):
        s.p=subprocess.Popen([X,'--mcp'],stdin=subprocess.PIPE,stdout=subprocess.PIPE,env=env); s.n=0
        s.rpc('initialize',{'protocolVersion':'2025-06-18','clientInfo':{'name':'Claude Code','version':'1'}})
        s.w({"jsonrpc":"2.0","method":"notifications/initialized"})
    def w(s,o): s.p.stdin.write((json.dumps(o)+'\n').encode()); s.p.stdin.flush()
    def rpc(s,m,p):
        s.n+=1; s.w({'jsonrpc':'2.0','id':s.n,'method':m,'params':p}); return json.loads(s.p.stdout.readline())
    def call(s,t,**a):
        r=s.rpc('tools/call',{'name':t,'arguments':a}); r=r.get('result',r); c=r.get('content',[{}])[0]
        return ('BAD ' if r.get('isError') else '')+(c.get('text') or str(c)[:80])
    def pic(s,to):
        import base64
        r=s.rpc('tools/call',{'name':'picture','arguments':{}}).get('result',{})
        for c in r.get('content',[]):
            if c.get('data'): open(to,'wb').write(base64.b64decode(c['data'])); return to
        return 'BAD '+str(r)[:120]
a=None
def end():
    for p in (v,a.p if a else None):
        if p and p.poll() is None: p.kill()
    if texty: subprocess.run(['pbcopy'],input=old,text=True)
threading.Timer(200,lambda:(print('TIMED OUT',flush=True),end(),os._exit(1))).start()
e=os.path.exists; j=os.path.join
def short(r): return r.split('"message":')[-1][:150].replace('\n',' ')
def say(*k): print(*k,flush=True)
def pic(n): return a.pic(j(H,n+'.png'))
def rd(f): return repr(open(j(D,f)).read())
try:
    a=A(); say('open',short(a.call('open',path=D)))
    one,two,sub=j(D,'one.txt'),j(D,'two.txt'),j(D,'sub dir')
    r=a.call('delete',paths=[one,sub]); time.sleep(1.5); say('delete',short(r),'| still there:',e(one),e(sub))
    r=a.call('act',action='undo'); time.sleep(2); say('undo',short(r),'| back:',e(one),e(j(sub,'deep','n.txt')))
    say('tag',short(a.call('tag',path=two,tags=['Red','Vein test']))); time.sleep(1); say('tag in Finder:',sh('xattr','-px','com.apple.metadata:_kMDItemUserTags',two)!='','| read back:',short(a.call('tag',path=two)))
    a.call('open',path=sub,where='tab'); a.call('open',path=one,where='tab')
    if texty:
        a.call('act',action='tabs_every'); time.sleep(.5); say('copy all open:',repr(clip()))
        a.call('open',path=j(D,'into'),where='tab'); a.call('arrange',pick_tabs=[1,2]); a.call('act',action='tabs_copy'); say('files on the clipboard:','furl' in sh('osascript','-e','clipboard info')); a.call('act',action='paste'); time.sleep(2); say('pasted',os.listdir(j(D,'into')))
    a.call('arrange',pick_tabs=[0,1]); a.call('act',action='tabs_group'); a.call('type',text='Work'); a.call('act',action='confirm'); say('group named:','"group_name":"Work"' in a.call('look'))
    for f,txt,o in (('note.txt','Hello there\n',{'find':'Hello','by':'Goodbye'}),('d.md','# Title\n\nSome words.\n',{'find':'words','by':'pictures'}),('t.csv','a,b\n1,2\n',{'do':'write','range':'B2','text':'9'})):
        put(j(D,f),txt); r=a.call('edit',path=j(D,f)); r2=a.call('edit',order=o); r3=a.call('edit',save=True); time.sleep(1); say('edit',f,short(r)[:60],'|',short(r2)[:60],'|',short(r3)[:80],'| disk:',rd(f)); pic('edit-'+f)
    a.call('act',action='undo'); time.sleep(1.5); say('undo edit:',rd('t.csv'))
    import zipfile as Z,zlib,re as R
    def inside(p):
        b=open(p,'rb').read()
        if b[:2]==b'PK':
            z=Z.ZipFile(p); assert z.testzip() is None; return b''.join(z.read(n) for n in z.namelist())
        out=b
        for m in R.finditer(rb'stream\r?\n(.*?)endstream',b,R.S):
            try: out+=zlib.decompressobj().decompress(m.group(1))
            except zlib.error: pass
        return out
    for f,o,token in (('report.docx',{'find':'nine','by':'eleven'},b'eleven'),('book.xlsx',{'do':'write','range':'B2','text':'4321'},b'4321'),('deck.pptx',{'find':'Quarterly','by':'Yearly'},b'Yearly'),('form.pdf',{'do':'write','page':1,'x':90,'y':500,'text':'Signed by Ann'},None),('cam.jpg',{'tool':'Rotate: Right'},None)):
        if not e(j(DOCS,f)): say('no sample',f); continue
        shutil.copy(j(DOCS,f),D); p=j(D,f); was=open(p,'rb').read()
        r=a.call('edit',path=p); r2=a.call('edit',order=o); pic('edit-'+f); r3=a.call('edit',save=True); time.sleep(1.5); now=open(p,'rb').read()
        say('edit',f,short(r2)[:70],'|',short(r3)[:80],'| changed:',now!=was,'| opens and holds it:',(token in inside(p)) if token else now[:3]==was[:3])
    a.call('act',action='recents'); time.sleep(1); t=a.call('look'); say('recents:','note.txt' in t,'d.md' in t); pic('recents'); a.call('act',action='cancel'); time.sleep(.5)
    put(j(D,'into','inner.txt'),'inside\n'); a.call('open',path=D,where='tab'); a.call('act',action='as_both'); a.call('pick',names=['into']); time.sleep(2); say('panel shows the folder:','into' in a.call('look').split('"tabs"')[-1]); pic('panels-2')
    a.call('act',action='cursor_right'); a.call('pick',names=['inner.txt']); time.sleep(2); say('third panel shows the file:','inner.txt","kind' in a.call('look') or 'inner.txt' in a.call('look')); pic('panels-3')
    a.call('open',path=D,where='tab'); a.call('act',action='fill4'); time.sleep(1); pic('four'); a.call('act',action='full'); time.sleep(1); pic('full'); a.call('act',action='full'); time.sleep(1); pic('back')
    for n in ('fill16','fill64'):
        t0=time.time(); r=a.call('act',action=n); say(n,short(r)[:60],round(time.time()-t0,2),'s'); time.sleep(2); pic(n)
    a.call('open',path=D,where='tab'); a.call('act',action='wing')
    for f in ('note.txt','d.md','t.csv','one.txt'): a.call('act',action='split_right'); a.call('open',path=j(D,f)); time.sleep(.3)
    a.call('edit',path=j(D,'d.md')); time.sleep(1.5); pic('large'); t=a.call('look'); say('large pane:',t[t.find('"large_pane"'):][:18])
    a.call('act',action='wing_flip'); a.call('act',action='next_pane'); time.sleep(1.5); pic('swapped'); a.call('act',action='wing')
    say('still running:',v.poll() is None)
finally: end()
say('DONE'); os._exit(0)
