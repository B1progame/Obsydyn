"""A mouse with left and right button, wheel and two side buttons."""
import os, sys, math
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import bpy
from mathutils import Vector, Matrix
from lib import *
from pad import soften


def build():
    reset()
    shellm = mat('shell', (0.019, 0.020, 0.025), 0.52, coat=0.12)
    seam = mat('seam', (0.002, 0.002, 0.003), 0.7)
    btn = mat('btn', (0.024, 0.026, 0.032), 0.48, coat=0.15)
    rubber = mat('rubber', (0.010, 0.010, 0.012), 0.75)
    metal = mat('metal', (0.30, 0.32, 0.36), 0.3, metal=0.9)
    led = mat('led', (0.2, 0.3, 0.8), 0.3, emit=(0.15, 0.4, 1.0), strength=1.8)

    right = [(0, 62), (13, 61), (23, 56), (29, 45), (31, 28), (29.5, 10), (30, -8), (33, -28), (32, -44), (25, -56), (13, -62), (0, -63)]
    outline = mirrored(catmull(right, 1.0, closed=False))

    def hump(y):
        # low and flat at the front, highest behind the middle
        if y > -14:
            return 15.0 + 19.0 * smooth01((62 - y) / 76.0)
        return 34.0 - 13.0 * smooth01((-14 - y) / 50.0)

    top = lambda x, y: hump(y)
    bot = lambda x, y: 12.0
    zm = lambda x, y: 6.0
    rad = lambda x, y: 24.0
    v, f = body_mesh(outline, top, bot, zm, rad, voxel=1.6, power=2.25, waves=30)
    # a flat base
    v = relax([Vector((p.x, p.y, max(p.z, 0.0))) for p in v], f, 3)
    split = [(0.9, 6), (0.9, 90), (-0.9, 90), (-0.9, 6)]
    arc = [(x, 6 - 7 * (1 - (x / 34.0) ** 2)) for x in range(36, -37, -4)]
    slot = rrect(0, 33, 10.5, 25, 4.5, 8)
    # the two buttons end before the surface turns steep, so that their edges stay clean lines
    left = [(-0.9, 55), (-9, 54), (-16.5, 50.5), (-21.5, 43), (-23, 32), (-23, 10), (-22.5, 3.0)] + [p for p in reversed(arc) if -21 < p[0] < -5] + [(-5.6, arc[9][1] + 0.0), (-5.6, 46), (-0.9, 48)]
    left = soften(left, 1.8)
    rightp = [(-x, y) for x, y in left][::-1]
    surf, parts = dress('Body', v, f, (shellm, seam, btn), zones=[(slot, 1)], bezels=[left, rightp],
                        pads=[('MouseL', left, 0.9, 2), ('MouseR', rightp, 0.9, 2)], seam_mat=1)
    for n in ('MouseL', 'MouseR'):
        o = parts[n]
        repivot(o, (o.location.x / S, 4.0, surf(o.location.x / S, 4.0)))
    # the wheel: turns around the axis that goes through it from side to side
    zc = surf(9, 33) - 4.2
    prof = [(0, -4.0), (6.6, -4.0), (8.4, -3.4), (9.0, -2.2), (8.2, -1.4), (8.2, 1.4), (9.0, 2.2), (8.4, 3.4), (6.6, 4.0), (0, 4.0)]
    w = lathe('Wheel', prof, [rubber, metal], seg=44, center=(0, 33, zc), axis_rot=Matrix.Rotation(math.pi / 2, 3, 'Y'),
              pmat=[1, 1, 0, 0, 0, 0, 0, 1, 1], ang=50)
    for i in range(22):
        a = i / 22 * math.pi * 2
        t = slab(f'Tread{i}', rrect(0, 0, 6.0, 1.0, 0.4, 2), 0.0, 0.5, rubber, bevel=0.3, bseg=2)
        t.rotation_euler = (a - math.pi / 2, 0, 0)
        t.location = Vector((0, math.cos(a) * 8.2, math.sin(a) * 8.2)) * S
        t.parent = w
    # the light line round the back and the small key behind the wheel
    o = slab('Dpi', rrect(0, 11.5, 5.0, 9.0, 2.4, 5), -1.0, 2.0, btn, bevel=0.8, surf=surf)
    stroke('Light', [(0, y) for y in range(-44, -23, 2)], 1.6, 0.0, led, surf=surf, lift=0.12)
    # two side keys on the left flank
    tree = surf.tree
    for name, y in (('Side1', 3.0), ('Side2', 19.0)):
        ring = rrect(0, 0, 14.0, 5.4, 2.6, 6)
        verts = []
        rings = [(-1.5, 1.0), (0.6, 1.0), (1.3, 0.92), (1.55, 0.72)]
        for depth, k in rings:
            for px, py in ring:
                yy, zz = y + px * k, 21.0 + py * k + (y - 10) * -0.06
                hit = tree.ray_cast(Vector((-200, yy, zz)), Vector((1, 0, 0)))
                x = hit[0].x if hit[0] else -30.0
                verts.append((x - depth, yy, zz))
        n = len(ring)
        faces = [(r * n + i, r * n + (i + 1) % n, (r + 1) * n + (i + 1) % n, (r + 1) * n + i) for r in range(len(rings) - 1) for i in range(n)]
        faces.append(tuple(range((len(rings) - 1) * n, len(rings) * n)))
        o = obj(name, verts, faces, btn, origin=verts[0])
        recalc(o)
        sharp(o, 50)
    bake_ao()


if __name__ == '__main__':
    a = args()
    build()
    export('mouse')
    if 'render' in a:
        render(a['render'], views={'top': (0, -0.001, 1), 'quarter': (-0.9, -0.6, 0.8), 'front': (-0.3, 1, 0.55), 'side': (-1, 0, 0.12)}, size=(800, 700))
