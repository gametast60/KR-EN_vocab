import re,json,zipfile,hashlib
from pathlib import Path
from PIL import Image
root=Path.cwd()
d=root/'tmp'/'vocab-20261223-1000'
assets=root/'visual'/'images'
spec=json.loads(r'''{"flashcard1.js":[["조금","1332"],["조사하다","1333"],["조선","1334"],["조선말","1335"],["조선어","1336"],["조심하다","1337"],["조립하다","1338"],["조용하다","1339"],["조용히","1340"],["조카","1341"]],"flashcard_en_a1.js":[["quiet","1339"]],"flashcard_en_a2.js":[["little (A2)","1332"],["careful","1337"],["carefully","1337"],["quietly","1340"]],"flashcard_en_b1.js":[["investigate","1333"]],"flashcard_en_b2.js":[["investigation","1333"]]}''')
ids=[i for _,i in spec['flashcard1.js']]
assert max(int(p.stem) for p in assets.glob('*.webp') if p.stem.isdigit())==1331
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
