import re,json,zipfile,hashlib
from pathlib import Path
from PIL import Image
root=Path.cwd()
d=root/'tmp'/'vocab-20261226-1940'
assets=root/'visual'/'images'
spec=json.loads(r'''{"flashcard1.js":[["\ud638\ud154","1642"],["\ud63c\uc790","1643"],["\ud648\ud398\uc774\uc9c0","1644"],["\ud64d\ucc28","1645"],["\ud654","1646"],["\ud654\uac00","1647"],["\ud654\ub098\ub2e4","1648"],["\ud654\ub0b4\ub2e4","1649"],["\ud654\uc694\uc77c","1650"],["\ud654\uc7a5\uc2e4","1651"]],"flashcard_en_a1.js":[["angry","1648"],["artist","1647"],["bathroom","1651"],["hotel","1642"],["toilet","1651"],["Tuesday","1650"],["website","1644"]],"flashcard_en_a2.js":[["alone","1643"],["painter","1647"]],"flashcard_en_b2.js":[["anger","1646"]]}''')
ids=[i for _,i in spec['flashcard1.js']]
assert max(int(p.stem) for p in assets.glob('*.webp') if p.stem.isdigit())==1641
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
print('Installed 10 new images; 10 additional bindings')
