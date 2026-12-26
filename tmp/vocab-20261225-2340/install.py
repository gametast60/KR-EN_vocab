import re,json,zipfile,hashlib
from pathlib import Path
from PIL import Image
root=Path.cwd()
d=root/'tmp'/'vocab-20261225-2340'
assets=root/'visual'/'images'
spec=json.loads(r'''{"flashcard1.js":[["\uce58\ub8cc\ud558\ub2e4","1482"],["\uce58\ub9c8","1483"],["\uce58\uc57d","1484"],["\uce5c\uad6c","1485"],["\uce5c\uc808\ud558\ub2e4","1486"],["\uce5c\ucc99","1487"],["\uce5c\ud558\ub2e4","1488"],["\uce60","1489"],["\uce60\uc2ed","1490"],["\uce60\uc6d4","1491"]],"flashcard_en_a1.js":[["skirt","1483"],["friend","1485"],["friendly","1486"],["July","1491"]],"flashcard_en_a2.js":[["close (A2)","1488"]],"flashcard_en_b1.js":[["relative","1487"]]}''')
ids=[i for _,i in spec['flashcard1.js']]
assert max(int(p.stem) for p in assets.glob('*.webp') if p.stem.isdigit())==1481
with zipfile.ZipFile(d/'batch.zip') as z:
 assert sorted(z.namelist())==[i+'.webp' for i in ids]
 assert z.testzip() is None
 z.extractall(d)
for i in ids:
 p=d/(i+'.webp')
 assert not (assets/p.name).exists()
 with Image.open(p) as im:
  assert im.size==(256,256) and im.mode=='RGBA' and im.getchannel('A').getextrema()==(0,255)
out={}
for name,entries in spec.items():
 p=root/name
 original=p.read_bytes()
 enc='utf-8-sig' if original.startswith(b'\xef\xbb\xbf') else 'utf-8'
 content=original.decode(enc)
 for w,i in entries:
  pat=r'(?m)^(\s*\{\s*word\s*:\s*"'+re.escape(w)+r'"\s*,[^\r\n]*?)([ \t]*\},?[ \t]*)(?://[^\r\n]*)?(?=\r?$)'
  hits=list(re.finditer(pat,content))
  assert len(hits)==1,(name,w,len(hits))
  m=hits[0]
  assert 'imageId' not in m[1],(name,w)
  content=content[:m.end(1)]+', imageId: "'+i+'"'+content[m.end(1):]
 out[p]=content.encode(enc)
 (d/(name+'.before')).write_bytes(original)
for i in ids:
 p=d/(i+'.webp')
 with (assets/p.name).open('xb') as f:
  f.write(p.read_bytes())
for p,b in out.items():
 p.write_bytes(b)
print('Installed 10 new images; 6 additional bindings')
