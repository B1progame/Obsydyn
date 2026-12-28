"""Parts every controller shares. Object names are what Device3D.svelte moves:
BtnA BtnB BtnX BtnY (by position: bottom, right, left, top), DUp DDown DLeft DRight, StickL StickR,
LB RB LT RT, Back Start Guide Mute Capture, Touchpad, LightBar."""
import math
import bmesh
from mathutils import Vector, Matrix
from lib import *


def normal_at(surface, x, y, r=4.0):
    dx = (surface(x + r, y) - surface(x - r, y)) / (2 * r)
    dy = (surface(x, y + r) - surface(x, y - r)) / (2 * r)
    return Vector((-dx, -dy, 1)).normalized()


def tilt_to(n):
    return Vector((0, 0, 1)).rotation_difference(n).to_matrix()


def seat(surface, x, y, r):
    """The height a round part of radius r sits at: the mean of the surface below its rim."""
    zs = [surface(x + r * math.cos(a), y + r * math.sin(a)) for a in [i * math.pi / 4 for i in range(8)]]
    return (sum(zs) / 8 + surface(x, y)) / 2


def place(o, x, y, z, n):
    """Put a part built at the origin onto the surface, leaning with it."""
    o.location = Vector((x, y, z)) * S
    o.rotation_mode = 'QUATERNION'
    o.rotation_quaternion = Vector((0, 0, 1)).rotation_difference(n)
    return o


def child(o, parent):
    o.parent = parent
    return o


def disc(cx, cy, r):
    return circle(cx, cy, r, 48)


def stadium(cx, cy, w, h, rot=0.0, grow=0.0):
    ca, sa = math.cos(rot), math.sin(rot)
    return [(cx + px * ca - py * sa, cy + px * sa + py * ca) for px, py in rrect(0, 0, w + 2 * grow, h + 2 * grow, min(w, h) / 2 + grow, 8)]


def plus(cx, cy, width, reach, grow):
    """The outline of a direction cross, for the recess it sits in."""
    h, r = width / 2 + grow, reach + grow
    return [(cx + x, cy + y) for x, y in ((-h, r), (-h, h), (-r, h), (-r, -h), (-h, -h), (-h, -r), (h, -r), (h, -h), (r, -h), (r, h), (h, h), (h, r))]


def soften(corners, r):
    """The corners of a polygon, barely rounded."""
    out = []
    n = len(corners)
    for i in range(n):
        p, a, b = Vector(corners[i]), Vector(corners[i - 1]), Vector(corners[(i + 1) % n])
        q = min(r, (a - p).length * 0.45, (b - p).length * 0.45)
        s, e = p + (a - p).normalized() * q, p + (b - p).normalized() * q
        for j in range(5):
            t = j / 4
            out.append(tuple(s * (1 - t) ** 2 + p * 2 * t * (1 - t) + e * t * t))
    return out


def face_button(name, surface, x, y, r, symbol, body, ink, well, symcol=None):
    n = normal_at(surface, x, y, 2.0)
    z = surface(x, y)
    h = 2.1
    b = lathe(name, [(r, -1.6), (r, h - 0.85), (r - 0.07, h - 0.5), (r - 0.24, h - 0.22), (r - 0.5, h - 0.03), (r - 0.9, h + 0.07), (r * 0.5, h + 0.22), (0, h + 0.3)], body, seg=40, ang=60)
    place(b, x, y, z, n)
    top = lambda px, py: h + 0.04 + 0.27 * max(0.0, 1 - (px * px + py * py) / ((r - 0.7) ** 2))
    k = r * 0.46
    col = symcol or ink
    marks = []
    if symbol == 'cross':
        for d in (1, -1):
            marks.append(([(-k * .92, -k * .92 * d), (-k * .3, -k * .3 * d), (k * .3, k * .3 * d), (k * .92, k * .92 * d)], False))
    elif symbol == 'circle':
        marks.append((circle(0, 0, k * 1.08, 28), True))
    elif symbol == 'square':
        marks.append(([(-k * .9, -k * .9), (k * .9, -k * .9), (k * .9, k * .9), (-k * .9, k * .9)], True))
    elif symbol == 'triangle':
        t = k * 1.2
        marks.append(([(0, t), (t * 0.866, -t * 0.5), (-t * 0.866, -t * 0.5)], True))
    elif symbol == 'A':
        marks.append(([(-k * .75, -k), (0, k), (k * .75, -k)], False))
        marks.append(([(-k * .45, -k * .25), (k * .45, -k * .25)], False))
    elif symbol == 'B':
        marks.append(([(-k * .6, -k), (-k * .6, k), (k * .2, k), (k * .6, k * .65), (k * .6, k * .35), (k * .2, 0), (-k * .6, 0)], False))
        marks.append(([(k * .2, 0), (k * .7, -k * .35), (k * .7, -k * .65), (k * .2, -k), (-k * .6, -k)], False))
    elif symbol == 'X':
        marks.append(([(-k * .7, -k), (k * .7, k)], False))
        marks.append(([(-k * .7, k), (k * .7, -k)], False))
    elif symbol == 'Y':
        marks.append(([(-k * .7, k), (0, 0), (k * .7, k)], False))
        marks.append(([(0, 0), (0, -k)], False))
    for i, (path, closed) in enumerate(marks):
        if closed and len(path) < 8:
            path = soften(path, r * 0.09)
        child(stroke(f'{name}Sym{i}', path, r * 0.13, 0, col, closed=closed, surf=top, lift=0.1), b)
    return b


