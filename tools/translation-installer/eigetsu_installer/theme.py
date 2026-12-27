"""Use the website's semantic theme tokens without installing fonts or services."""
from pathlib import Path
import re
import os
import math
import struct
import xml.etree.ElementTree as ET
import zlib

HERE = Path(__file__).resolve().parent
LOCAL = HERE / "theme" / "tokens.css"


def token_file():
    if LOCAL.is_file():
        return LOCAL
    return HERE.parents[2] / "website" / "shared" / "theme" / "tokens.css"


def palettes():
    css = token_file().read_text(encoding="utf-8")
    result = {}
    for name, pattern in (
        ("First Light", r':root,\s*:root\[data-eigetsu-theme="first-light"\]\s*\{([^}]+)\}'),
        ("Last Light", r':root\[data-eigetsu-theme="last-light"\]\s*\{([^}]+)\}')):
        match = re.search(pattern, css, re.S)
        if not match:
            raise ValueError("Website theme tokens are missing.")
        result[name] = dict(re.findall(r'--eigetsu-([a-z0-9-]+):\s*(#[0-9a-fA-F]{6})\s*;', match[1]))
    return result


def system_theme():
    if os.name == "nt":
        try:
            import winreg
            with winreg.OpenKey(winreg.HKEY_CURRENT_USER,
                r"Software\Microsoft\Windows\CurrentVersion\Themes\Personalize") as key:
                return "First Light" if winreg.QueryValueEx(key, "AppsUseLightTheme")[0] else "Last Light"
        except OSError:
            pass
    return "First Light"


def moon_file():
    local = HERE / "theme" / "moon.svg"
    return local if local.is_file() else HERE.parents[2] / "website" / "shared" / "theme" / "moon.svg"


def moon_png(size=48):
    """Rasterize the canonical SVG circle and radial gradient with antialiasing."""
    svg=ET.parse(moon_file()).getroot(); ns={'s':'http://www.w3.org/2000/svg'}
    gradient=svg.find('.//s:radialGradient',ns); circle=svg.find('s:circle',ns)
    percent=lambda x:float(x.rstrip('%'))/100
    cx,cy,r=(percent(gradient.attrib[k]) for k in ('cx','cy','r'))
    stops=[]
    for stop in gradient.findall('s:stop',ns):
        color=stop.attrib['stop-color'].lstrip('#')
        stops.append((percent(stop.attrib['offset']),tuple(int(color[i:i+2],16) for i in (0,2,4))))
    sx,sy,rad=(float(circle.attrib[k]) for k in ('cx','cy','r'))
    rows=[]; samples=4
    for y in range(size):
        row=bytearray([0])
        for x in range(size):
            colors=[]
            for yy in range(samples):
                for xx in range(samples):
                    px=(x+(xx+.5)/samples)*32/size; py=(y+(yy+.5)/samples)*32/size
                    if (px-sx)**2+(py-sy)**2>rad**2: continue
                    gx=(px-(sx-rad))/(2*rad); gy=(py-(sy-rad))/(2*rad)
                    t=min(1,math.hypot(gx-cx,gy-cy)/r)
                    lo,hi=stops[0],stops[-1]
                    for left,right in zip(stops,stops[1:]):
                        if t<=right[0]: lo,hi=left,right; break
                    f=max(0,min(1,(t-lo[0])/(hi[0]-lo[0])))
                    colors.append(tuple(round(a+(b-a)*f) for a,b in zip(lo[1],hi[1])))
            if colors:
                row.extend(round(sum(c[k] for c in colors)/len(colors)) for k in range(3))
                row.append(round(255*len(colors)/(samples*samples)))
            else: row.extend((0,0,0,0))
        rows.append(row)
    def chunk(kind,data): return struct.pack('>I',len(data))+kind+data+struct.pack('>I',zlib.crc32(kind+data)&0xffffffff)
    return b'\x89PNG\r\n\x1a\n'+chunk(b'IHDR',struct.pack('>IIBBBBB',size,size,8,6,0,0,0))+chunk(b'IDAT',zlib.compress(b''.join(rows)))+chunk(b'IEND',b'')
