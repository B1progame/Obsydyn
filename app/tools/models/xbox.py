"""Xbox-style controller, proportions traced from top photos (about 153 x 104 mm). No logos."""
import os, sys, math
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from mathutils import Vector
from lib import *
from pad import *


def P(u, v):
    return ((u - 560) / 6.0, (400 - v) / 6.0)


def build():
    reset()
    shellm = mat('shell', (0.017, 0.018, 0.021), 0.52)
    seam = mat('seam', (0.004, 0.004, 0.005), 0.7)
    gloss = mat('gloss', (0.012, 0.013, 0.016), 0.2, coat=0.5)
    satin = mat('satin', (0.022, 0.023, 0.027), 0.3)
    rubber = mat('rubber', (0.012, 0.012, 0.014), 0.66)
    knurl = mat('knurl', (0.035, 0.036, 0.041), 0.82)
    well = mat('gap', (0.003, 0.003, 0.004), 0.8)
    ink = mat('ink', (0.45, 0.47, 0.52), 0.4)
    green = mat('green', (0.09, 0.55, 0.10), 0.3)
    red = mat('red', (0.72, 0.05, 0.05), 0.3)
    blue = mat('blue', (0.04, 0.22, 0.80), 0.3)
    yellow = mat('yellow', (0.85, 0.55, 0.02), 0.3)
    led = mat('led', (0.5, 0.5, 0.5), 0.3, emit=(0.85, 0.9, 1.0), strength=1.2)

    right = [P(*p) for p in [(560, 96), (640, 95), (715, 93), (760, 88), (810, 90), (858, 101), (896, 126), (926, 172), (953, 245),
                             (980, 325), (1003, 420), (1015, 520), (1008, 620), (988, 684), (955, 714), (918, 719), (884, 696),
                             (846, 643), (806, 600), (764, 580), (700, 576), (630, 578), (560, 580)]]
    outline = mirrored(catmull(right, 1.0, closed=False))
    top, bot, zm, rad = handles(thick=13.0, more_top=3.0, more_bot=7.0, drop=22.0, rim=11.0, more_rim=5.0)
    v, f = body_mesh(outline, top, bot, zm, rad, voxel=1.9, power=2.1, waves=12,
                     round_where=lambda p: p.y < -30 and abs(p.x) > 36, round_iters=14)
    # the seam between the face plate and the handles
    seam_r = [P(*p) for p in [(856, 101), (878, 180), (905, 280), (925, 390), (938, 500), (940, 600), (925, 730), (1100, 740), (1100, 101)]]
    seams = [seam_r, [(-x, y) for x, y in seam_r][::-1]]
    KX, KY = 42.0, P(0, 268)[1]
    D, R = 10.4, 5.6
    keys = (('BtnA', 0, -D, 'A', green), ('BtnB', D, 0, 'B', red), ('BtnX', -D, 0, 'X', blue), ('BtnY', 0, D, 'Y', yellow))
    dx0, dy0 = P(432, 434)
    holes = [(disc(KX + dx, KY + dy, R + 0.45), 1.1, 2) for _, dx, dy, _, _ in keys]
    holes += [(disc(*P(498, 262), 4.55), 0.9, 2), (disc(*P(630, 262), 4.55), 0.9, 2), (stadium(*P(564, 320), 9.4, 5.6, 0.0, 0.45), 0.9, 2),
              (disc(*P(560, 160), 7.45), 0.9, 2)]
    surf, parts = dress('Body', v, f, (shellm, seam, well), seams=seams, seam_mat=1,
                        flats=[(KX, KY, 16.5, 24.0), (dx0, dy0, 15.0, 21.0)], recesses=holes)

    for name, dx, dy, sym, col in keys:
        face_button(name, surf, KX + dx, KY + dy, R, sym, gloss, col, well)
    x, y = P(297, 256)
    stick('StickL', surf, x, y, satin, shellm, satin, cap_r=10.2, height=9.2, ring=knurl)
    x, y = P(712, 418)
    stick('StickR', surf, x, y, satin, shellm, satin, cap_r=10.2, height=9.2, ring=knurl)
    cross_pad(surf, *P(432, 434), 8.4, 11.8, satin, shellm, height=2.4, disc=gloss)
    dot_button('Back', surf, *P(498, 262), 4.1, satin, well, ink,
               [([(-1.7, -0.4), (0.5, -0.4), (0.5, 1.6), (-1.7, 1.6)], True), ([(-0.5, -1.6), (1.7, -1.6), (1.7, 0.4), (0.9, 0.4)], False)])
    dot_button('Start', surf, *P(630, 262), 4.1, satin, well, ink,
               [([(-1.7, 1.2), (1.7, 1.2)], False), ([(-1.7, 0), (1.7, 0)], False), ([(-1.7, -1.2), (1.7, -1.2)], False)])
    pill('Mute', surf, *P(564, 320), 9.4, 5.6, satin, rise=1.3)
    for i, path in enumerate(([(-1.8, -0.2), (-1.8, -1.4), (1.8, -1.4), (1.8, -0.2)], [(0, -0.5), (0, 1.7)], [(-1.0, 0.7), (0, 1.7), (1.0, 0.7)])):
        o = stroke(f'ShareInk{i}', path, 0.42, 1.55, ink, lift=0.0)
        o.parent = bpy.data.objects['Mute']
    # the home key: a domed glass disc with a light ring (no logo)
    x, y = P(560, 160)
    n = normal_at(surf, x, y, 6)
    g = lathe('Guide', [(7.0, -1.2), (7.0, 1.0), (6.5, 1.7), (4.4, 2.3), (0, 2.6)], gloss, seg=40)
    place(g, x, y, seat(surf, x, y, 7), n)
    o = stroke('GuideRing', circle(0, 0, 4.0, 36), 0.55, 2.4, led, closed=True, lift=0.05)
    o.parent = g
    shoulders(outline, gloss, x0=30.0, x1=62.0, zb=2.6, zt=-6.0, origin_y=45)
    bake_ao()


import bpy
if __name__ == '__main__':
    a = args()
    build()
    export('pad-xbox')
    if 'render' in a:
        render(a['render'], size=(1000, 720))