def stick(name, surface, x, y, rubber, collar, base, cap_r=9.6, height=10.5, concave=True, ring=None):
    n = normal_at(surface, x, y, 9)
    z = seat(surface, x, y, cap_r + 2)
    # the fixed socket: a soft collar and the dark gap inside it
    sock = lathe(name + 'Socket', [(cap_r + 3.6, -1.6), (cap_r + 2.9, 0.55), (cap_r + 1.7, 0.95), (cap_r + 0.9, 0.3), (cap_r - 0.6, -1.4), (0, -1.6)], base, seg=36)
    place(sock, x, y, z, n)
    ped = -5.0
    r = cap_r
    h = height
    prof = [(5.6, -ped * 0 - 6.0), (4.2, 0.5), (4.0, h - 5.0), (r - 1.7, h - 3.9), (r - 0.35, h - 3.0), (r, h - 1.9)]
    start = len(prof)
    prof += [(r - 0.15, h - 0.75), (r - 0.75, h + 0.05), (r - 1.7, h + 0.35), (r - 2.7, h + 0.05)]
    if concave:
        prof += [(r - 3.2, h - 0.75), (r * 0.42, h - 1.2), (r * 0.2, h - 1.4), (0, h - 1.45)]
    else:
        prof += [(r - 3.0, h - 0.2), (r * 0.4, h + 0.35), (0, h + 0.5)]
    mats = [rubber, ring or rubber]
    pm = [0] * (len(prof) - 1)
    if ring:
        for i in range(start - 1, start + 3):
            pm[i] = 1
    s = lathe(name, prof, mats, seg=48, pmat=pm, wobble=({start + 1, start + 2}, 0.17), ang=50)
    ridges(s, r - 1.75, h + 0.27, 36, ring or rubber)
    # the pivot lies below the surface, so that a tilted stick swings like the real one
    piv = 7.0
    for v in s.data.vertices:
        v.co.z += piv * S
    place(s, x, y, 0, n)
    s.location = (Vector((x, y, z)) - n * piv) * S
    return s


def ridges(o, radius, height, count, material):
    """Fine raised ridges round a stick rim, part of the stick's own mesh."""
    bm = bmesh.new()
    bm.from_mesh(o.data)
    if material.name not in [m.name for m in o.data.materials]:
        o.data.materials.append(material)
    idx = [m.name for m in o.data.materials].index(material.name)
    for i in range(count):
        a = 2 * math.pi * i / count
        c, sn = math.cos(a), math.sin(a)
        pts = []
        for u, v, w in ((-0.95, -0.27, -0.2), (0.95, -0.27, -0.2), (0.95, 0.27, -0.2), (-0.95, 0.27, -0.2),
                        (-0.7, -0.12, 0.26), (0.7, -0.12, 0.26), (0.7, 0.12, 0.26), (-0.7, 0.12, 0.26)):
            x, y = (radius + u) * c - v * sn, (radius + u) * sn + v * c
            pts.append(bm.verts.new(Vector((x, y, height + w)) * S + o.data.vertices[0].co * 0))
        for f in ((4, 5, 6, 7), (0, 1, 5, 4), (1, 2, 6, 5), (2, 3, 7, 6), (3, 0, 4, 7)):
            face = bm.faces.new([pts[k] for k in f])
            face.material_index = idx
    bm.normal_update()
    bm.to_mesh(o.data)
    bm.free()


