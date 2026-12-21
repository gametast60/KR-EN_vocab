from pathlib import Path
import re, json, sys, zipfile
from PIL import Image
spec=json.loads(r'''{"flashcard1.js":[["유럽","1152"],["유리","1153"],["유명하다","1154"],["유월","1155"],["유학","1156"],["유학생","1157"],["유행","1158"],["육","1159"],["육십","1160"],["은행","1161"]],"flashcard_en_a1.js":[["famous","1154"],["June","1155"],["bank (A1)","1161"]],"flashcard2.js":[["유명","1154"],["이름나다","1154"]]}''')
staged=Path('tmp/vocab-20261221-0800')
with zipfile.ZipFile(staged/'batch.zip') as z:
    assert sorted(z.namelist())==[f'{i}.webp' for i in range(1152,1162)]
    assert z.testzip() is None
    z.extractall(staged)
root=Path.cwd()
assets=root/'visual'/'images'
first=spec['flashcard1.js']
assert [int(i) for _,i in first]==list(range(1152,1162))
assert max(int(p.stem) for p in assets.glob('*.webp') if p.stem.isdigit())==1151
files={}
for name,entries in spec.items():
    target=root/name
    assert target.is_file()
    original=target.read_bytes()
    mode='\r\n' if b'\r\n' in original else '\n'
    enc='utf-8-sig' if original.startswith(b'\xef\xbb\xbf') else 'utf-8'
    content=original.decode(enc)
    for word,id in entries:
        pat=r'(?m)^(\s*\{\s*word\s*:\s*"'+re.escape(word)+r'"\s*,[^\r\n]*?)([ \t]*\},?[ \t]*)(?=\r?$)'
        hits=list(re.finditer(pat,content))
        assert len(hits)==1,(name,word,len(hits))
        m=hits[0]
        assert 'imageId' not in m.group(1),(name,word)
        content=content[:m.end(1)]+', imageId: "'+id+'"'+content[m.end(1):]
    files[target]=content.encode(enc)
for _,id in first:
    p=staged/(id+'.webp')
    assert not (assets/p.name).exists()
    with Image.open(p) as im:
        assert im.size==(256,256) and im.mode=='RGBA' and im.getchannel('A').getextrema()==(0,255),p
for _,id in first:
    p=staged/(id+'.webp')
    with (assets/p.name).open('xb') as w:
        w.write(p.read_bytes())
for target,b in files.items():
    target.write_bytes(b)
print('10 new, 5 shared')

