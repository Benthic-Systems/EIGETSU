"""Create entirely synthetic ARCH/G1N test data. No game files are read."""
import struct


def bitmap(char, style=0):
    # Original, deliberately simple 5x7 pixel drawings for fixture testing.
    patterns={
      'A':['01110','10001','10001','11111','10001','10001','10001'],
      'I':['11111','00100','00100','00100','00100','00100','11111'],
      'N':['10001','11001','11001','10101','10011','10011','10001'],
      'O':['01110','10001','10001','10001','10001','10001','01110'],
      'U':['10001','10001','10001','10001','10001','10001','01110'],
      'a':['00000','00000','01110','00001','01111','10001','01111'],
      'e':['00000','00000','01110','10001','11111','10000','01111'],
      'i':['00100','00000','01100','00100','00100','00100','01110'],
      'n':['00000','00000','11110','10001','10001','10001','10001'],
      'o':['00000','00000','01110','10001','10001','10001','01110'],
      'u':['00000','00000','10001','10001','10001','10001','01111'],
      '?':['01110','10001','00001','00110','00100','00000','00100'],
      '!':['00100','00100','00100','00100','00100','00000','00100'],
    }
    w,h=32,64; p=bytearray(w*h)
    if char==' ': return w,h,p
    if char=='~':
        for x in range(5,27):
            y=26+(2 if x//5%2 else 0)
            for dy in range(3): p[(y+dy)*w+x]=15
        return w,h,p
    if char in 'áéúÉä':
        base={'á':'a','é':'e','ú':'u','É':'E','ä':'a'}[char]
        _,_,p=bitmap(base,style)
        y=10 if char=='É' else 23
        if char=='ä':
            for x in (10,21):
                for dy in range(3):
                    for dx in range(3): p[(y+dy)*w+x+dx]=15
        else:
            for k in range(7):
                for dy in range(3): p[(y+5-k//2+dy)*w+12+k]=15
        return w,h,p
    pattern=patterns.get(char) or patterns.get(char.upper())
    if not pattern:
        seed=ord(char)
        pattern=[''.join('1' if ((seed*1103515245+(y*5+x)*12345)>>(x+3))&1 else '0' for x in range(5)) for y in range(7)]
    for y,row in enumerate(pattern):
        for x,v in enumerate(row):
            if v=='1':
                for dy in range(5):
                    for dx in range(5):
                        xx=3+x*5+dx+(1 if style and y<3 else 0)
                        p[(24+y*5+dy)*w+xx]=15
    return w,h,p

def make_font():
    chars=''.join(chr(i) for i in range(33,127))+'áéúÉä'
    # Ordinal zero is a blank glyph; space intentionally maps to it.
    tables=[]; atlas=bytearray()
    for t in range(3):
        cmap=[0]*65536; records=bytearray(struct.pack('<BBBbBbBBi',32,64,0,60,32,-32,0,64,len(atlas)))
        atlas.extend(bytes(2048))
        for ordinal,c in enumerate(chars,1):
            cmap[ord(c)]=ordinal; w,h,p=bitmap(c,t==1)
            records.extend(struct.pack('<BBBbBbBBi',w,h,0,60,32,-32,0,64,len(atlas)))
            for y in range(h):
                for x in range(0,w,2): atlas.append((p[y*w+x]<<4)|p[y*w+x+1])
        tables.append((struct.pack('<65536H',*cmap),records))
    out=bytearray(108); out[:8]=b'_N1G0000'; struct.pack_into('<6I',out,8,0,108,10,0,1,3)
    struct.pack_into('<16I',out,44,*[(i*17<<24)|0xffffff for i in range(16)])
    for i,(cm,recs) in enumerate(tables):
        struct.pack_into('<I',out,32+4*i,len(out)); out.extend(cm); out.extend(recs)
    struct.pack_into('<I',out,20,len(out)); out.extend(atlas); struct.pack_into('<I',out,8,len(out))
    return bytes(out)

def make_text(strings):
    width=12; start=16+width*len(strings); out=bytearray(struct.pack('<4I',len(strings),0,0,0))
    area=bytearray()
    for i,s in enumerate(strings):
        field=16+i*width
        out.extend(struct.pack('<III',start+len(area)-field,0x12340000+i,0x45670000+i))
        area.extend(s.encode('utf-8')+b'\0')
    struct.pack_into('<I',out,4,len(area)); return bytes(out+area)

def make_archive(payloads):
    out=bytearray(struct.pack('<4s7I',b'ARCH',1,32,0,32,len(payloads),0,0)+bytes(16)); index=[]
    for i,payload in enumerate(payloads):
        index.append((0x1000+i,0x2000+i,0,len(payload),len(out))); out.extend(payload)
        if i+1<len(payloads): out.extend(bytes((-len(out))%16))
    struct.pack_into('<I',out,24,len(out))
    for row in index: out.extend(struct.pack('<IIQQQ',*row))
    return bytes(out)

SOURCE = ("The trail is quiet.", "We should rest.")

def fixture_bytes():
    font=make_font()
    return make_archive([font,font,make_text(SOURCE),b"Synthetic opaque resource"])
