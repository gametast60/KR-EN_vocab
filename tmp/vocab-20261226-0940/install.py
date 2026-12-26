import re,json,zipfile,hashlib
from pathlib import Path
from PIL import Image
root=Path.cwd()
d=root/'tmp'/'vocab-20261226-0940'
assets=root/'visual'/'images'
spec=json.loads(r'''{"flashcard1.js":[["\ud53c\uc6b0\ub2e4","1582"],["\ud53c\uc790","1583"],["\ud544\ub984","1584"],["\ud544\uc694","1585"],["\ud544\uc694\ud558\ub2e4","1586"],["\ud544\ud1b5","1587"],["\ud558\ub098","1588"],["\ud558\ub298","1589"],["\ud558\ub298\uc0c9","1590"],["\ud558\ub2e4","1591"]],"flashcard_en_a1.js":[["one","1588"]],"flashcard_en_a2.js":[["smoke","1582"],["necessary","1586"],["sky","1589"]]}''')
ids=[i for _,i in spec['flashcard1.js']]
assert max(int(p.stem) for p in assets.glob('*.webp') if p.stem.isdigit())==1581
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
print('Installed 10 new images; 4 additional bindings')
