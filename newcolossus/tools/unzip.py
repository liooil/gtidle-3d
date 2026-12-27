"""Local fallback only. Never use archive member paths as output paths."""
from pathlib import Path
import sys
import zipfile

manifest = Path(__file__).resolve().parents[1] / 'manifests/web.sha256'
names = {line.split('  ', 1)[1] for line in manifest.read_text('utf8').splitlines()}
out = Path(sys.argv[2])
with zipfile.ZipFile(sys.argv[1]) as z:
    entries = [f for f in z.infolist() if not f.is_dir()]
    prefix = 'web/' if 'web/index.html' in z.namelist() else ''
    expected = {prefix + name for name in names}
    found = {f.filename for f in entries}
    if len(entries) != len(found) or found != expected:
        sys.exit(f"Duplicate entries or missing {sorted(expected-found)[:8]}, extra {sorted(found-expected)[:8]}")
    if sum(f.file_size for f in entries) > 128 * 1024 * 1024:
        sys.exit('Expanded ZIP too large')
    for name in names:
        path = out / name
        path.parent.mkdir(parents=True, exist_ok=True)
        path.write_bytes(z.read(prefix + name))
