"""Copy only manifest entries and check the expanded folder and every compressed member."""
import hashlib, json, sys, zipfile
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

folder, manifest = map(Path,sys.argv[1:])
source = Path('web')
hashes = {}
for line in manifest.read_text('utf-8-sig').splitlines():
    digest, key = line.split('  ',1)
    hashes[key] = digest.lower()

def names(root):
    return {p.relative_to(root).as_posix() for p in root.rglob('*') if p.is_file()}

def check(ok, key):
    if not ok:
        raise ValueError('Web validation failed: '+key)

check(len(hashes)==7172 and names(source)==set(hashes),'source tree')
tags=b'<script src="_nc/sources.js"></script><script src="_nc/inject.js"></script>'
def copy(key):
    data=(source/key).read_bytes()
    check(hashlib.sha256(data).hexdigest()==hashes[key],key)
    dest=folder/key
    if key=='index.html':
        check(dest.read_bytes()==data.replace(b'</body>',tags+b'</body>'),key)
    else:
        dest.parent.mkdir(parents=True,exist_ok=True)
        dest.write_bytes(data)
        check(data==dest.read_bytes(),key)

with ThreadPoolExecutor(max_workers=8) as pool:
    list(pool.map(copy,hashes))
expected=set(hashes)|{'_nc/inject.js','_nc/sources.js','使用说明.txt'}
if folder.name.endswith('-Web-WebDAV'):
    expected.update({'启动网页版.cmd','start-web.ps1'})
else:
    check(folder.name.endswith('-Web'),'variant')
check(names(folder)==expected,'unexpected extra files')
archive=Path(str(folder)+'.zip')
total=0
entries={}
with zipfile.ZipFile(archive,'x') as z:
    for key in sorted(expected):
        raw=(folder/key).read_bytes()
        total+=len(raw)
        item=zipfile.ZipInfo(folder.name+'/'+key)
        item.external_attr=0o100644<<16
        z.writestr(item,raw,compress_type=zipfile.ZIP_DEFLATED,compresslevel=6)
        entries[item.filename]=hashlib.sha256(raw).digest()
with zipfile.ZipFile(archive) as z:
    check(z.namelist()==list(entries),'zip tree')
    for key,digest in entries.items():
        check(hashlib.sha256(z.read(key)).digest()==digest,key)
print(json.dumps(dict(files=len(entries),bytes=total,unchanged=7171,sources=122)))
