"""Strict, streaming ARCH writer following the locally validated repacker profile."""
import hashlib
import mmap
import re
import struct
from pathlib import Path

def digest(data): return hashlib.sha256(data).hexdigest()
def align(n): return (n+15) & ~15

class ArchiveError(ValueError): pass

def format_inventory(text):
    # Preserve control tokens and line breaks from the verified source slot.
    return (sorted(re.findall(r'\^[0-9A-Fa-f]{2}',text)), text.count('^'),
            sorted(re.findall(r'\[[sS][0-9]+\](?:%s)?|%(?:[0-9]+\$)?[sdif]|\{[^{}\r\n]+\}|</?[A-Za-z][^<>\r\n]*>',text)), text.count('\n'))

def validate_format(source, target):
    if format_inventory(source)!=format_inventory(target):
        raise ArchiveError('Dialogue control codes, placeholders or line breaks changed')

class Archive:
    def __init__(self, path):
        self.file=open(path,'rb'); self.data=mmap.mmap(self.file.fileno(),0,access=mmap.ACCESS_READ)
        b=self.data
        try:
            if b[:4]!=b'ARCH' or struct.unpack_from('<I',b,4)[0]!=1:
                raise ArchiveError('Unsupported ARCH header')
            self.count,self.index_at=struct.unpack_from('<II',b,20)
            if self.count>1_000_000 or self.index_at+self.count*32!=len(b): raise ArchiveError('Invalid archive index')
            self.entries=[struct.unpack_from('<IIQQQ',b,self.index_at+32*i) for i in range(self.count)]
            cursor=48; nonempty=[e for e in self.entries if e[3]]
            for j,(_,_,reserved,size,offset) in enumerate(self.entries):
                if reserved or (not size and offset!=32): raise ArchiveError('Unsupported index entry')
            for j,(_,_,_,size,offset) in enumerate(nonempty):
                if offset!=cursor: raise ArchiveError('Unexpected resource alignment')
                cursor=align(offset+size) if j+1<len(nonempty) else offset+size
            if cursor!=self.index_at: raise ArchiveError('Unexpected index location')
        except Exception:
            self.close(); raise
    def close(self): self.data.close(); self.file.close()
    def __enter__(self): return self
    def __exit__(self,*_): self.close()
    def payload(self,i):
        if not 0<=i<self.count: raise ArchiveError('Resource index is out of range')
        _,_,_,n,o=self.entries[i]
        if not n: raise ArchiveError('Resource is empty')
        return self.data[o:o+n]

def parse_text(payload):
    if len(payload)<16: raise ArchiveError('Not a text table')
    count,n,f8,f12=struct.unpack_from('<4I',payload)
    size=len(payload)-16-n
    if not 0<count<=1_000_000 or f8 or f12 or size<0 or size%count:
        raise ArchiveError('Unsupported text table')
    width=size//count
    if not 4<=width<=256 or width%4: raise ArchiveError('Invalid text records')
    area=payload[16+size:]
    if not area.endswith(b'\0'): raise ArchiveError('Missing text terminator')
    strings=area[:-1].split(b'\0')
    if len(strings)!=count: raise ArchiveError('Invalid string count')
    for s in strings: s.decode('utf-8','strict')
    starts=[]; p=16+size
    for s in strings: starts.append(p); p+=len(s)+1
    words=[w for w in range(0,width,4) if all(16+i*width+w+struct.unpack_from('<I',payload,16+i*width+w)[0]==starts[i] for i in range(count))]
    if len(words)!=1: raise ArchiveError('Ambiguous text pointer')
    return count,width,words[0],strings

def rewrite_text(payload, edits):
    count,width,ptr,strings=parse_text(payload)
    for row, text in edits.items():
        if not 0<=row<count or not isinstance(text,str) or '\0' in text: raise ArchiveError('Invalid text edit')
        strings[row]=text.encode('utf-8','strict')
    area=b''.join(s+b'\0' for s in strings)
    out=bytearray(payload[:16+count*width]); struct.pack_into('<I',out,4,len(area))
    cursor=len(out)
    for i,s in enumerate(strings):
        field=16+i*width+ptr; struct.pack_into('<I',out,field,cursor-field); cursor+=len(s)+1
    out.extend(area)
    if parse_text(out)[3]!=strings: raise ArchiveError('Text readback failed')
    return bytes(out)

def write_archive(source, output, overrides, progress=lambda *_:None):
    with Archive(source) as a:
        if any(not 0<=i<a.count or not a.entries[i][3] or not data for i,data in overrides.items()):
            raise ArchiveError('Invalid override')
        b=a.data; idx=bytearray(b[a.index_at:]); nonempty=[i for i,e in enumerate(a.entries) if e[3]]
        with open(output,'xb') as out:
            out.write(b[:48]); cursor=48
            for j,i in enumerate(nonempty):
                _,_,_,size,offset=a.entries[i]; payload=overrides.get(i)
                newsize=len(payload) if payload is not None else size
                struct.pack_into('<QQ',idx,i*32+16,newsize,cursor)
                if payload is not None: out.write(payload)
                else:
                    for k in range(0,size,1024*1024): out.write(b[offset+k:offset+min(size,k+1024*1024)])
                cursor+=newsize
                if j+1<len(nonempty):
                    pad=align(cursor)-cursor
                    if payload is None: out.write(b[offset+size:offset+size+pad])
                    else: out.write(bytes(pad))
                    cursor+=pad
                if j%2000==0: progress(20+int(55*j/max(1,len(nonempty))),'Rebuilding archive')
            if cursor>0xffffffff: raise ArchiveError('Archive exceeds supported size')
            out.write(idx); out.seek(24); out.write(struct.pack('<I',cursor)); out.flush()

def verify_archive(source, output, overrides):
    with Archive(source) as a, Archive(output) as b:
        if a.count!=b.count or a.data[:24]!=b.data[:24] or a.data[28:48]!=b.data[28:48]:
            raise ArchiveError('Archive header changed unexpectedly')
        for i,(x,y) in enumerate(zip(a.entries,b.entries)):
            if x[:3]!=y[:3]: raise ArchiveError(f'Index identity changed at {i}')
            if i in overrides:
                if b.payload(i)!=overrides[i]: raise ArchiveError(f'Override readback failed at {i}')
            elif x[3]!=y[3]: raise ArchiveError(f'Resource size changed at {i}')
            elif x[3]:
                size,old,new=x[3],x[4],y[4]
                for k in range(0,size,1024*1024):
                    n=min(1024*1024,size-k)
                    if a.data[old+k:old+k+n]!=b.data[new+k:new+k+n]: raise ArchiveError(f'Resource changed at {i}')
