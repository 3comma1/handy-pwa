#!/usr/bin/env python3
"""Erzeugt die PWA-Icons (PNG) ohne externe Abhängigkeiten (nur zlib/struct)."""
import struct
import zlib

BG = (13, 17, 23)
ACCENT = (94, 224, 176)
DARK = (18, 97, 78)


def make_pixels(size, safe_zone=False):
    px = bytearray(size * size * 4)
    s = size / 100.0
    scale = 0.62 if safe_zone else 0.86
    off = (size - size * scale) / 2.0

    def put(x, y, color):
        if 0 <= x < size and 0 <= y < size:
            i = (y * size + x) * 4
            px[i], px[i + 1], px[i + 2], px[i + 3] = (*color, 255)

    def rect(x0, y0, x1, y1, color, radius=0):
        x0 = off + x0 * s * scale
        y0 = off + y0 * s * scale
        x1 = off + x1 * s * scale
        y1 = off + y1 * s * scale
        r = radius * s * scale
        for y in range(int(y0), int(y1) + 1):
            for x in range(int(x0), int(x1) + 1):
                if r:
                    cx = min(max(x, x0 + r), x1 - r)
                    cy = min(max(y, y0 + r), y1 - r)
                    if (x - cx) ** 2 + (y - cy) ** 2 > r * r:
                        continue
                put(x, y, color)

    for y in range(size):
        for x in range(size):
            put(x, y, BG)

    # Mikrofon: Kapsel, Bügel, Standfuss
    rect(38, 18, 62, 58, ACCENT, radius=12)
    rect(43, 24, 57, 52, DARK, radius=7)
    rect(45, 56, 55, 72, ACCENT, radius=5)
    rect(31, 69, 69, 74, ACCENT, radius=3)
    rect(46, 74, 54, 80, ACCENT, radius=2)
    # Schallwellen links/rechts
    for x0, x1 in ((20, 24), (13, 17)):
        rect(x0, 40, x1, 58, ACCENT, radius=2)
    for x0, x1 in ((76, 80), (83, 87)):
        rect(x0, 40, x1, 58, ACCENT, radius=2)
    return bytes(px)


def chunk(tag, data):
    c = tag + data
    return struct.pack('>I', len(data)) + c + struct.pack('>I', zlib.crc32(c) & 0xFFFFFFFF)


def write_png(path, size, safe_zone=False):
    raw = make_pixels(size, safe_zone)
    stride = size * 4
    scanlines = bytearray()
    for y in range(size):
        scanlines.append(0)
        scanlines += raw[y * stride:(y + 1) * stride]
    png = b'\x89PNG\r\n\x1a\n'
    png += chunk(b'IHDR', struct.pack('>IIBBBBB', size, size, 8, 6, 0, 0, 0))
    png += chunk(b'IDAT', zlib.compress(bytes(scanlines), 9))
    png += chunk(b'IEND', b'')
    with open(path, 'wb') as fh:
        fh.write(png)
    print(f'{path} ({size}x{size}, {len(png)} Bytes)')


if __name__ == '__main__':
    write_png('icons/icon-192.png', 192)
    write_png('icons/icon-512.png', 512)
    write_png('icons/icon-maskable-512.png', 512, safe_zone=True)