def arrow_shape(cx, cy, ang, grow=0.0, reach=11.4, w=8.8, tip=2.4, length=8.6):
    """The rounded pentagon of one direction key (grow: the recess around it). Also returns a turner."""
    hw = w / 2
    base = [(-hw - grow, reach + 0.9 + grow), (hw + grow, reach + 0.9 + grow), (hw + grow, reach - length + 3.6 - grow * 0.4),
            (0.0, reach - length - tip + 2.4 - grow * 1.2), (-hw - grow, reach - length + 3.6 - grow * 0.4)]
    ca, sa = math.cos(ang), math.sin(ang)
    rot = lambda p: (cx + p[0] * ca - p[1] * sa, cy + p[0] * sa + p[1] * ca)
    return [rot(p) for p in soften(base, 1.3 + grow * 0.6)], rot


def arrow_key(name, surface, cx, cy, ang, mat_, ink, reach=11.4, height=2.0):
    """One of the four direction keys, pointing to the middle."""
    loop, rot = arrow_shape(cx, cy, ang, reach=reach)
    mx, my = rot((0 - 0, 0))
    mx, my = cx + (rot((0, reach - 3.4))[0] - cx), cy + (rot((0, reach - 3.4))[1] - cy)
    z = surface(mx, my)
    n = normal_at(surface, mx, my, 2.0)
    local = [(x - mx, y - my) for x, y in loop]
    o = slab(name, local, -1.4, height + 1.4, mat_, bevel=0.8, bseg=5)
    place(o, mx, my, z, n)
    a = [(-1.6, reach - 3.9), (1.6, reach - 3.9), (0, reach - 1.9)]
    tri = [(rot(p)[0] - mx, rot(p)[1] - my) for p in a]
    child(slab(name + 'Mark', tri, height + 0.01, 0.04, ink, bevel=0), o)
    return o


def pill(name, surface, x, y, w, h, mat_, rise=1.5, rot=0.0, bevel=0.8, well=True):
    n = normal_at(surface, x, y, 4)
    z = seat(surface, x, y, min(w, h) / 2 + 0.5)
    r = min(w, h) / 2
    ca, sa = math.cos(rot), math.sin(rot)
    loop = [(px * ca - py * sa, px * sa + py * ca) for px, py in rrect(0, 0, w, h, r, 6)]
    o = slab(name, loop, -1.0, rise + 1.0, mat_, bevel=bevel, bseg=3)
    place(o, x, y, z, n)
    return o


def shoulder(name, outline, x0, x1, zc, out, height, depth, material, origin, steps=26, drop=0.0, round_=2.6, profile=None):
    """A bumper or trigger that follows the top edge of the body between x0 and x1."""
    top = [p for p in outline if p[1] > 0 and min(x0, x1) - 1 <= p[0] <= max(x0, x1) + 1]
    # the highest outline point per x
    def edge_y(x):
        best = None
        n = len(outline)
        for i in range(n):
            a, b = outline[i], outline[(i + 1) % n]
            if (a[0] - x) * (b[0] - x) <= 0 and a[0] != b[0]:
                y = a[1] + (b[1] - a[1]) * (x - a[0]) / (b[0] - a[0])
                if best is None or y > best:
                    best = y
        return best if best is not None else 0.0
    path = []
    for i in range(steps + 1):
        t = i / steps
        x = x0 + (x1 - x0) * t
        e = min(t, 1 - t) * (abs(x1 - x0))
        k = math.sqrt(max(0.0, 1 - (1 - min(1.0, e / 7.0)) ** 2)) * 0.82 + 0.18
        y = edge_y(x)
        dy = edge_y(x + 1) - edge_y(x - 1)
        nv = Vector((-dy, 2.0, 0)).normalized()
        path.append(((x, y + out - depth / 2 * 1.0, zc - drop * abs(t - 0.5)), nv, k, k))
    ring = catmull(profile, 1.0) if profile else [(u, v) for u, v in rrect(0, 0, depth, height, round_, 5)]
    return tube(name, path, ring, material, origin=origin)


