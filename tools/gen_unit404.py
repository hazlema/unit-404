"""Generates avatars/unit-404.svg (the LED mouth shapes are tedious by hand)."""
import math, os
C, R, CELL = 15, 5, 13          # LED grid: 15 x 5, 13 units per cell
OX, OY = 300 - C * CELL / 2, 322  # grid origin (top-left)

def cells(v):
    c0, rm = 7, 2
    if v == 'closed':
        return [(x, rm) for x in range(2, 13)]
    w = dict(mid=5, wide=7, round=3, open=6, teeth=6, fv=5)[v]
    h = dict(mid=1.4, wide=1.0, round=2.2, open=2.4, teeth=1, fv=.7)[v]
    if v == 'teeth':
        out = []
        for x in range(c0 - w, c0 + w + 1):
            out += [(x, 1), (x, 3)] + ([(x, 2)] if x % 2 == 0 else [])
        return out
    out = []
    for y in range(R):
        for x in range(C):
            dx, dy = (x - c0) / (w + .5), (y - rm) / (h + .01)
            d = dx * dx + dy * dy
            if (d < 1 and d > .25) if v == 'round' else d < 1:
                out.append((x, y))
    return out

def led_group(id_, v, hidden):
    rects = ''.join(f'<rect x="{OX + x*CELL + 1.5:.1f}" y="{OY + y*CELL + 1.5:.1f}" width="{CELL-3}" height="{CELL-3}" rx="2"/>' for x, y in cells(v))
    vis = ' visibility="hidden"' if hidden else ''
    return f'    <g id="{id_}" fill="#7fd8cb"{vis}>{rects}</g>\n'

dim = ''.join(f'<rect x="{OX + x*CELL + 1.5:.1f}" y="{OY + y*CELL + 1.5:.1f}" width="{CELL-3}" height="{CELL-3}" rx="2"/>' for x in range(C) for y in range(R))
mouths = ''.join(led_group(f'mouth-{v}', v, v != 'closed') for v in ['closed', 'mid', 'wide', 'round', 'open', 'teeth', 'fv'])

def xeye(cx, cy):
    s = ''
    for i in range(-2, 3):
        s += f'<rect x="{cx + i*11 - 5}" y="{cy + i*11 - 5}" width="10" height="10"/><rect x="{cx - i*11 - 5}" y="{cy + i*11 - 5}" width="10" height="10"/>'
    return s

svg = f'''<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 600 700" width="600" height="700">
  <!-- Unit 404: reference avatar for the rig convention (see docs/RIGGING.md) -->
  <g id="body">
    <path d="M300 468 l-34 0 l-6 64 l80 0 l-6 -64 z" fill="#3b4347"/>
    <rect x="252" y="478" width="96" height="14" rx="4" fill="#59656b"/>
    <rect x="256" y="502" width="88" height="14" rx="4" fill="#59656b"/>
    <path d="M70 700 L118 572 Q124 556 142 556 L458 556 Q476 556 482 572 L530 700 Z" fill="#8fa4ac"/>
    <path d="M300 556 L458 556 Q476 556 482 572 L530 700 L300 700 Z" fill="#738890"/>
    <path d="M118 572 Q124 556 142 556 L458 556 Q476 556 482 572 L476 580 L124 580 Z" fill="#b9cbd1"/>
    <rect x="232" y="600" width="136" height="70" rx="10" fill="#2f3639"/>
    <text x="300" y="648" text-anchor="middle" font-family="monospace" font-size="34" font-weight="700" fill="#ff5a36">404</text>
    <g fill="#5d6c72"><rect x="150" y="610" width="50" height="8" rx="4"/><rect x="150" y="628" width="50" height="8" rx="4"/><rect x="400" y="610" width="50" height="8" rx="4"/><rect x="400" y="628" width="50" height="8" rx="4"/></g>
  </g>
  <circle id="neck" cx="300" cy="470" r="1" fill="none"/>
  <g id="antenna" data-wobble="1" data-pivot="bottom">
    <path d="M222 156 L206 96 L246 58" fill="none" stroke="#3b4347" stroke-width="9" stroke-linecap="round" stroke-linejoin="round"/>
    <circle cx="246" cy="58" r="15" fill="#ff5a36"/><circle cx="241" cy="53" r="5" fill="#ffd0c4"/>
  </g>
  <g id="head">
    <circle cx="124" cy="300" r="34" fill="#3b4347"/><circle cx="118" cy="300" r="16" fill="#8fa4ac"/>
    <circle cx="476" cy="300" r="34" fill="#2c3337"/><circle cx="482" cy="300" r="16" fill="#738890"/>
    <rect x="130" y="150" width="340" height="310" rx="36" fill="#9fb3ba"/>
    <path d="M300 150 L434 150 Q470 150 470 186 L470 424 Q470 460 434 460 L300 460 Z" fill="#879ca4"/>
    <path d="M166 150 L434 150 Q470 150 470 186 L470 196 L130 196 L130 186 Q130 150 166 150 Z" fill="#c4d4d9"/>
    <rect x="118" y="138" width="364" height="34" rx="12" fill="#3b4347"/>
    <rect x="126" y="140" width="348" height="8" rx="4" fill="#59656b"/>
    <g transform="rotate(-9 410 214)"><rect x="372" y="190" width="78" height="52" rx="4" fill="#a7896a"/><rect x="364" y="206" width="94" height="13" fill="#d8cf9c" transform="rotate(28 411 212)"/><rect x="364" y="206" width="94" height="13" fill="#d8cf9c" transform="rotate(-24 411 212)"/></g>
    <circle id="spark" cx="412" cy="214" r="1" fill="none"/>
    <rect x="160" y="200" width="280" height="214" rx="22" fill="#2a3236"/>
    <rect x="170" y="210" width="260" height="194" rx="16" fill="#06110f"/>
    <g fill="#7fd8cb" opacity=".06">{''.join(f'<rect x="170" y="{y}" width="260" height="2"/>' for y in range(214, 404, 8))}</g>
    <g fill="#7fd8cb" opacity=".08">{dim}</g>
    <g id="brow-l" fill="#7fd8cb" opacity=".75"><rect x="200" y="228" width="72" height="8" rx="2"/></g>
    <g id="brow-r" fill="#7fd8cb" opacity=".75"><rect x="328" y="228" width="72" height="8" rx="2"/></g>
    <g id="eye-l"><rect x="208" y="246" width="56" height="54" rx="6" fill="#7fd8cb"/><rect x="226" y="262" width="20" height="20" fill="#06110f"/></g>
    <g id="eye-r"><rect x="336" y="246" width="56" height="54" rx="6" fill="#7fd8cb"/><rect x="354" y="262" width="20" height="20" fill="#06110f"/></g>
    <g id="eyes-x" fill="#ff5a36" visibility="hidden">{xeye(236, 273)}{xeye(364, 273)}</g>
{mouths}    <g fill="#3b4347">{''.join(f'<rect x="{x}" y="424" width="10" height="26" rx="3"/>' for x in range(222, 380, 22))}</g>
    <g fill="#2f3639">{''.join(f'<circle cx="{x}" cy="{y}" r="7"/>' for x, y in [(160, 186), (440, 186), (160, 432), (440, 432)])}</g>
  </g>
</svg>
'''
open(os.path.join(os.path.dirname(__file__), '..', 'avatars', 'unit-404.svg'), 'w').write(svg)
print('wrote unit-404.svg')
