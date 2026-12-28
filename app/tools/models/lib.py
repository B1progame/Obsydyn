"""Shared helpers for Obsydyn's device models. All lengths are millimetres here; export() scales by 0.01.
Everything is modelled from scratch by these scripts: no downloaded meshes, no logos."""
import bpy, bmesh, math, random, sys, os
from mathutils import Vector, Matrix
from mathutils.geometry import delaunay_2d_cdt
from mathutils.bvhtree import BVHTree

S = 0.01
HERE = os.path.dirname(os.path.abspath(__file__))
OUT = os.path.normpath(os.path.join(HERE, '..', '..', 'public', 'models'))


def reset():
    bpy.ops.wm.read_factory_settings(use_empty=True)


# ---------------------------------------------------------------- materials
def mat(name, color, rough=0.4, metal=0.0, emit=None, strength=1.0, coat=0.0):
    m = bpy.data.materials.get(name)
    if m:
        return m
    m = bpy.data.materials.new(name)
    m.use_nodes = True
    b = m.node_tree.nodes['Principled BSDF']
    b.inputs['Base Color'].default_value = (*color, 1)
    b.inputs['Roughness'].default_value = rough
    b.inputs['Metallic'].default_value = metal
    if coat:
        b.inputs['Coat Weight'].default_value = coat
        b.inputs['Coat Roughness'].default_value = 0.08
    if emit:
        b.inputs['Emission Color'].default_value = (*emit, 1)
        b.inputs['Emission Strength'].default_value = strength
    return m


# ---------------------------------------------------------------- 2D curves
def catmull(pts, step=1.0, closed=True):
    """Smooth curve through the control points, resampled about every `step`."""
    n = len(pts)
    out = []
    for i in range(n if closed else n - 1):
        p0 = Vector(pts[(i - 1) % n] if closed or i > 0 else pts[0])
        p1, p2 = Vector(pts[i]), Vector(pts[(i + 1) % n])
        p3 = Vector(pts[(i + 2) % n] if closed or i + 2 < n else pts[-1])
        k = max(1, int((p2 - p1).length / step + 0.5))
        for j in range(k):
            t = j / k
            v = 0.5 * ((2 * p1) + (-p0 + p2) * t + (2 * p0 - 5 * p1 + 4 * p2 - p3) * t * t + (-p0 + 3 * p1 - 3 * p2 + p3) * t ** 3)
            out.append((v.x, v.y))
    if not closed:
        out.append(tuple(pts[-1]))
    return out


def mirrored(right):
    """A right half (top centre to bottom centre) closed with its mirror image."""
    return right + [(-x, y) for x, y in reversed(right[1:-1])]


def fair(loop, sigma=4.0, step=0.8):
    """Irons the small waves out of a closed curve: even spacing, then a wide soft average that keeps its size."""
    n = len(loop)
    at = [0.0]
    for i in range(n):
        a, b = loop[i], loop[(i + 1) % n]
        at.append(at[-1] + math.hypot(b[0] - a[0], b[1] - a[1]))
    m, pts, j = max(16, int(at[-1] / step)), [], 0
    for i in range(m):
        d = at[-1] * i / m
        while at[j + 1] < d:
            j += 1
        t, a, b = (d - at[j]) / max(1e-9, at[j + 1] - at[j]), loop[j], loop[(j + 1) % n]
        pts.append((a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t))
    w = int(3 * sigma / step)
    k = [math.exp(-0.5 * (i * step / sigma) ** 2) for i in range(-w, w + 1)]
    total = sum(k)
    soft = lambda q: [tuple(sum(k[i + w] * q[(c + i) % m][d] for i in range(-w, w + 1)) / total for d in (0, 1)) for c in range(m)]
    one = soft(pts)
    two = soft(one)
    return [(2 * a[0] - b[0], 2 * a[1] - b[1]) for a, b in zip(one, two)]


def inside(poly, x, y):
    hit = False
    j = len(poly) - 1
    for i in range(len(poly)):
        ax, ay = poly[i]
        bx, by = poly[j]
        if (ay > y) != (by > y) and x < (bx - ax) * (y - ay) / (by - ay) + ax:
            hit = not hit
        j = i
    return hit


class Edges:
    """Fast nearest distance to a set of polylines."""

    def __init__(self, loops, closed=True, cell=6.0):
        self.cell = cell
        self.grid = {}
        for loop in loops:
            n = len(loop)
            for i in range(n if closed else n - 1):
                a, b = loop[i], loop[(i + 1) % n]
                for gx in range(int(math.floor(min(a[0], b[0]) / cell)), int(math.floor(max(a[0], b[0]) / cell)) + 1):
                    for gy in range(int(math.floor(min(a[1], b[1]) / cell)), int(math.floor(max(a[1], b[1]) / cell)) + 1):
                        self.grid.setdefault((gx, gy), []).append((a, b))

    def dist(self, x, y, limit=60.0):
        c = self.cell
        cx, cy = int(math.floor(x / c)), int(math.floor(y / c))
        best = limit * limit
        r = 0
        while r <= int(limit / c) + 1:
            for gx in range(cx - r, cx + r + 1):
                for gy in range(cy - r, cy + r + 1):
                    if max(abs(gx - cx), abs(gy - cy)) != r:
                        continue
                    for (ax, ay), (bx, by) in self.grid.get((gx, gy), ()):
                        dx, dy = bx - ax, by - ay
                        t = max(0.0, min(1.0, ((x - ax) * dx + (y - ay) * dy) / (dx * dx + dy * dy + 1e-12)))
                        d = (x - ax - t * dx) ** 2 + (y - ay - t * dy) ** 2
                        if d < best:
                            best = d
            if best <= (r * c) ** 2:
                break
            r += 1
        return math.sqrt(best)