def cross_pad(surface, cx, cy, width, reach, material, ink, height=2.6, disc=None):
    """A one-piece looking cross whose four arms are separate parts."""
    z = seat(surface, cx, cy, reach * 0.7)
    n = normal_at(surface, cx, cy, reach)
    h = width / 2
    if disc:
        o = lathe('DpadDisc', [(reach + 2.6, -0.8), (reach + 2.0, 0.55), (reach + 1.0, 0.75), (reach * 0.5, 0.45), (0, 0.4)], disc, seg=48)
        place(o, cx, cy, z, n)
    mid = slab('DpadMid', rrect(0, 0, width + 0.1, width + 0.1, 0.05, 2), -0.8, height + 0.72, material, bevel=0.0)
    place(mid, cx, cy, z, n)
    for name, ang in (('DUp', 0), ('DLeft', math.pi / 2), ('DDown', math.pi), ('DRight', -math.pi / 2)):
        ca, sa = math.cos(ang), math.sin(ang)
        rot = lambda p: (p[0] * ca - p[1] * sa, p[0] * sa + p[1] * ca)
        loop = [rot(p) for p in [(-h, h - 0.35), (h, h - 0.35), (h, reach - 1.2), (h - 1.2, reach), (-h + 1.2, reach), (-h, reach - 1.2)]]
        o = slab(name, loop, -0.8, height + 0.8, material, bevel=0.6, bseg=4)
        place(o, cx, cy, z, n)
        tri = [rot(p) for p in [(-1.3, reach - 3.4), (1.3, reach - 3.4), (0, reach - 1.8)]]
        child(slab(name + 'Mark', tri, height + 0.01, 0.04, ink, bevel=0), o)


def dot_button(name, surface, x, y, r, body, well, ink=None, marks=(), height=1.6):
    """A small round system key with painted lines (marks: lists of (u, v) in mm)."""
    n = normal_at(surface, x, y, r)
    z = seat(surface, x, y, r)
    b = lathe(name, [(r, -1.2), (r, height - 0.5), (r - 0.15, height - 0.1), (r - 0.55, height + 0.05), (0, height + 0.2)], body, seg=32)
    place(b, x, y, z, n)
    for i, (path, closed) in enumerate(marks):
        child(stroke(f'{name}Ink{i}', path, 0.45, height + 0.2, ink, closed=closed), b)
    return b


def shoulders(outline, material, x0=34.0, x1=66.0, zb=3.0, zt=-5.5, origin_y=46):
    for name, sg in (('LB', -1), ('RB', 1)):
        shoulder(name, outline, sg * x0, sg * x1, zb, 0.2, 6.0, 10.0, material, origin=(sg * 50, origin_y, zb), drop=2.4,
                 profile=[(-6, 2.8), (0, 3.2), (3.6, 2.6), (4.8, 0.2), (3.8, -2.4), (0, -3.0), (-6, -2.8)])
    for name, sg in (('LT', -1), ('RT', 1)):
        shoulder(name, outline, sg * (x0 + 3), sg * (x1 - 1), zt, 2.2, 12.0, 12.0, material, origin=(sg * 51, origin_y - 1, zt + 4), drop=2.0,
                 profile=[(-6, 4.6), (0, 4.8), (4.4, 3.6), (6.0, 0.6), (5.4, -4.0), (5.0, -8.5), (4.4, -11.4), (2.4, -12.4),
                          (0.4, -10.4), (-0.6, -6.6), (-2.0, -3.0), (-6, -1.6)])


def handles(y_top=12.0, y_len=66.0, x_from=20.0, x_len=38.0, drop=25.0, lift=3.5, thick=12.0, more_top=3.6, more_bot=5.5, rim=10.0, more_rim=5.0):
    """The shape functions of a two-handled pad: (top, bottom, middle height, rim radius)."""
    def zm(x, y):
        g = smooth01((y_top - y) / y_len) * smooth01((abs(x) - x_from) / x_len)
        return -drop * g - lift * smooth01((8 - y) / 40.0)

    def top(x, y):
        g = smooth01((14 - y) / 40.0) * smooth01((abs(x) - 30) / 24.0)
        return thick + more_top * g - 2.0 * smooth01((-28 - y) / 28.0)

    def bot(x, y):
        g = smooth01((20 - y) / 44.0) * smooth01((abs(x) - 30) / 24.0)
        return thick + 0.5 + more_bot * g - 3.0 * smooth01((-24 - y) / 30.0)

    def rad(x, y):
        g = smooth01((10 - y) / 36.0) * smooth01((abs(x) - 30) / 24.0)
        return rim + more_rim * g

    return top, bot, zm, rad
