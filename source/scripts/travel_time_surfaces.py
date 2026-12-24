import json, math, zlib, struct, urllib.request, io

TR = json.load(open('/workspace/seoul-src/source/src/data/transect.json'))
pts = TR['points']
L_km = pts[-1]['km']

def tile_xy(lat, lon, z):
    n = 2 ** z
    x = (lon + 180.0) / 360.0 * n
    y = (1.0 - math.log(math.tan(math.radians(lat)) + 1 / math.cos(math.radians(lat))) / math.pi) / 2.0 * n
    return x, y

def read_png(buf):
    assert buf[:8] == b'\x89PNG\r\n\x1a\n'
    pos, w, h, idat = 8, 0, 0, b''
    while pos < len(buf):
        ln = struct.unpack('>I', buf[pos:pos + 4])[0]
        typ = buf[pos + 4:pos + 8]
        data = buf[pos + 8:pos + 8 + ln]
        if typ == b'IHDR':
            w, h, bit, color = struct.unpack('>IIBB', data[:10])
            assert bit == 8 and color in (2, 6), (bit, color)
            ch = 3 if color == 2 else 4
        elif typ == b'IDAT':
            idat += data
        elif typ == b'IEND':
            break
        pos += 12 + ln
    raw = zlib.decompress(idat)
    stride = w * ch
    out = bytearray(h * stride)
    prev = bytearray(stride)
    p = 0
    for y in range(h):
        f = raw[p]; p += 1
        line = bytearray(raw[p:p + stride]); p += stride
        if f == 1:
            for i in range(ch, stride):
                line[i] = (line[i] + line[i - ch]) & 0xFF
        elif f == 2:
            for i in range(stride):
                line[i] = (line[i] + prev[i]) & 0xFF
        elif f == 3:
            for i in range(stride):
                a = line[i - ch] if i >= ch else 0
                line[i] = (line[i] + ((a + prev[i]) >> 1)) & 0xFF
        elif f == 4:
            for i in range(stride):
                a = line[i - ch] if i >= ch else 0
                b = prev[i]
                c = prev[i - ch] if i >= ch else 0
                pp = a + b - c
                pa, pb, pc = abs(pp - a), abs(pp - b), abs(pp - c)
                pr = a if (pa <= pb and pa <= pc) else (b if pb <= pc else c)
                line[i] = (line[i] + pr) & 0xFF
        out[y * stride:(y + 1) * stride] = line
        prev = line
    return w, h, ch, out

Z = 12
tiles = {}
def elev(lat, lon):
    x, y = tile_xy(lat, lon, Z)
    tx, ty = int(x), int(y)
    if (tx, ty) not in tiles:
        url = f'https://s3.amazonaws.com/elevation-tiles-prod/terrarium/{Z}/{tx}/{ty}.png'
        req = urllib.request.Request(url, headers={'User-Agent': 'midex-seoul/1.0'})
        buf = urllib.request.urlopen(req, timeout=60).read()
        tiles[(tx, ty)] = read_png(buf)
    w, h, ch, px = tiles[(tx, ty)]
    px_x = int((x - tx) * w); px_y = int((y - ty) * h)
    i = (px_y * w + px_x) * ch
    r, g, b = px[i], px[i + 1], px[i + 2]
    return (r * 256 + g + b / 256.0) - 32768.0

A, B = TR['from'], TR['to']
def at(km):
    t = km / L_km
    return A['lat'] + (B['lat'] - A['lat']) * t, A['lon'] + (B['lon'] - A['lon']) * t
els = [elev(*at(p['km'])) for p in pts]
print('tiles fetched', len(tiles))
print('terrarium z%d: max %.0f m at km %.1f, min %.0f m' % (Z, max(els), pts[els.index(max(els))]['km'], min(els)))
print('GLO-90 transect (stored): max 786 m at km 47.5')

def kirpich(L_km, dz):
    L = L_km * 1000.0
    S = max(dz / L, 1e-6)
    return 0.0195 * (L ** 0.77) * (S ** -0.385)   # minutes

for name, zmax, zmin in (('GLO-90', 786.0, 14.0), ('terrarium z12', max(els), min(els))):
    tc = kirpich(L_km, zmax - zmin)
    print(f'{name}: L {L_km:.2f} km, dz {zmax - zmin:.0f} m, Kirpich {tc:.0f} min = {tc / 60:.1f} h, range {tc * 0.6 / 60:.1f}-{tc * 1.4 / 60:.1f} h')
