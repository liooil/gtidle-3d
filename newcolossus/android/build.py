"""Offline Android SDK build. Run from the project root on Windows."""
import argparse,os,subprocess,zipfile,hashlib,json,shutil,secrets,ctypes
from pathlib import Path
from ctypes import wintypes
root=Path(__file__).resolve().parents[1]
os.chdir(root)
parser=argparse.ArgumentParser(description=__doc__)
parser.add_argument('--with-webdav',action='store_true',help='Build the optional file-origin WebDAV APK')
dav=parser.parse_args().with_webdav
variant='webdav' if dav else 'offline'
suffix='-webdav' if dav else ''
sdk=Path(os.environ.get('ANDROID_HOME',Path(os.environ['LOCALAPPDATA'])/'Android/Sdk'))
jdk=Path(os.environ.get('JAVA_HOME','C:/Program Files/Android/Android Studio/jbr'))
bt=sdk/'build-tools/36.0.0'
api=sdk/'platforms/android-36/android.jar'
work=root/'.work/android6'
out=root/'android/out'
tmp=work/('build11-'+variant)
if tmp.exists():shutil.rmtree(tmp)
for d in (work,out,tmp/'res/drawable-nodpi',tmp/'classes',tmp/'dex'):
    d.mkdir(parents=True,exist_ok=True)
os.environ.update(TEMP=str(work),TMP=str(work),ANDROID_USER_HOME=str(work/'.android'),JAVA_TOOL_OPTIONS='-Dfile.encoding=UTF-8 -Duser.language=en -Duser.home="'+str(work)+'"')
def run(*args):
    subprocess.run(list(map(str,args)),check=True)
def sha(b):return hashlib.sha256(b).hexdigest().upper()
def protect(data,encrypt):
    # Windows DPAPI, tied to the current user and machine.
    class Blob(ctypes.Structure):
        _fields_=[('size',wintypes.DWORD),('data',ctypes.c_void_p)]
    raw=ctypes.create_string_buffer(data)
    src=Blob(len(data),ctypes.addressof(raw))
    dst=Blob()
    fn=ctypes.windll.crypt32.CryptProtectData if encrypt else ctypes.windll.crypt32.CryptUnprotectData
    if not fn(ctypes.byref(src),None,None,None,None,1,ctypes.byref(dst)):raise ctypes.WinError()
    try:return ctypes.string_at(dst.data,dst.size)
    finally:ctypes.windll.kernel32.LocalFree(ctypes.c_void_p(dst.data))
key=work/'nc6.p12'
vault=work/'nc6.dpapi'
def sign():
    if not key.exists() and not vault.exists():vault.write_bytes(protect(secrets.token_hex(32).encode(),True))
    os.environ['NC6_LOCAL_PASS']=protect(vault.read_bytes(),False).decode()
    if not key.exists():
        run(jdk/'bin/keytool.exe','-genkeypair','-alias','nc6','-keyalg','RSA','-keysize',3072,'-validity',10000,'-dname','CN=IdleGreg Local Build','-keystore',key,'-storepass:env','NC6_LOCAL_PASS')
    run(java,'-jar',bt/'lib/apksigner.jar','sign','--ks',key,'--ks-pass','env:NC6_LOCAL_PASS','--out',apk,tmp/'aligned.apk')
    del os.environ['NC6_LOCAL_PASS']
java=jdk/'bin/java.exe'
apk=out/f'IdleGreg-NewColossus-pre2{suffix}.apk'
shutil.copyfile('src-tauri/icons/icon.png',tmp/'res/drawable-nodpi/icon.png')
xml=Path('android/AndroidManifest.xml').read_text('utf8')
if dav:
    (tmp/'res/xml').mkdir(exist_ok=True)
    shutil.copyfile('android/network_security_config.xml',tmp/'res/xml/network_security_config.xml')
    xml=xml.replace('versionCode="10004"','versionCode="10005"').replace('android:usesCleartextTraffic="false"','android:networkSecurityConfig="@xml/network_security_config"')
