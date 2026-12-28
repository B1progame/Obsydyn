"""Switch-Pro-style controller, proportions traced from a front photo (about 152 x 106 mm). No logos."""
import os, sys, math
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from mathutils import Vector
from lib import *
from pad import *


def P(u, v):
    return ((u - 555) / 7.1, (400 - v) / 7.1)


def build():
    reset()
    smoke = mat('shell', (0.012, 0.013, 0.017), 0.48, coat=0.1)
    grip = mat('grip', (0.048, 0.050, 0.056), 0.62)
    seam = mat('seam', (0.003, 0.003, 0.004), 0.7)
    cap = mat('cap', (0.014, 0.015, 0.017), 0.34)
    rubber = mat('rubber', (0.012, 0.012, 0.014), 0.66)
    knurl = mat('knurl', (0.030, 0.031, 0.035), 0.8)
    well = mat('gap', (0.002, 0.002, 0.003), 0.8)
    ink = mat('ink', (0.55, 0.57, 0.62), 0.4)

    right = [P(*p) for p in [(555, 34), (640, 33), (720, 30), (775, 22), (840, 27), (915, 60), (985, 118), (1032, 188), (1064, 272),
                             (1084, 380), (1094, 500), (1092, 610), (1074, 716), (1034, 766), (985, 780), (942, 754), (905, 684),
                             (872, 614), (838, 570), (780, 556), (680, 552), (555, 552)]]
    outline = mirrored(catmull(right, 1.0, closed=False))
    top, bot, zm, rad = handles(thick=13.0, more_top=2.4, more_bot=7.0, drop=21.0, rim=11.0, more_rim=4.0)
    v, f = body_mesh(outline, top, bot, zm, rad, voxel=1.9, power=2.2, waves=12,
                     round_where=lambda p: p.y < -30 and abs(p.x) > 36, round_iters=14)
    gr = [P(*p) for p in [(1048, 215), (1020, 290), (955, 420), (888, 515), (846, 572), (800, 800), (1150, 800), (1150, 205)]]
    gl = [(-x, y) for x, y in gr][::-1]
    KX, KY = 43.5, P(0, 222)[1]
    D, R = 12.0, 5.7
    keys = (('BtnA', 0, -D, 'B'), ('BtnB', D, 0, 'A'), ('BtnX', -D, 0, 'Y'), ('BtnY', 0, D, 'X'))
    dx0, dy0 = P(373, 386)
    holes = [(disc(KX + dx, KY + dy, R + 0.45), 1.1, 3) for _, dx, dy, _ in keys]
    holes += [(plus(dx0, dy0, 8.8, 12.6, 0.45), 1.0, 3), (disc(*P(410, 137), 4.65), 0.9, 3), (disc(*P(700, 137), 4.65), 0.9, 3),
              (disc(*P(642, 222), 4.65), 0.9, 3), (stadium(*P(473, 225), 6.4, 6.4, 0.0, 0.45), 0.9, 3)]
    surf, parts = dress('Body', v, f, (smoke, grip, seam, well), zones=[(gr, 1), (gl, 1)], seams=[gr, gl], seam_mat=2,
                        flats=[(KX, KY, 18.5, 26.0), (dx0, dy0, 14.0, 20.0)], recesses=holes)

    for name, dx, dy, sym in keys:
        face_button(name, surf, KX + dx, KY + dy, R, sym, cap, ink, well)
    x, y = P(222, 222)
    stick('StickL', surf, x, y, rubber, smoke, smoke, cap_r=10.0, height=9.6, ring=knurl)
    x, y = P(725, 380)
    stick('StickR', surf, x, y, rubber, smoke, smoke, cap_r=10.0, height=9.6, ring=knurl)
    cross_pad(surf, *P(373, 386), 8.8, 12.6, cap, ink, height=3.0)
    minus = [([(-2.0, 0), (2.0, 0)], False)]
    dot_button('Back', surf, *P(410, 137), 4.2, cap, well, ink, minus)
    dot_button('Start', surf, *P(700, 137), 4.2, cap, well, ink, minus + [([(0, -2.0), (0, 2.0)], False)])
    dot_button('Guide', surf, *P(642, 222), 4.2, cap, well, ink,
               [([(-2.0, 0.2), (0, 2.0), (2.0, 0.2)], False), ([(-1.4, 0.4), (-1.4, -1.7), (1.4, -1.7), (1.4, 0.4)], False)])
    pill('Capture', surf, *P(473, 225), 6.4, 6.4, cap, rise=1.2, bevel=0.5)
    o = pill_ring = stroke('CaptureInk', circle(0, 0, 1.6, 20), 0.45, 1.28, ink, closed=True, lift=0.0)
    o.parent = bpy.data.objects['Capture']
    shoulders(outline, cap, x0=32.0, x1=64.0, zb=2.8, zt=-6.0, origin_y=46)
    bake_ao()


import bpy
if __name__ == '__main__':
    a = args()
    build()
    export('pad-switch')
    if 'render' in a:
        render(a['render'], size=(1000, 720))
