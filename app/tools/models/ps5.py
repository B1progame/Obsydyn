"""PlayStation-5-style controller. Proportions traced from front photos (about 160 x 112 x 66 mm)."""
import os, sys, math
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from mathutils import Vector, Matrix
from lib import *
from pad import *


def P(u, v):
    """Reference picture pixels (top view) to millimetres."""
    return ((u - 550) / 6.37, (400 - v) / 6.37)


def build():
    reset()
    white = mat('shell', (0.50, 0.515, 0.545), 0.6)
    gap = mat('gapw', (0.075, 0.078, 0.088), 0.7)
    black = mat('inlay', (0.016, 0.017, 0.021), 0.55)
    touch = mat('touch', (0.46, 0.475, 0.51), 0.66)
    clear = mat('clear', (0.46, 0.48, 0.52), 0.07, coat=1.0)
    ink = mat('ink', (0.06, 0.065, 0.075), 0.35)
    rubber = mat('rubber', (0.012, 0.012, 0.014), 0.68)
    grip = mat('knurl', (0.028, 0.029, 0.033), 0.8)
    gloss = mat('gloss', (0.02, 0.021, 0.025), 0.3, coat=0.3)
    grey = mat('grey', (0.16, 0.17, 0.19), 0.3)
    light = mat('light', (0.02, 0.05, 0.2), 0.25, emit=(0.04, 0.16, 1.0), strength=1.5)
    seam = mat('seam', (0.0015, 0.0015, 0.002), 0.9)
    led = mat('led', (0.5, 0.5, 0.5), 0.3, emit=(0.9, 0.93, 1.0), strength=1.6)

    # few points, far apart: the shell is one long sweep, not a row of small bends
    right = [P(*p) for p in [(550, 48), (680, 47), (800, 49), (880, 50), (940, 68), (982, 114), (1017, 190), (1046, 325), (1058, 470), (1053, 610),
                             (1030, 706), (990, 756), (944, 750), (902, 696), (862, 610), (815, 528), (755, 484), (660, 474), (550, 473)]]
    outline = fair(mirrored(catmull(right, 1.0, closed=False)), 4.0)

    def both(pts, step=0.8):
        return mirrored(catmull([P(*p) for p in pts], step, closed=False))

    touch_poly = both([(550, 61), (660, 61), (738, 61), (756, 64), (761, 76), (755, 115), (744, 170), (735, 200), (718, 221), (692, 232), (620, 233), (550, 233)])
    # the seam: one swing from the touchpad round the stick and out to the tip of the grip
    dark_poly = fair(both([(550, 241), (690, 241), (748, 245), (796, 264), (824, 300), (836, 350), (849, 415), (869, 490), (896, 575), (927, 662),
                           (956, 745), (980, 830), (900, 860), (550, 860)], 1.0), 3.0)

    def zm(x, y):
        g = smooth01((12 - y) / 66.0) * smooth01((abs(x) - 20) / 38.0)
        return -25.0 * g - 3.5 * smooth01((8 - y) / 40.0)

    def top(x, y):
        g = smooth01((14 - y) / 40.0) * smooth01((abs(x) - 30) / 24.0)
        t = 12.0 + 3.6 * g - 2.0 * smooth01((-28 - y) / 28.0)
        # the middle below the touchpad dips a little between the two sticks
        t -= 1.6 * smooth01((3 - y) / 16.0) * (1 - smooth01((abs(x) - 8) / 30.0))
        return t

    def bot(x, y):
        g = smooth01((20 - y) / 44.0) * smooth01((abs(x) - 30) / 24.0)
        return 12.5 + 5.5 * g - 3.0 * smooth01((-24 - y) / 30.0)

    def rad(x, y):
        g = smooth01((10 - y) / 36.0) * smooth01((abs(x) - 30) / 24.0)
        return 10.0 + 5.0 * g

    v, f = body_mesh(outline, top, bot, zm, rad, voxel=1.5, power=2.05, waves=26,
                     round_where=lambda p: p.y < -30 and abs(p.x) > 36, round_iters=14)
    # where the keys sit: the d-pad and the face buttons mirror each other, well inside the edge
    KX, KY, D, R = 48.5, P(0, 198)[1], 10.5, 4.8
    keys = (('BtnA', 0, -D, 'cross'), ('BtnB', D, 0, 'circle'), ('BtnX', -D, 0, 'square'), ('BtnY', 0, D, 'triangle'))
    arms = (('DUp', 0), ('DLeft', math.pi / 2), ('DDown', math.pi), ('DRight', -math.pi / 2))
    hx, hy = P(550, 325)
    holes = [(disc(KX + dx, KY + dy, R + 0.5), 1.1, 5) for _, dx, dy, _ in keys]
    holes += [(arrow_shape(-KX, KY, ang, grow=0.45)[0], 1.0, 5) for _, ang in arms]
    holes += [(stadium(sg * 38.8, P(0, 104)[1], 3.9, 7.8, -sg * 0.2, 0.45), 0.8, 5) for sg in (-1, 1)]
    holes += [([(hx + 6.1 * math.cos(a), hy + 4.1 * math.sin(a)) for a in [i * math.pi / 24 for i in range(48)]], 0.8, 2),
              (stadium(*P(550, 391), 8.0, 2.4, 0.0, 0.4), 0.7, 2)]
    surf, parts = dress('Body', v, f, (white, black, seam, touch, light, gap),
                        flats=[(-KX, KY, 17.0, 25.0), (KX, KY, 17.0, 25.0)], recesses=holes, bezels=[touch_poly],
                        zones=[(dark_poly, 1)], seams=[dark_poly],
                        pads=[('Touchpad', touch_poly, 0.9, 3)],
                        strips=[('LightBar', touch_poly, 1.7, 4, lambda x, y: y < P(0, 66)[1])], seam_mat=2)

    # the seam gets a smooth band of its own, so its edge does not follow the shell's triangles
    edge = signed(outline)
    low = P(0, 246)[1]

    def rolled(x, y):
        """The shell's height; just past its rim the height of the rim itself, not of some point further up."""
        hit = surf.tree.ray_cast(Vector((x, y, 300.0)), Vector((0, 0, -1)))[0]
        return (hit or surf.tree.find_nearest(Vector((x, y, zm(x, y))))[0]).z

    for side, sg in (('SeamL', -1), ('SeamR', 1)):
        ribbon(side, rolled, dark_poly, [(-0.62, -0.3), (-0.46, 0.1), (0.46, 0.1), (0.62, -0.3)], [seam] * 3,
               lambda x, y, sg=sg: x * sg > 0 and y < low and edge(x, y) < -1.0, step=0.6)

    # ---- face buttons (by position, as the gamepad layout counts them): one plane, symbols all upright
    for name, dx, dy, sym in keys:
        face_button(name, surf, KX + dx, KY + dy, R, sym, clear, ink, grey)
    # ---- direction keys
    for name, ang in arms:
        arrow_key(name, surf, -KX, KY, ang, clear, ink)
    # ---- sticks
    for name, u in (('StickL', 550 - 180), ('StickR', 550 + 180)):
        x, y = P(u, 334)
        stick(name, surf, x, y, rubber, black, black, cap_r=9.7, height=6.0, ring=grip)
    # ---- create, options
    pill('Back', surf, -38.8, P(0, 104)[1], 3.9, 7.8, clear, rise=1.4, rot=0.2)
    pill('Start', surf, 38.8, P(0, 104)[1], 3.9, 7.8, clear, rise=1.4, rot=-0.2)
    for i, (a, b) in enumerate([((291, 68), (295, 61)), ((300, 66), (300, 58)), ((309, 68), (313, 62))]):
        stroke(f'BackInk{i}', [P(*a), P(*b)], 0.45, 0, grey, surf=surf)
    for i, v in enumerate((56, 61, 66)):
        stroke(f'StartInk{i}', [P(791, v), P(804, v)], 0.45, 0, grey, surf=surf)
    # ---- the middle column: speaker, home key, mute
    hole = mat('hole', (0.002, 0.002, 0.003), 0.9)
    for row, (v, cnt) in enumerate(((261, 5), (277, 4))):
        for i in range(cnt):
            x, y = P(550 + (i - (cnt - 1) / 2) * 18, v)
            n = normal_at(surf, x, y, 2)
            o = lathe(f'Speaker{row}{i}', [(1.25, -0.2), (1.2, 0.16), (0.8, 0.2), (0, 0.06)], hole, seg=14)
            place(o, x, y, surf(x, y), n)
    n = normal_at(surf, hx, hy, 5)
    o = slab('Guide', [(5.6 * math.cos(a), 3.6 * math.sin(a)) for a in [i * math.pi / 18 for i in range(36)]], -0.8, 2.0, gloss, bevel=0.9)
    place(o, hx, hy, seat(surf, hx, hy, 4), n)
    pill('Mute', surf, *P(550, 391), 8.0, 2.4, grey, rise=1.0, bevel=0.6)
    for i in range(5):
        x, y = P(550 + (i - 2) * 11, 238)
        o = lathe(f'Led{i}', [(0.62, -0.2), (0.6, 0.22), (0, 0.3)], led if i == 2 else grey, seg=12)
        place(o, x, y, surf(x, y), normal_at(surf, x, y, 2))
    x, y = P(550, 446)
    o = lathe('Mic', [(0.8, -0.2), (0.75, 0.14), (0, 0.05)], hole, seg=14)
    place(o, x, y, surf(x, y), normal_at(surf, x, y, 2))

    # ---- shoulders: flat bumpers on the face side of the top edge, curved triggers below and behind them
    for name, sg in (('LB', -1), ('RB', 1)):
        shoulder(name, outline, sg * 34.0, sg * 66.0, 3.2, 0.2, 5.6, 10.0, gloss, origin=(sg * 50, 46, 3.0), drop=2.4,
                 profile=[(-6, 2.6), (0, 3.0), (3.6, 2.4), (4.8, 0.2), (3.8, -2.2), (0, -2.8), (-6, -2.6)])
    for name, sg in (('LT', -1), ('RT', 1)):
        shoulder(name, outline, sg * 36.0, sg * 65.0, -5.5, 2.2, 12.0, 12.0, gloss, origin=(sg * 51, 45, -1.5), drop=2.0,
                 profile=[(-6, 4.6), (0, 4.8), (4.4, 3.6), (6.0, 0.6), (5.4, -4.0), (5.0, -8.5), (4.4, -11.4), (2.4, -12.4),
                          (0.4, -10.4), (-0.6, -6.6), (-2.0, -3.0), (-6, -1.6)])
    bake_ao()
    return outline


if __name__ == '__main__':
    a = args()
    build()
    export('pad-ps')
    if 'render' in a:
        render(a['render'], size=(1000, 720))