def smooth01(t):
    t = max(0.0, min(1.0, t))
    return t * t * (3 - 2 * t)


class Spread:
    """Keeps points apart."""

    def __init__(self):
        self.g = {}

    def add(self, x, y, gap):
        c = 3.0
        cx, cy = int(x // c), int(y // c)
        for gx in range(cx - 1, cx + 2):
            for gy in range(cy - 1, cy + 2):
                for px, py in self.g.get((gx, gy), ()):
                    if (px - x) ** 2 + (py - y) ** 2 < gap * gap:
                        return False
        self.g.setdefault((cx, cy), []).append((x, y))
        return True


# ---------------------------------------------------------------- meshes
def obj(name, verts, faces, mats, fmat=None, smooth=True, origin=None, parent=None):
    """A mesh object from plain lists (mm). `origin` is the pivot the app turns and moves it around."""
    o0 = Vector(origin) if origin is not None else Vector((0, 0, 0))
    me = bpy.data.meshes.new(name)
    me.from_pydata([(Vector(v) - o0) * S for v in verts], [], faces)
    for m in (mats if isinstance(mats, list) else [mats]):
        me.materials.append(m)
    if fmat:
        for p, i in zip(me.polygons, fmat):
            p.material_index = i
    for p in me.polygons:
        p.use_smooth = smooth
    me.update()
    o = bpy.data.objects.new(name, me)
    o.location = o0 * S
    bpy.context.collection.objects.link(o)
    if parent:
        o.parent = parent
        o.location = o0 * S - parent.location
    return o


def recalc(o):
    bm = bmesh.new()
    bm.from_mesh(o.data)
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    bm.to_mesh(o.data)
    bm.free()
    return o


def sharp(o, angle=38):
    """Smooth surfaces with crisp edges where faces meet at more than `angle` degrees."""
    bm = bmesh.new()
    bm.from_mesh(o.data)
    for e in bm.edges:
        e.smooth = not (len(e.link_faces) == 2 and e.calc_face_angle(0) > math.radians(angle))
    for f in bm.faces:
        f.smooth = True
    bm.to_mesh(o.data)
    bm.free()
    return o


def lathe(name, profile, mats, seg=40, center=(0, 0, 0), origin=None, pmat=None, wobble=None, ang=42, axis_rot=None):
    """Turn a (radius, height) profile around the vertical axis. pmat: material index per profile step."""
    verts, faces, fmat = [], [], []
    rows = []
    for i, (r, h) in enumerate(profile):
        if r <= 1e-6:
            rows.append([len(verts)])
            verts.append(Vector((0, 0, h)))
        else:
            row = []
            for s in range(seg):
                a = 2 * math.pi * s / seg
                rr, hh = r, h
                if wobble and i in wobble[0]:
                    hh += wobble[1] * (1 if s % 2 else -1)
                row.append(len(verts))
                verts.append(Vector((rr * math.cos(a), rr * math.sin(a), hh)))
            rows.append(row)
    for i in range(len(rows) - 1):
        a, b = rows[i], rows[i + 1]
        m = pmat[i] if pmat else 0
        for s in range(seg):
            t = (s + 1) % seg
            if len(a) == 1:
                faces.append((a[0], b[s], b[t]))
            elif len(b) == 1:
                faces.append((a[s], b[0], a[t]))
            else:
                faces.append((a[s], b[s], b[t], a[t]))
            fmat.append(m)
    R = axis_rot or Matrix.Identity(3)
    c = Vector(center)
    verts = [R @ v + c for v in verts]
    o = obj(name, verts, faces, mats, fmat, origin=origin if origin is not None else center)
    recalc(o)
    return sharp(o, ang)


def tri_fill(loop):
    """Triangles of a simple polygon."""
    n = len(loop)
    res = delaunay_2d_cdt([Vector(p) for p in loop], [(i, (i + 1) % n) for i in range(n)], [list(range(n))], 1, 1e-6)
    return res[0], res[2]


def slab(name, loop, z0, height, material, bevel=0.8, bseg=3, surf=None, origin=None, top_mat=None, dome=0.0):
    """A flat shape with thickness and a rounded top edge: keys, d-pad arms, pills, symbols.
    With `surf` (x, y) -> z, the shape is laid onto that surface."""
    loop = list(loop)
    area = sum(loop[i - 1][0] * loop[i][1] - loop[i][0] * loop[i - 1][1] for i in range(len(loop)))
    if area < 0:
        loop.reverse()
    n = len(loop)
    nrm = []
    for i in range(n):
        a, b, c = Vector(loop[i - 1]), Vector(loop[i]), Vector(loop[(i + 1) % n])
        e1, e2 = (b - a).normalized(), (c - b).normalized()
        n1, n2 = Vector((-e1.y, e1.x)), Vector((-e2.y, e2.x))
        m = (n1 + n2)
        m = m.normalized() if m.length > 1e-6 else n1
        k = 1.0 / max(0.4, m.dot(n1))
        nrm.append(m * k)
    verts, faces = [], []
    rings = [(0.0, 0.0)]
    if bevel > 0:
        for i in range(bseg + 1):
            a = i / bseg * math.pi / 2
            rings.append((bevel * (1 - math.cos(a)), height - bevel + bevel * math.sin(a)))
    else:
        rings.append((0.0, height))
    base = surf or (lambda x, y: 0.0)
    for inset, h in rings:
        for i in range(n):
            p = Vector(loop[i]) + nrm[i] * inset
            verts.append((p.x, p.y, base(p.x, p.y) + z0 + h))
    for r in range(len(rings) - 1):
        a, b = r * n, (r + 1) * n
        for i in range(n):
            j = (i + 1) % n
            faces.append((a + i, a + j, b + j, b + i))
    nside = len(faces)
    last = (len(rings) - 1) * n
    inner = [(verts[last + i][0], verts[last + i][1]) for i in range(n)]
    if dome or surf:
        pts = [Vector(p) for p in inner]
        xs, ys = [p[0] for p in inner], [p[1] for p in inner]
        cx, cy = sum(xs) / n, sum(ys) / n
        rad = max(math.hypot(x - cx, y - cy) for x, y in inner)
        step = max(0.6, rad / 4)
        ed = Edges([inner])
        y = min(ys) + step
        while y < max(ys):
            x = min(xs) + step
            while x < max(xs):
                if inside(inner, x, y) and ed.dist(x, y) > step * 0.5:
                    pts.append(Vector((x, y)))
                x += step
            y += step
        res = delaunay_2d_cdt(pts, [(i, (i + 1) % n) for i in range(n)], [list(range(n))], 1, 1e-6)
        vm = []
        for k, p in enumerate(res[0]):
            src = res[3][k]
            if src and src[0] < n:
                vm.append(last + src[0])
            else:
                e = min(1.0, ed.dist(p.x, p.y) / max(rad * 0.8, 0.1))
                vm.append(len(verts))
                verts.append((p.x, p.y, base(p.x, p.y) + z0 + height + dome * (1 - (1 - e) ** 2)))
        for f in res[2]:
            faces.append(tuple(vm[i] for i in f))
    else:
        coords, tris = tri_fill(inner)
        idx = []
        for c in coords:
            idx.append(last + min(range(n), key=lambda i: (inner[i][0] - c.x) ** 2 + (inner[i][1] - c.y) ** 2))
        for f in tris:
            faces.append(tuple(idx[i] for i in f))
    mats = [material, top_mat] if top_mat else [material]
    fm = [0] * nside + [1 if top_mat else 0] * (len(faces) - nside)
    o = obj(name, verts, faces, mats, fm, origin=origin)
    return sharp(o, 50)


def rrect(cx, cy, w, h, r, seg=5):
    r = min(r, w / 2 - 1e-3, h / 2 - 1e-3)
    out = []
    for qx, qy, a0 in ((1, 1, 0), (-1, 1, 90), (-1, -1, 180), (1, -1, 270)):
        for i in range(seg + 1):
            a = math.radians(a0 + 90 * i / seg)
            out.append((cx + qx * (w / 2 - r) + r * math.cos(a), cy + qy * (h / 2 - r) + r * math.sin(a)))
    return out


def circle(cx, cy, r, seg=32):
    return [(cx + r * math.cos(2 * math.pi * i / seg), cy + r * math.sin(2 * math.pi * i / seg)) for i in range(seg)]


def stroke(name, path, width, z, material, closed=False, surf=None, origin=None, lift=0.06):
    """A flat painted line (button symbols, legends, grooves) laid on a surface."""
    pts = [Vector(p) for p in path]
    fine = []
    for i in range(len(pts) if closed else len(pts) - 1):
        a, b = pts[i], pts[(i + 1) % len(pts)]
        k = max(1, int((b - a).length / 0.7 + 0.5))
        fine.extend(a.lerp(b, j / k) for j in range(k))
    pts = fine if closed else fine + [pts[-1]]
    n = len(pts)
    base = surf or (lambda x, y: 0.0)
    verts, faces = [], []
    for i in range(n):
        a = pts[i - 1] if (closed or i > 0) else pts[i]
        c = pts[(i + 1) % n] if (closed or i < n - 1) else pts[i]
        d1 = (pts[i] - a).normalized() if (pts[i] - a).length > 1e-6 else (c - pts[i]).normalized()
        d2 = (c - pts[i]).normalized() if (c - pts[i]).length > 1e-6 else d1
        n1, n2 = Vector((-d1.y, d1.x)), Vector((-d2.y, d2.x))
        m = (n1 + n2).normalized()
        k = 1.0 / max(0.45, m.dot(n1))
        for s in (1, -1):
            p = pts[i] + m * (width / 2 * k * s)
            verts.append((p.x, p.y, base(p.x, p.y) + z + lift))
    for i in range(n if closed else n - 1):
        j = (i + 1) % n
        faces.append((2 * i, 2 * j, 2 * j + 1, 2 * i + 1))
    o = obj(name, verts, faces, material, origin=origin, smooth=False)
    # painted lines face upwards
    me = o.data
    if me.polygons and sum(p.normal.z for p in me.polygons) < 0:
        me.flip_normals()
    return o


def relax(verts, faces, iters, lam=0.55, mu=-0.57, only=None):
    """Removes the small waves of a mesh. With mu=0 it also rounds off (shrinks) the chosen vertices."""
    near = [set() for _ in verts]
    for f in faces:
        for i, a in enumerate(f):
            b = f[(i + 1) % len(f)]
            near[a].add(b)
            near[b].add(a)
    co = [Vector(v) for v in verts]
    pick = [i for i in range(len(co)) if near[i] and (only is None or only(co[i]))]
    for _ in range(iters):
        for k in (lam, mu):
            if not k:
                continue
            new = [(i, co[i] + (sum((co[j] for j in near[i]), Vector()) / len(near[i]) - co[i]) * k) for i in pick]
            for i, p in new:
                co[i] = p
    return co


def inflate(outline, top, bot, zm, rad, power=2.1, grid=2.0):
    """A closed body from a top-view outline: `top` above and `bot` below the middle height `zm`,
    with a round rim of radius `rad` (all functions of x, y). Returns (verts, triangles)."""
    edge = Edges([outline])
    sp = Spread()
    pts, cons = [], []
    for x, y in outline:
        sp.add(x, y, 0)
        pts.append((x, y))
    n = len(outline)
    cons = [(i, (i + 1) % n) for i in range(n)]
    for d in (0.2, 0.7, 1.5, 2.7, 4.2, 6.0):
        for i in range(n):
            a, b = Vector(outline[i - 1]), Vector(outline[(i + 1) % n])
            t = (b - a).normalized()
            p = Vector(outline[i])
            for sg in (1, -1):
                q = p + Vector((-t.y, t.x)) * d * sg
                if inside(outline, q.x, q.y) and edge.dist(q.x, q.y) > d * 0.92:
                    if sp.add(q.x, q.y, min(0.5 + d * 0.3, 1.7)):
                        pts.append((q.x, q.y))
                    break
    xs, ys = [p[0] for p in outline], [p[1] for p in outline]
    row, y = 0, min(ys)
    while y < max(ys):
        x = min(xs) + (grid / 2 if row % 2 else 0)
        while x < max(xs):
            if inside(outline, x, y) and edge.dist(x, y) > 1.0 and sp.add(x, y, grid * 0.62):
                pts.append((x, y))
            x += grid
        y += grid * 0.866
        row += 1
    res = delaunay_2d_cdt([Vector(p) for p in pts], cons, [], 0, 1e-5)
    co = [(v.x, v.y) for v in res[0]]
    tris = [tuple(f) for f in res[2] if inside(outline, sum(co[i][0] for i in f) / 3, sum(co[i][1] for i in f) / 3)]
    used = sorted({i for f in tris for i in f})
    zt, zb, dist = {}, {}, {}
    for i in used:
        x, y = co[i]
        dist[i] = edge.dist(x, y)
        e = min(1.0, dist[i] / rad(x, y))
        pr = 0.0 if dist[i] < 0.05 else (1 - (1 - e) ** power) ** (1 / power)
        zt[i] = zm(x, y) + top(x, y) * pr
        zb[i] = zm(x, y) - bot(x, y) * pr
    verts, vt, vb, faces = [], {}, {}, []
    for i in used:
        vt[i] = len(verts)
        verts.append((co[i][0], co[i][1], zt[i]))
        if dist[i] < 0.05:
            vb[i] = vt[i]
        else:
            vb[i] = len(verts)
            verts.append((co[i][0], co[i][1], zb[i]))
    for f in tris:
        faces.append(tuple(vt[i] for i in f))
        faces.append(tuple(vb[i] for i in reversed(f)))
    return verts, faces


def remesh(verts, faces, voxel):
    """An even new skin over a shape (Blender's voxel remesh), as triangles."""
    me = bpy.data.meshes.new('tmp')
    me.from_pydata(verts, [], faces)
    o = bpy.data.objects.new('tmp', me)
    bpy.context.collection.objects.link(o)
    m = o.modifiers.new('r', 'REMESH')
    m.mode = 'VOXEL'
    m.voxel_size = voxel
    ev = o.evaluated_get(bpy.context.evaluated_depsgraph_get())
    out = ev.to_mesh()
    out.calc_loop_triangles()
    v = [p.co.copy() for p in out.vertices]
    f = [tuple(t.vertices) for t in out.loop_triangles]
    ev.to_mesh_clear()
    bpy.data.objects.remove(o)
    bpy.data.meshes.remove(me)
    return v, f


def signed(poly):
    """Signed distance to a closed curve seen from above: negative inside."""
    e = Edges([poly])
    return lambda x, y: -e.dist(x, y, 12.0) if inside(poly, x, y) else e.dist(x, y, 12.0)


def cut(verts, tris, field, level=0.0, snap=0.16):
    """Splits every triangle where field(x, y) crosses `level`, so that an edge of the mesh runs exactly
    along that curve: material borders stay perfectly smooth on any shape."""
    verts = [Vector(v) for v in verts]
    val = [field(v.x, v.y) - level for v in verts]
    val = [0.0 if abs(a) < snap else a for a in val]
    mids = {}

    def mid(a, b):
        k = (min(a, b), max(a, b))
        if k not in mids:
            t = val[a] / (val[a] - val[b])
            mids[k] = len(verts)
            verts.append(verts[a].lerp(verts[b], t))
        return mids[k]

    out = []
    for f in tris:
        s = [(val[i] > 0) - (val[i] < 0) for i in f]
        if not (1 in s and -1 in s):
            out.append(f)
            continue
        # turn so that the corner alone on its side comes first
        for r in range(3):
            a, b, c = f[r], f[(r + 1) % 3], f[(r + 2) % 3]
            if val[a] == 0:
                if val[b] * val[c] < 0:
                    m = mid(b, c)
                    out += [(a, b, m), (a, m, c)]
                    break
            elif val[b] * val[a] < 0 and val[c] * val[a] < 0:
                p, q = mid(a, b), mid(a, c)
                out += [(a, p, q), (p, b, c), (p, c, q)]
                break
        else:
            out.append(f)
    return verts, out


def vertex_normals(verts, tris):
    n = [Vector() for _ in verts]
    for a, b, c in tris:
        fn = (verts[b] - verts[a]).cross(verts[c] - verts[a])
        for i in (a, b, c):
            n[i] += fn
    return [v.normalized() if v.length > 1e-9 else Vector((0, 0, 1)) for v in n]


def pick_mesh(name, verts, tris, mats, fmat, origin=None):
    """An object from the listed triangles only (unused vertices dropped)."""
    remap, v2, f2 = {}, [], []
    for f in tris:
        ids = []
        for i in f:
            if i not in remap:
                remap[i] = len(v2)
                v2.append(verts[i])
            ids.append(remap[i])
        f2.append(tuple(ids))
    return obj(name, v2, f2, mats, fmat, origin=origin)


def flatten(verts, tris, cx, cy, r_in, r_out):
    """A level spot in the top surface, so that a group of keys sits in one plane and faces one way."""
    normals = vertex_normals(verts, tris)
    top = [i for i, v in enumerate(verts) if normals[i].z > 0.25 and math.hypot(v.x - cx, v.y - cy) < r_out]
    core = [i for i in top if math.hypot(verts[i].x - cx, verts[i].y - cy) < r_in * 0.8]
    n = sum((normals[i] for i in core), Vector()).normalized()
    mid = sum((verts[i] for i in core), Vector()) / len(core)
    for i in top:
        v = verts[i]
        w = smooth01((r_out - math.hypot(v.x - cx, v.y - cy)) / (r_out - r_in))
        z = mid.z - (n.x * (v.x - mid.x) + n.y * (v.y - mid.y)) / n.z
        verts[i] = Vector((v.x, v.y, v.z + (z - v.z) * w))


def even_normals(o, hard, rounds=2):
    """Smooth shading without the streaks that slivers leave: vertex normals averaged with their neighbours.
    The faces marked `hard` (walls and floors of key recesses) stay flat and crisp and do not bleed into it."""
    me = o.data
    near = [set() for _ in me.vertices]
    base = [Vector() for _ in me.vertices]
    for p, h in zip(me.polygons, hard):
        if h:
            continue
        ids = list(p.vertices)
        for k, i in enumerate(ids):
            base[i] += p.normal * p.area
            near[i].add(ids[k - 1])
            near[ids[k - 1]].add(i)
    ns = [v.normalized() if v.length > 1e-12 else Vector((0, 0, 1)) for v in base]
    for _ in range(rounds):
        ns = [sum((ns[j] for j in near[i]), ns[i] * 1.0).normalized() for i in range(len(ns))]
    loops = []
    for p, h in zip(me.polygons, hard):
        for i in p.vertices:
            loops.append(p.normal.copy() if h else ns[i])
    me.normals_split_custom_set(loops)


def repivot(o, point):
    """Moves an object's pivot (mm) without moving the mesh."""
    p = Vector(point) * S
    o.data.transform(Matrix.Translation(o.location - p))
    o.location = p
    return o


def surface_of(verts, tris):
    tree = BVHTree.FromPolygons(verts, tris)

    def surface(x, y):
        hit = tree.ray_cast(Vector((x, y, 300.0)), Vector((0, 0, -1)))
        if hit[0] is None:
            near = tree.find_nearest(Vector((x, y, 0)))
            return near[0].z
        return hit[0].z

    surface.tree = tree
    return surface


def rim_list(tris):
    seen = set()
    for f in tris:
        for i in range(3):
            seen.add((f[i], f[(i + 1) % 3]))
    return [(a, b) for a, b in seen if (b, a) not in seen]


def body_mesh(outline, top, bot, zm, rad, voxel=1.45, power=2.1, waves=10, round_where=None, round_iters=0):
    v, f = inflate(outline, top, bot, zm, rad, power)
    v, f = remesh(v, f, voxel)
    v = relax(v, f, waves)
    if round_where:
        v = relax(v, f, round_iters, lam=0.5, mu=0, only=round_where)
        v = relax(v, f, 4)
    return v, f


def resample(curve, step=0.5):
    """The closed curve counter-clockwise in equal steps, with the outward direction at every point."""
    pts = [Vector((p[0], p[1])) for p in curve]
    if sum(a.x * b.y - b.x * a.y for a, b in zip(pts, pts[1:] + pts[:1])) < 0:
        pts.reverse()
    out = []
    for a, b in zip(pts, pts[1:] + pts[:1]):
        n = max(1, math.ceil((b - a).length / step))
        out += [a.lerp(b, i / n) for i in range(n)]
    norms = []
    for i in range(len(out)):
        t = out[(i + 2) % len(out)] - out[i - 2]
        norms.append(Vector((t.y, -t.x)).normalized())
    return out, norms


def ribbon(name, surface, curve, profile, mats, keep=None, step=0.85):
    """A smooth band of constant width along a curve, lying on the surface. profile: (offset outwards, height)."""
    pts, ns = resample(curve, step)
    closed = keep is None
    if keep:
        ok = [keep(p.x, p.y) for p in pts]
        start = next(i for i in range(len(pts)) if ok[i] and not ok[i - 1])
        order = []
        while ok[(start + len(order)) % len(pts)]:
            order.append((start + len(order)) % len(pts))
        pts, ns = [pts[i] for i in order], [ns[i] for i in order]
    verts = []
    for p, n in zip(pts, ns):
        for off, h in profile:
            x, y = p.x + n.x * off, p.y + n.y * off
            verts.append(Vector((x, y, surface(x, y) + h)))
    w, faces, fm, used = len(profile), [], [], []
    for m in mats:
        if m not in used:
            used.append(m)
    for i in range(len(pts) if closed else len(pts) - 1):
        a, b = i * w, (i + 1) % len(pts) * w
        for k in range(w - 1):
            faces.append((a + k, a + k + 1, b + k + 1, b + k))
            fm.append(used.index(mats[k]))
    o = pick_mesh(name, verts, faces, used, fm)
    recalc_up(o)
    return sharp(o, 50)


def recalc_up(o):
    """Turns the faces of an open sheet to look upwards."""
    if sum(p.normal.z * p.area for p in o.data.polygons) < 0:
        o.data.flip_normals()


def plate(name, surface, curve, lift, material, base=-0.4):
    """A raised part on the surface with a clean, rounded edge."""
    pts, ns = resample(curve, 0.7)
    n = len(pts)
    inner = [p - q * 0.4 for p, q in zip(pts, ns)]
    field = signed([(p.x, p.y) for p in pts])
    grid = []
    xs, ys = [p.x for p in pts], [p.y for p in pts]
    y = min(ys)
    while y < max(ys):
        x = min(xs)
        while x < max(xs):
            if field(x, y) < -1.0:
                grid.append(Vector((x, y)))
            x += 1.3
        y += 1.3
    cloud = pts + inner + grid
    edges = [(n + i, n + (i + 1) % n) for i in range(n)]
    cv, _, cf, orig_v, _, _ = delaunay_2d_cdt(cloud, edges, [list(range(n))], 1, 1e-5)
    rim = {j for j, src in enumerate(orig_v) if any(i < n for i in src)}
    verts = [Vector((v.x, v.y, surface(v.x, v.y) + lift - (0.28 if j in rim else 0.0))) for j, v in enumerate(cv)]
    faces = [tuple(f) for f in cf]
    # turn the top upwards, then drop a wall from its border
    a, b, c = (verts[i] for i in faces[0])
    if (b - a).cross(c - a).z < 0:
        faces = [f[::-1] for f in faces]
    low = {}
    for a, b in rim_list(faces):
        for i in (a, b):
            if i not in low:
                low[i] = len(verts)
                verts.append(Vector((verts[i].x, verts[i].y, surface(verts[i].x, verts[i].y) + base)))
        faces += [(b, a, low[a]), (b, low[a], low[b])]
    mid = sum(verts, Vector()) / len(verts)
    o = pick_mesh(name, verts, faces, [material], None, origin=(mid.x, mid.y, mid.z))
    return sharp(o, 45)


def dress(name, verts, tris, mats, zones=(), seams=(), pads=(), strips=(), seam_mat=None, flats=(), recesses=(), seam_up=-2.0, bezels=(), seam_edge=None):
    """Turns a body mesh into the finished shell.
    zones: (curve, material index) - painted areas, cut cleanly along the curve.
    seams: curves along which a thin dark gap is pressed in (material `seam_mat`).
    pads: (object name, curve, raise, material index) - raised parts of the top that are their own object.
    strips: (object name, inner curve, width, material index, keep(x, y)) - an even band around a curve,
            as its own object.
    Returns (surface(x, y) of the finished top, {name: object})."""
    for cx, cy, r_in, r_out in flats:
        flatten(verts, tris, cx, cy, r_in, r_out)
    zf = [(signed(c), m) for c, m in zones]
    for f, _ in zf:
        verts, tris = cut(verts, tris, f)
    sf = [signed(c) for c in seams]
    for f in sf:
        for lv in (-0.36, 0.36):
            verts, tris = cut(verts, tris, f, lv, 0.1)
    rf = [(signed(c), depth, m) for c, depth, m in recesses]
    for f, _, _ in rf:
        for lv in (0.0, -0.3):
            verts, tris = cut(verts, tris, f, lv, 0.07)
    normals = vertex_normals(verts, tris)
    centre = [sum((verts[i] for i in f), Vector()) / 3 for f in tris]
    up = [(verts[f[1]] - verts[f[0]]).cross(verts[f[2]] - verts[f[0]]).normalized().z for f in tris]
    fmat = [0] * len(tris)
    for t, c in enumerate(centre):
        for f, m in zf:
            if f(c.x, c.y) < 0:
                fmat[t] = m
                break
        if up[t] > seam_up and any(abs(f(c.x, c.y)) < 0.36 for f in sf):
            fmat[t] = seam_mat
    push = {}
    for f in sf:
        for i, v in enumerate(verts):
            if abs(f(v.x, v.y)) <= 0.12 and normals[i].z > 0.6:
                push[i] = 0.4
    orig = [v.copy() for v in verts]
    for i, d in push.items():
        verts[i] = verts[i] - normals[i] * d
    # the recesses the keys sit in: a clean wall and a floor below
    hole = [False] * len(tris)
    sunk = {}
    for f, depth, m in rf:
        for t, c in enumerate(centre):
            if up[t] > 0.2 and f(c.x, c.y) < 0:
                hole[t] = True
                fmat[t] = m
        for i, v in enumerate(orig):
            if normals[i].z > 0.2 and f(v.x, v.y) < -0.22:
                sunk[i] = depth
    for i, d in sunk.items():
        verts[i] = verts[i] - normals[i] * d
    surface = surface_of(orig, tris)
    body = pick_mesh(name, verts, tris, list(mats), fmat)
    sharp(body, 65)
    even_normals(body, hole)
    # every raised part and every rim is its own smooth mesh, so no edge depends on the shell triangles
    parts = {}
    for pname, curve, lift, m in pads:
        parts[pname] = plate(pname, surface, curve, lift, mats[m])
    for pname, curve, width, m, keep in strips:
        parts[pname] = ribbon(pname, surface, curve, [(0.3, -0.1), (0.42, 0.14), (0.25 + width - 0.12, 0.14), (0.25 + width, -0.1)], [mats[m]] * 3, keep)
    for i, (curve, depth, m) in enumerate(recesses):
        cx = sum(p[0] for p in curve) / len(curve)
        cy = sum(p[1] for p in curve) / len(curve)
        outer = next((mats[zm] for c, zm in zones if inside(c, cx, cy)), mats[0])
        ribbon(f'Bezel{i}', surface, curve, [(-0.25, -depth), (-0.21, 0.17), (0.18, 0.2), (0.53, 0.07), (0.7, -0.12)],
               [mats[m]] * 2 + [outer] * 2)
    for i, curve in enumerate(bezels):
        ribbon(f'Gap{i}', surface, curve, [(-0.3, -0.2), (-0.1, 0.16), (0.55, 0.16), (0.75, -0.15)], [seam_edge or mats[seam_mat]] * 3)
    return surface_of(orig, tris), parts


def tube(name, path, ring, material, origin=None, caps=True, ang=50):
    """Sweep: at every path point (x,y,z) with its side vectors, the ring [(u, v)] is placed
    (u outwards, v up). path items: (point, out_vector, scale_u, scale_v)."""
    verts, faces = [], []
    m = len(ring)
    for p, out, su, sv in path:
        p, out = Vector(p), Vector(out).normalized()
        up = Vector((0, 0, 1))
        for u, v in ring:
            verts.append(p + out * (u * su) + up * (v * sv))
    for i in range(len(path) - 1):
        for j in range(m):
            k = (j + 1) % m
            faces.append((i * m + j, i * m + k, (i + 1) * m + k, (i + 1) * m + j))
    if caps:
        faces.append(tuple(range(m - 1, -1, -1)))
        faces.append(tuple(range((len(path) - 1) * m, len(path) * m)))
    o = obj(name, verts, faces, material, origin=origin)
    recalc(o)
    return sharp(o, ang)


# ---------------------------------------------------------------- finishing
def bake_ao(objects=None, rays=72, reach=8.0, strength=0.6, soften=6):
    """Ambient occlusion into the vertex colours (three multiplies them in)."""
    objects = objects or [o for o in bpy.context.collection.objects if o.type == 'MESH']
    bpy.context.view_layer.update()
    verts, polys = [], []
    for o in objects:
        base = len(verts)
        mw = o.matrix_world
        verts.extend(mw @ v.co for v in o.data.vertices)
        polys.extend([base + i for i in p.vertices] for p in o.data.polygons)
    tree = BVHTree.FromPolygons(verts, polys)
    random.seed(7)
    dirs = []
    for i in range(rays):
        u, v = (i + 0.5) / rays, random.random()
        r, a = math.sqrt(u), 2 * math.pi * v
        dirs.append(Vector((r * math.cos(a), r * math.sin(a), math.sqrt(1 - u))))
    done = set()
    for o in objects:
        me = o.data
        if me.name in done:
            continue
        done.add(me.name)
        mw = o.matrix_world
        nm = mw.to_3x3()
        normals = [v.vector for v in me.vertex_normals]
        vals = []
        for v, n in zip(me.vertices, normals):
            n = (nm @ n).normalized()
            t = n.orthogonal().normalized()
            b = n.cross(t)
            p = mw @ v.co + n * 0.06 * S
            occ = 0.0
            for d in dirs:
                w = t * d.x + b * d.y + n * d.z
                hit = tree.ray_cast(p, w, reach * S)
                if hit[0] is not None:
                    occ += 1 - (hit[3] / (reach * S)) * 0.7
            vals.append(max(0.25, 1 - strength * occ / rays))
        # even out the sampling noise along the surface
        near = [[] for _ in vals]
        for e in me.edges:
            a, b = e.vertices
            near[a].append(b)
            near[b].append(a)
        for _ in range(soften):
            vals = [(vals[i] + sum(vals[j] for j in near[i]) / len(near[i])) / 2 if near[i] else vals[i] for i in range(len(vals))]
        attr = me.color_attributes.new('Color', 'FLOAT_COLOR', 'POINT')
        for i, c in enumerate(vals):
            attr.data[i].color = (c, c, c, 1)


def export(name, uv=False):
    os.makedirs(OUT, exist_ok=True)
    path = os.path.join(OUT, name + '.glb')
    bpy.ops.export_scene.gltf(filepath=path, export_format='GLB', export_apply=True, export_yup=True,
                              export_texcoords=uv, export_vertex_color='ACTIVE', export_all_vertex_colors=False,
                              export_active_vertex_color_when_no_material=True, export_animations=False,
                              export_skins=False, export_morph=False, export_extras=False)
    tris = 0
    for o in bpy.context.collection.objects:
        if o.type == 'MESH':
            o.data.calc_loop_triangles()
            tris += len(o.data.loop_triangles)
    quantize(path)
    if os.environ.get('STATS'):
        for o in bpy.context.collection.objects:
            if o.type == 'MESH':
                o.data.calc_loop_triangles()
                print('MODEL  part', o.name, len(o.data.loop_triangles))
    print('MODEL', name, 'triangles', tris, 'bytes', os.path.getsize(path))


def quantize(path):
    """Normals as bytes and colours as bytes (KHR_mesh_quantization): half the size, three reads it as is."""
    import json, struct
    data = open(path, 'rb').read()
    jl = struct.unpack_from('<I', data, 12)[0]
    g = json.loads(data[20:20 + jl])
    blob = data[20 + jl + 8:]
    fmt = {5126: 'f', 5123: 'H', 5121: 'B', 5125: 'I'}
    ncomp = {'SCALAR': 1, 'VEC2': 2, 'VEC3': 3, 'VEC4': 4}
    kinds = {}
    for m in g['meshes']:
        for p in m['primitives']:
            for k, a in p['attributes'].items():
                kinds[a] = k
    views, out = [], bytearray()
    for i, acc in enumerate(g['accessors']):
        v = g['bufferViews'][acc['bufferView']]
        n, c, t = acc['count'], ncomp[acc['type']], fmt[acc['componentType']]
        size = struct.calcsize(t) * c
        stride = v.get('byteStride', size)
        start = v.get('byteOffset', 0) + acc.get('byteOffset', 0)
        rows = [struct.unpack_from('<%d%s' % (c, t), blob, start + j * stride) for j in range(n)]
        view = {'buffer': 0, 'target': v.get('target', 34962)}
        kind = kinds.get(i)
        if kind == 'NORMAL':
            raw = b''.join(struct.pack('<3bx', *(max(-127, min(127, round(x * 127))) for x in r)) for r in rows)
            acc['componentType'], acc['normalized'] = 5120, True
            view['byteStride'] = 4
        elif kind and kind.startswith('COLOR'):
            top = {'f': 1.0, 'H': 65535.0, 'B': 255.0}[t]
            raw = b''.join(struct.pack('<4B', *(round(max(0.0, min(1.0, x / top)) * 255) for x in (list(r) + [top])[:4])) for r in rows)
            acc['componentType'], acc['type'], acc['normalized'] = 5121, 'VEC4', True
        elif kind is None and t == 'I' and max(r[0] for r in rows) < 65535:
            raw = struct.pack('<%dH' % n, *(r[0] for r in rows))
            acc['componentType'] = 5123
        else:
            raw = b''.join(struct.pack('<%d%s' % (c, t), *r) for r in rows)
        while len(out) % 4:
            out.append(0)
        view['byteOffset'], view['byteLength'] = len(out), len(raw)
        out += raw
        acc['bufferView'] = len(views)
        acc.pop('byteOffset', None)
        views.append(view)
    while len(out) % 4:
        out.append(0)
    g['bufferViews'] = views
    g['buffers'] = [{'byteLength': len(out)}]
    for key in ('extensionsUsed', 'extensionsRequired'):
        g[key] = sorted(set(g.get(key, [])) | {'KHR_mesh_quantization'})
    js = json.dumps(g, separators=(',', ':')).encode()
    js += b' ' * (-len(js) % 4)
    with open(path, 'wb') as fh:
        fh.write(struct.pack('<4sII', b'glTF', 2, 12 + 8 + len(js) + 8 + len(out)))
        fh.write(struct.pack('<I4s', len(js), b'JSON') + js)
        fh.write(struct.pack('<I4s', len(out), b'BIN\0') + out)


def render(prefix, views=None, size=(900, 650)):
    """Review pictures from several sides (studio light, dark grey backdrop)."""
    sc = bpy.context.scene
    bpy.context.view_layer.update()
    lo, hi = Vector((1e9,) * 3), Vector((-1e9,) * 3)
    for o in sc.collection.objects:
        if o.type == 'MESH':
            for c in o.bound_box:
                w = o.matrix_world @ Vector(c)
                lo = Vector(map(min, lo, w))
                hi = Vector(map(max, hi, w))
    mid = (lo + hi) / 2
    rad = max((hi - lo).x, (hi - lo).y, (hi - lo).z)
    cam = bpy.data.cameras.new('cam')
    cam.lens = 85
    co = bpy.data.objects.new('cam', cam)
    sc.collection.objects.link(co)
    sc.camera = co
    w = bpy.data.worlds.new('w')
    sc.world = w
    w.use_nodes = True
    bg = w.node_tree.nodes['Background']
    bg.inputs['Color'].default_value = (0.22, 0.23, 0.25, 1)
    bg.inputs['Strength'].default_value = 1.0
    for d, e, s in (((-1, -0.6, 1.5), 2.2, 40), ((1.4, 0.2, 0.7), 0.9, 25), ((0.2, 1.4, 0.8), 1.6, 15)):
        l = bpy.data.lights.new('s', 'SUN')
        l.energy = e
        l.angle = math.radians(s)
        lo_ = bpy.data.objects.new('s', l)
        sc.collection.objects.link(lo_)
        lo_.rotation_euler = Vector(d).to_track_quat('Z', 'Y').to_euler()
    sc.render.engine = 'BLENDER_EEVEE'
    sc.render.resolution_x, sc.render.resolution_y = size
    sc.view_settings.view_transform = 'AgX'
    try:
        sc.eevee.taa_render_samples = 24
        sc.eevee.use_raytracing = True
    except Exception:
        pass
    if os.environ.get('GLOSS'):
        # a mirror-like check: dents show as bent reflections
        for m in bpy.data.materials:
            b = m.node_tree.nodes.get('Principled BSDF')
            if b:
                b.inputs['Base Color'].default_value = (0.35, 0.36, 0.38, 1)
                b.inputs['Metallic'].default_value = 1.0
                b.inputs['Roughness'].default_value = 0.12
    views = views or {'top': (0, -0.001, 1), 'front': (0, -1, 0.12), 'side': (1, -0.05, 0.15), 'quarter': (-0.75, -0.9, 0.85)}
    for vn, d in views.items():
        d = Vector(d).normalized()
        dist = rad * 85 / 36 * 1.12
        co.location = mid + d * dist
        co.rotation_euler = d.to_track_quat('Z', 'Y').to_euler()
        sc.render.filepath = f'{prefix}-{vn}.png'
        bpy.ops.render.render(write_still=True)


def args():
    a = sys.argv[sys.argv.index('--') + 1:] if '--' in sys.argv else []
    return dict(x.split('=', 1) for x in a if '=' in x)
