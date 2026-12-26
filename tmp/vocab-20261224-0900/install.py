import re,json,zipfile,hashlib
from pathlib import Path
from PIL import Image
root=Path.cwd()
d=root/'tmp'/'vocab-20261224-0900'
assets=root/'visual'/'images'
spec=json.loads(r'''{"flashcard1.js":[["지방","1402"],["지우개","1403"],["지키다","1404"],["지하","1405"],["지하도","1406"],["지하철","1407"],["지하철역","1408"],["직업","1409"],["직원","1410"],["직장","1411"]],"flashcard2.js":[["직장인","1410"]],"flashcard_en_a1.js":[["career","1409"],["job","1409"],["worker","1409"]],"flashcard_en_a2.js":[["promise","1404"],["underground","1407"]],"flashcard_en_b1.js":[["profession","1409"]]}''')
ids=[i for _,i in spec['flashcard1.js']]
assert max(int(p.stem) for p in assets.glob('*.webp') if p.stem.isdigit())==1401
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
print('Installed 10 new images; 7 additional bindings')
