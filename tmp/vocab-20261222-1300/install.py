import re,json,zipfile,hashlib
from pathlib import Path
from PIL import Image
root=Path.cwd()
d=root/'tmp'/'vocab-20261222-1300'
assets=root/'visual'/'images'
spec=json.loads(r'''{"flashcard1.js":[["장점","1282"],["재다","1283"],["재료","1284"],["재미없다","1285"],["재미있다","1286"],["재킷","1287"],["저","1288"],["저거","1289"],["저것","1290"],["저곳","1291"]],"flashcard_en_a1.js":[["boring","1285"],["interesting","1286"],["jacket","1287"],["that (A1)","1288"]],"flashcard_en_a2.js":[["advantage","1282"],["fun (A2)","1286"]],"flashcard_en_b1.js":[["ingredient","1284"],["measure","1283"]]}''')
ids=[i for _,i in spec['flashcard1.js']]
assert max(int(p.stem) for p in assets.glob('*.webp') if p.stem.isdigit())==1281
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
print('Installed 10 new images; 8 additional bindings')
