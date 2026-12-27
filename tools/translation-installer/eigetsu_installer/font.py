"""G1N Spanish recipe. All bitmap donors come from the user's ARCH.

The byte layout and placement follow the validated local experimental recipe.
No game glyphs are included in this module.
"""
import math
import struct

WANTED = [0xbf, 0xa1, 0xf1, 0xe1, 0xe9, 0xed, 0xf3, 0xfa, 0xfc,
          0xc1, 0xc9, 0xcd, 0xd3, 0xda, 0xdc, 0xd1]
BASE = {0xf1: ord('n'), 0xed: ord('i'), 0xf3: ord('o'), 0xfc: ord('u'),
        0xc1: ord('A'), 0xcd: ord('I'), 0xd3: ord('O'), 0xda: ord('U'),
        0xdc: ord('U'), 0xd1: ord('N')}
ACCENT = {0xf1:'tilde', 0xed:'acute', 0xf3:'acute', 0xfc:'dots', 0xc1:'acute',
          0xcd:'acute', 0xd3:'acute', 0xda:'acute', 0xdc:'dots', 0xd1:'tilde'}
REC = struct.Struct('<BBBbBbBBi')

class Raster:
    def __init__(self, w, h, pixels=None):
        self.w, self.h = w, h
        self.p = bytearray(w*h) if pixels is None else bytearray(pixels)
        if len(self.p) != w*h: raise ValueError('Invalid bitmap size')
    def crop(self, box):
        l,t,r,b = box
        if not (0 <= l <= r <= self.w and 0 <= t <= b <= self.h): raise ValueError('Invalid crop')
        return Raster(r-l,b-t,b''.join(self.p[y*self.w+l:y*self.w+r] for y in range(t,b)))
    def bbox(self):
        points = [(i % self.w, i // self.w) for i,v in enumerate(self.p) if v]
        if not points: raise ValueError('Empty donor glyph')
        xs,ys = zip(*points)
        return min(xs),min(ys),max(xs)+1,max(ys)+1
    def paste(self, image, x, y):
        if not (0 <= x <= self.w-image.w and 0 <= y <= self.h-image.h): raise ValueError('Bitmap outside glyph')
        for j in range(image.h):
            self.p[(y+j)*self.w+x:(y+j)*self.w+x+image.w] = image.p[j*image.w:(j+1)*image.w]
    def rotate180(self): return Raster(self.w,self.h,reversed(self.p))

def _coeff(n, out):
    scale=n/out; fs=max(1.,scale); support=3*fs
    def kernel(x):
        if x == 0: return 1.
        if abs(x) >= 3: return 0.
        return (math.sin(math.pi*x)/(math.pi*x))*(math.sin(math.pi*x/3)/(math.pi*x/3))
    result=[]
    for i in range(out):
        center=(i+.5)*scale
        lo=max(0,int(center-support+.5)); hi=min(n,int(center+support+.5))
        vals=[kernel((j-center+.5)/fs) for j in range(lo,hi)]
        total=sum(vals)
        vals=[v/total for v in vals]
        weights=[int(v*(1<<22)+(.5 if v>=0 else -.5)) for v in vals]
        result.append((lo,weights))
    return result

def resize_lanczos(im, w, h):
    # Separable, fixed-point 8-bit Lanczos matching Pillow's L-mode resize.
    def clip(v): return max(0,min(255,(v+(1<<21))>>22))
    if w != im.w:
        coeff=_coeff(im.w,w); tmp=Raster(w,im.h)
        for y in range(im.h):
            for x,(lo,weights) in enumerate(coeff):
                tmp.p[y*w+x]=clip(sum(im.p[y*im.w+lo+j]*v for j,v in enumerate(weights)))
    else: tmp=Raster(im.w,im.h,im.p)
    if h != tmp.h:
        coeff=_coeff(tmp.h,h); out=Raster(w,h)
        for y,(lo,weights) in enumerate(coeff):
            for x in range(w):
                out.p[y*w+x]=clip(sum(tmp.p[(lo+j)*w+x]*v for j,v in enumerate(weights)))
        return out
    return tmp

def read_glyph(data, table, cp):
    if data[:8] != b'_N1G0000': raise ValueError('Unsupported font signature')
    atlas=struct.unpack_from('<I',data,20)[0]
    off=struct.unpack_from('<I',data,32+4*table)[0]
    ordinal=struct.unpack_from('<H',data,off+2*cp)[0]
    if not ordinal: raise ValueError(f'Font lacks donor U+{cp:04X}')
    at=off+131072+12*ordinal
    rec=bytearray(data[at:at+12]); w,h,x,baseline,advance,u,v,z,pixel=REC.unpack(rec)
    stride=(w+1)//2; start=atlas+pixel
    if pixel<0 or start+stride*h>len(data): raise ValueError('Font bitmap outside resource')
    pixels=bytearray((data[start+y*stride+x//2]>>(4*(1-x%2)))&15
                     for y in range(h) for x in range(w))
    return rec,Raster(w,h,pixels)

def _encode(im):
    out=bytearray()
    for y in range(im.h):
        for x in range(0,im.w,2):
            out.append((im.p[y*im.w+x]<<4) | (im.p[y*im.w+x+1] if x+1<im.w else 0))
    if len(out)>2048: raise ValueError('Glyph exceeds recipe slot')
    return out+bytes(2048-len(out))

def patch_spanish(source, donor):
    if source[:8] != b'_N1G0000' or struct.unpack_from('<I',source,28)[0] != 3:
        raise ValueError('Unsupported Spanish font profile')
    atlas=struct.unpack_from('<I',source,20)[0]
    offsets=struct.unpack_from('<3I',source,32)
    _,tilde=read_glyph(donor,0,ord('~')); tilde=tilde.crop(tilde.bbox())
    tables=[]; extra=bytearray()
    for t,off in enumerate(offsets):
        cm=list(struct.unpack_from('<65536H',source,off)); count=max(cm)+1 if max(cm) else 0
        end=off+131072+12*count; limit=offsets[t+1] if t<2 else atlas
        if end!=limit: raise ValueError('Unexpected font table framing')
        records=bytearray(source[off+131072:end]); added=0
        if t<2:
            for cp in WANTED:
                if cm[cp]: continue
                if cp in (0xbf,0xa1):
                    rec,im=read_glyph(source,t,ord('?') if cp==0xbf else ord('!'))
                    box=im.bbox(); piece=im.crop(box).rotate180(); im=Raster(im.w,im.h)
                    im.paste(piece,box[0],box[1]); rec[3]=52
                else:
                    rec,im=read_glyph(source,t,BASE[cp]); upper=cp<0xe0
                    if cp==0xed:
                        for y in range(min(30,im.h)): im.p[y*im.w:(y+1)*im.w]=bytes(im.w)
                    if ACCENT[cp]=='acute':
                        _,d=read_glyph(source,t,0xc9 if upper else 0xe1)
                        d=d.crop((0,0,d.w,21 if upper else 30)); mark=d.crop(d.bbox())
                    elif ACCENT[cp]=='dots':
                        _,d=read_glyph(source,t,0xe4)
                        d=d.crop((0,0,d.w,30)); mark=d.crop(d.bbox())
                    else:
                        mark=resize_lanczos(tilde,max(12,round(im.w*.60)),8)
                        mark.p=bytearray(min(15,v) for v in mark.p)
                    box=im.bbox(); x=round((box[0]+box[2])/2-mark.w/2)
                    im.paste(mark,x,11 if upper else 23)
                cm[cp]=count+added; added+=1
                struct.pack_into('<i',rec,8,len(source)-atlas+len(extra))
                extra.extend(_encode(im)); records.extend(rec)
        tables.append((struct.pack('<65536H',*cm),records))
    out=bytearray(source[:offsets[0]])
    for t,(cm,records) in enumerate(tables):
        struct.pack_into('<I',out,32+4*t,len(out)); out.extend(cm); out.extend(records)
    new_atlas=len(out); out.extend(source[atlas:]); out.extend(extra)
    struct.pack_into('<I',out,8,len(out)); struct.pack_into('<I',out,20,new_atlas)
    return bytes(out)

def validate_spanish(original, patched):
    old_atlas=struct.unpack_from('<I',original,20)[0]; new_atlas=struct.unpack_from('<I',patched,20)[0]
    if struct.unpack_from('<I',patched,8)[0]!=len(patched): raise ValueError('Invalid font size')
    if original[24:32]!=patched[24:32]: raise ValueError('Font profile changed')
    if patched[new_atlas:new_atlas+len(original)-old_atlas] != original[old_atlas:]:
        raise ValueError('Original font atlas changed')
    for t in range(3):
        oldoff=struct.unpack_from('<I',original,32+4*t)[0]; newoff=struct.unpack_from('<I',patched,32+4*t)[0]
        old=struct.unpack_from('<65536H',original,oldoff); new=struct.unpack_from('<65536H',patched,newoff)
        if any((v and new[i]!=v) or (not v and new[i] and (t==2 or i not in WANTED)) for i,v in enumerate(old)):
            raise ValueError('Original font mapping changed')
        size=(max(old)+1 if max(old) else 0)*12
        if original[oldoff+131072:oldoff+131072+size] != patched[newoff+131072:newoff+131072+size]:
            raise ValueError('Original glyph metrics changed')
        if t<2 and not all(new[cp] for cp in WANTED): raise ValueError('Incomplete Spanish glyph mapping')
        additions=[cp for cp in WANTED if not old[cp] and new[cp]]
        first=max(old)+1
        if sorted(new[cp] for cp in additions)!=list(range(first,first+len(additions))):
            raise ValueError('Invalid new glyph ordinals')
        for cp in additions:
            rec,bitmap=read_glyph(patched,t,cp)
            w,h,_,baseline,advance,_,_,_,pixel=REC.unpack(rec)
            if not (0<w<=127 and 0<h<=127 and 0<advance<=127 and 0<baseline<=127
                    and pixel>=len(original)-old_atlas and any(bitmap.p)):
                raise ValueError(f'Invalid generated glyph U+{cp:04X}')
