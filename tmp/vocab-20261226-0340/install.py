import re,json,zipfile,hashlib
from pathlib import Path
from PIL import Image
root=Path.cwd()
d=root/'tmp'/'vocab-20261226-0340'
assets=root/'visual'/'images'
spec=json.loads(r'''{"flashcard1.js":[["\ud0c0\ub2e4","1522"],["\ud0c0\uc6d4","1523"],["\ud0c1\uad6c","1524"],["\ud0dc\uad6d","1525"],["\ud0dc\uad8c\ub3c4","1526"],["\ud0dc\uc5b4\ub098\ub2e4","1527"],["\ud0dc\ud48d","1528"],["\ud0dd\uc2dc","1529"],["\ud0e4\ub7f0\ud2b8","1530"],["\ud130\ubbf8\ub110","1531"]],"flashcard_en_a1.js":[["born","1527"],["taxi","1529"]],"flashcard_en_a2.js":[["birth","1527"]]}''')
ids=[i for _,i in spec['flashcard1.js']]
assert max(int(p.stem) for p in assets.glob('*.webp') if p.stem.isdigit())==1521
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
print('Installed 10 new images; 3 additional bindings')
