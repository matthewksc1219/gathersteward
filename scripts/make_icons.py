#!/usr/bin/env python3
"""Generate GatherSteward icons (house + cross + gathering dots)."""
import os
from PIL import Image, ImageDraw

OUT = os.path.join(os.path.dirname(__file__), '..', 'assets')
os.makedirs(OUT, exist_ok=True)
S = 1024
img = Image.new('RGB', (S, S), (29, 92, 77))
d = ImageDraw.Draw(img, 'RGBA')
for i in range(60):
    r = 700 - i * 8
    d.ellipse([S // 2 - r, S // 2 - r - 120, S // 2 + r, S // 2 + r - 120],
              fill=(42, 122, 99, 6))
d.rounded_rectangle([212, 300, 812, 850], radius=60, fill=(255, 253, 248, 255))
d.polygon([(512, 150), (850, 430), (760, 430), (512, 240), (264, 430), (174, 430)],
          fill=(232, 163, 61, 255))
d.rounded_rectangle([482, 430, 542, 700], radius=18, fill=(29, 92, 77, 255))
d.rounded_rectangle([402, 510, 622, 570], radius=18, fill=(29, 92, 77, 255))
for x, c in [(330, (42, 122, 99)), (512, (232, 163, 61)), (694, (42, 122, 99))]:
    d.ellipse([x - 52, 720, x + 52, 824], fill=c + (255,))
for size, name in [(512, 'icon-512.png'), (192, 'icon-192.png'),
                   (180, 'icon-180.png'), (64, 'icon-64.png'), (32, 'favicon-32.png')]:
    img.resize((size, size), Image.LANCZOS).save(os.path.join(OUT, name))
svg = '''<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1024 1024">
<rect width="1024" height="1024" rx="180" fill="#1d5c4d"/>
<rect x="212" y="300" width="600" height="550" rx="60" fill="#fffdf8"/>
<polygon points="512,150 850,430 760,430 512,240 264,430 174,430" fill="#e8a33d"/>
<rect x="482" y="430" width="60" height="270" rx="18" fill="#1d5c4d"/>
<rect x="402" y="510" width="220" height="60" rx="18" fill="#1d5c4d"/>
<circle cx="330" cy="772" r="52" fill="#2a7a63"/><circle cx="512" cy="772" r="52" fill="#e8a33d"/><circle cx="694" cy="772" r="52" fill="#2a7a63"/>
</svg>
'''
with open(os.path.join(OUT, 'icon.svg'), 'w', encoding='utf-8') as f:
    f.write(svg)
print('icons ok')
