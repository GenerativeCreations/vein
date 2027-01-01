"""Changes archives of every kind the way a person would, and reads them back with other programs.

    cc -O1 -g -fsanitize=address,undefined -std=gnu11 -I native ci/archives.c native/zip.c -o /tmp/archives -lpthread -lm
    python3 ci/archives.py /tmp/archives [new.zip ...]

Needs bsdtar, zip, unzip, 7z, xz and zstd. Every line must say ok. With names of archives only those are made.
"""
import subprocess,tempfile,os,shutil,zipfile,tarfile,sys,hashlib
tool=sys.argv[1]; only=sys.argv[2:]; B=tempfile.mkdtemp(); shutil.rmtree(B,ignore_errors=True); os.makedirs(B+'/src/map/deep'); os.makedirs(B+'/src/leer')
w=lambda p,d: open(B+'/src/'+p,'wb').write(d)
w('a.txt',b'eins\n'*500); w('b.txt',b'zwei\n'); w('map/c.bin',os.urandom(70000)); w('map/deep/d \xc3\xa9\xe6\xbc\xa2.txt'.encode('latin1').decode('utf8'),b'drei'); w('run.sh',b'#!/bin/sh\n'); os.chmod(B+'/src/run.sh',0o755); os.symlink('a.txt',B+'/src/ln')
subprocess.run('touch -d 2020-02-03T04:05:06 a.txt b.txt map/c.bin run.sh',shell=True,cwd=B+'/src')
def mk(n,cmd):
  if only and n not in only: return
  subprocess.run(cmd.replace('OUT',B+'/'+n),shell=True,cwd=B+'/src',check=True,stdout=subprocess.DEVNULL,stderr=subprocess.DEVNULL,env={**os.environ,'LC_ALL':'C.UTF-8'})
mk('i.zip','zip -ry OUT . && zip -z OUT < b.txt'); mk('v.zip','printf "#!/bin/sh\\nexit\\n" > ../pre; zip -ry ../q.zip . ; cat ../pre ../q.zip > OUT'); mk('bs.zip','bsdtar -a -cf OUT *'); mk('stream.zip','''python3 -c "
import zipfile,sys,os
z=zipfile.ZipFile(sys.stdout,'w',8) if 0 else zipfile.ZipFile(type('O',(),{'write':lambda s,b:sys.stdout.buffer.write(b),'flush':lambda s:None})(),'w',8)
for a,d,f in os.walk('.'):
  for n in d: z.write(os.path.join(a,n))
  for n in f:
    p=os.path.join(a,n)
    if not os.path.islink(p): z.write(p)
i=zipfile.ZipInfo('ln'); i.external_attr=0o120777<<16; i.create_system=3; z.writestr(i,'a.txt'); z.close()" > OUT'''); mk('g.tar','tar -cf OUT .'); mk('u.tar','tar --format=ustar -cf OUT a.txt b.txt map leer run.sh ln'); mk('p.tar','tar --format=pax -cf OUT *'); mk('z.tgz','tar -czf OUT *'); mk('b.tar.bz2','tar -cjf OUT .'); mk('x.txz','tar -cJf OUT *'); mk('s.tar.zst','tar --zstd -cf OUT *'); mk('s.7z','7z a OUT *'); mk('d.iso','bsdtar -c --format iso9660 --options iso9660:volume-id=MEINE -f OUT *'); mk('c.cpio','bsdtar -c --format newc -f OUT *')
mk('h.tar','ln b.txt hard.txt; tar -cf OUT *; rm hard.txt')
S='echo neu > new.txt; echo anders > b.txt; rm a.txt; mv map/c.bin map/"e \xc3\xbc.bin"; mkdir -p x/y; echo 1 > x/y/z; rmdir leer'.encode('latin1').decode('utf8')
want=None
def look(p):
    d=B+'/chk'; shutil.rmtree(d,ignore_errors=True); os.makedirs(d)
    r=subprocess.run(['bsdtar','-xf',p,'-C',d],capture_output=True,env={**os.environ,'LC_ALL':'C.UTF-8'}); o={}
    for a,ds,fs in os.walk(d):
        for n in ds: o[os.path.relpath(a+'/'+n,d)]='dir'
        for n in fs:
            q=a+'/'+n; o[os.path.relpath(q,d)]= '->'+os.readlink(q) if os.path.islink(q) else (hashlib.md5(open(q,'rb').read()).hexdigest()[:6], int(os.path.getmtime(q)) if n in('run.sh','e ü.bin') else 0, oct(os.stat(q).st_mode&0o111))
    return o,r.stderr.decode()[:200]
for n in sorted(os.listdir(B)):
    if not os.path.isfile(B+'/'+n) or n in('pre','q.zip') or (only and n not in only): continue
    before=open(B+'/'+n,'rb').read()
    r=subprocess.run([tool,B+'/own',B+'/'+n,'true',S,'echo nochmal >> new.txt'],capture_output=True,text=True)
    out=B+'/'+n
    if n=='c.cpio': out=B+'/c.zip'
    got,err=look(out); k=dict(got); 
    good=set(k)=={'new.txt','b.txt','map','map/deep','map/e ü.bin','map/deep/d é漢.txt','x','x/y','x/y/z','run.sh','ln'}|({'hard.txt'} if n=='h.tar' else set()) and k['run.sh'][2]!='0o0'
    print(n,'ok' if good else 'BAD',len(before),os.path.getsize(out),k.get('run.sh'),k.get('map/e ü.bin'),err)
    if not good or 'rror' in r.stderr: print(r.stdout[-700:],r.stderr[-1500:],sorted(k))
    if out.endswith('zip'):
        t=subprocess.run(['unzip','-tqq',out],capture_output=True,text=True); print('   unzip',t.returncode,t.stdout[:200], zipfile.ZipFile(out).comment)
    if 'told' in r.stdout and only: print(r.stdout)
