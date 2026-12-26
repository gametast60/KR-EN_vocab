import re,json,zipfile,hashlib
from pathlib import Path
from PIL import Image
root=Path.cwd()
d=root/'tmp'/'vocab-20261226-0240'
assets=root/'visual'/'images'
spec=json.loads(r'''{"flashcard1.js":[["\ucf67\ubb3c","1512"],["\ucf69","1513"],["\ud06c\uae30","1514"],["\ud06c\ub2e4","1515"],["\ud06c\ub9ac\uc2a4\ub9c8\uc2a4","1516"],["\ud070\uc544\ubc84\uc9c0","1517"],["\ud070\uc5b4\uba38\ub2c8","1518"],["\ud0a4","1519"],["\ud0ac\ub85c\uadf8\ub7a8","1520"],["\ud0ac\ub85c\ubbf8\ud130","1521"]],"flashcard_en_a1.js":[["big","1515"],["large","1515"],["kilometre","1521"]],"flashcard_en_a2.js":[["bean","1513"]]}''')
ids=[i for _,i in spec['flashcard1.js']]
assert max(int(p.stem) for p in assets.glob('*.webp') if p.stem.isdigit())==1511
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