(tmp/'AndroidManifest.xml').write_text(xml,'utf8')
run(bt/'aapt2.exe','compile','--dir',tmp/'res','-o',tmp/'res.zip')
run(bt/'aapt2.exe','link','-I',api,'--manifest',tmp/'AndroidManifest.xml','-o',tmp/'base.apk',tmp/'res.zip')
run(jdk/'bin/javac.exe','-encoding','UTF-8','--release',11,'-cp',api,'-d',tmp/'classes','android/GameActivity.java',f'android/{variant}/Local.java')
run(java,'-cp',bt/'lib/d8.jar','com.android.tools.r8.D8','--lib',api,'--min-api',26,'--output',tmp/'dex',*sorted((tmp/'classes').rglob('*.class')))
source=f'extensions/inject{suffix}.js'
src=Path(source).read_bytes()
pins=json.loads(Path('manifests/pins.json').read_text('utf-8-sig'))
assert sha(src)==pins[source].upper()
inject=src.decode()
entry='file:///android_asset/web/launch.html' if dav else 'https://appassets.androidplatform.net/index.html'
for old,new in [('location.origin === "http://tauri.localhost"',f'location.href === "{entry}"'),("window.__TAURI_INTERNALS__.invoke('deepseek',","window.ncRequest(")]:
    assert inject.count(old)==1,old
    inject=inject.replace(old,new)
assert '__TAURI_INTERNALS__' not in inject
mobile=Path('android/mobile.js').read_text('utf8')
if dav:
    mobile=mobile.replace('https://appassets.androidplatform.net/index.html',entry).replace("q('dialog[open]')","q('#nc-dav[open]')||q('dialog[open]')")
else:
    assert all(marker not in (inject+mobile).lower() for marker in ('webdav','nc-dav','nc-cloud'))
assets={'assets/_nc/inject.js':inject.encode(),'assets/_nc/mobile.js':mobile.encode()}
if dav:
    csp="""default-src 'self' file: blob: data:; script-src file: 'unsafe-inline' 'unsafe-eval' blob:; style-src file: 'unsafe-inline'; connect-src file: https: http://127.0.0.1:* data: blob:; frame-src 'none'; object-src 'none'; base-uri 'none'; form-action 'none'"""
    launch=Path('web/index.html').read_text('utf8').replace('<head>',f'<head><meta http-equiv="Content-Security-Policy" content="{csp}">')
    launch=launch.replace('</body>','<script src="../_nc/mobile.js"></script><script src="../_nc/inject.js"></script></body>')
    assets['assets/web/launch.html']=launch.encode()
manifest=dict(line.split('  ',1)[::-1] for line in next(path for path in map(Path,('manifests/web.sha256','evidence/web.sha256')) if path.exists()).read_text('utf-8-sig').splitlines())
assert len(manifest)==7172
with zipfile.ZipFile(tmp/'base.apk','a',zipfile.ZIP_DEFLATED,compresslevel=3) as z:
    z.write(tmp/'dex/classes.dex','classes.dex')
    for name,digest in manifest.items():
        b=(Path('web')/name).read_bytes()
        assert sha(b)==digest.upper(),name
        z.writestr('assets/web/'+name,b)
    for name,b in assets.items():z.writestr(name,b)
run(bt/'zipalign.exe','-f',4,tmp/'base.apk',tmp/'aligned.apk')
sign()
run(java,'-jar',bt/'lib/apksigner.jar','verify','--verbose','--print-certs',apk)
run(bt/'zipalign.exe','-c',4,apk)
with zipfile.ZipFile(apk) as z:
    assert sum(k.startswith('assets/') for k in z.namelist())==7172+len(assets)
    assert ('res/xml/network_security_config.xml' in z.namelist())==dav
    for name,digest in manifest.items():assert sha(z.read('assets/web/'+name))==digest.upper(),name
    for name,b in assets.items():assert z.read(name)==b
print('PASS 7172 web assets, 2 extension files, signed, aligned')
print('Source inject',sha(src),'APK inject',sha(assets['assets/_nc/inject.js']))
print(apk,apk.stat().st_size,sha(apk.read_bytes()))
