"""A full-size keyboard, German ISO layout. Key objects are named Key_<event.code>; the legends are
drawn by the app, so that they follow the player's layout."""
import os, sys, math
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import bpy
from mathutils import Vector
from lib import *

U = 19.05


def rows():
    """(code, x in key units, row, width, height)"""
    out = []

    def run(row, x, keys):
        for k in keys:
            if isinstance(k, (int, float)):
                x += k
                continue
            code, w = k if isinstance(k, tuple) else (k, 1)
            out.append((code, x, row, w, 1))
            x += w

    run(0, 0, ['Escape', 1, 'F1', 'F2', 'F3', 'F4', .5, 'F5', 'F6', 'F7', 'F8', .5, 'F9', 'F10', 'F11', 'F12', .25, 'PrintScreen', 'ScrollLock', 'Pause'])
    y = 1.25
    run(y, 0, ['Backquote'] + [f'Digit{i}' for i in (1, 2, 3, 4, 5, 6, 7, 8, 9, 0)] + ['Minus', 'Equal', ('Backspace', 2), .25, 'Insert', 'Home', 'PageUp', .25,
               'NumLock', 'NumpadDivide', 'NumpadMultiply', 'NumpadSubtract'])
    run(y + 1, 0, [('Tab', 1.5)] + [f'Key{c}' for c in 'QWERTYUIOP'] + ['BracketLeft', 'BracketRight', 1.5, .25, 'Delete', 'End', 'PageDown', .25, 'Numpad7', 'Numpad8', 'Numpad9'])
    run(y + 2, 0, [('CapsLock', 1.75)] + [f'Key{c}' for c in 'ASDFGHJKL'] + ['Semicolon', 'Quote', 'Backslash', 1.25, .25, 3, .25, 'Numpad4', 'Numpad5', 'Numpad6'])
    run(y + 3, 0, [('ShiftLeft', 1.25), 'IntlBackslash'] + [f'Key{c}' for c in 'ZXCVBNM'] + ['Comma', 'Period', 'Slash', ('ShiftRight', 2.75), .25, 1, 'ArrowUp', 1, .25,
               'Numpad1', 'Numpad2', 'Numpad3'])
    run(y + 4, 0, [('ControlLeft', 1.25), ('MetaLeft', 1.25), ('AltLeft', 1.25), ('Space', 6.25), ('AltRight', 1.25), ('MetaRight', 1.25), ('ContextMenu', 1.25), ('ControlRight', 1.25),
                   .25, 'ArrowLeft', 'ArrowDown', 'ArrowRight', .25, ('Numpad0', 2), 'NumpadDecimal'])
    out.append(('NumpadAdd', 21.5, y + 1, 1, 2))
    out.append(('NumpadEnter', 21.5, y + 3, 1, 2))
    return out


def cap_mesh(name, loop_bottom, loop_top, h, material):
    """A key cap: from the foot to the smaller top, with a rounded shoulder and a shallow dish."""
    n = len(loop_bottom)
    levels = [(0.0, 0.0), (0.1, 0.45), (0.55, 0.82), (0.88, 0.955), (1.0, 0.995), (1.12, 1.0)]
    verts = []
    cx = sum(p[0] for p in loop_top) / n
    cy = sum(p[1] for p in loop_top) / n
    for t, hh in levels:
        for i in range(n):
            a, b = Vector(loop_bottom[i]), Vector(loop_top[i])
            p = a.lerp(b, min(t, 1.0))
            if t > 1.0:
                p = p.lerp(Vector((cx, cy)), t - 1.0)
            verts.append((p.x, p.y, h * hh))
    faces = []
    for r in range(len(levels) - 1):
        for i in range(n):
            j = (i + 1) % n
            faces.append((r * n + i, r * n + j, (r + 1) * n + j, (r + 1) * n + i))
    c = len(verts)
    verts.append((cx, cy, h - 0.45))
    last = (len(levels) - 1) * n
    for i in range(n):
        faces.append((last + i, last + (i + 1) % n, c))
    o = obj(name, verts, faces, material)
    recalc(o)
    return sharp(o, 55)


def build():
    reset()
    case = mat('case', (0.036, 0.039, 0.046), 0.34, metal=0.7)
    deck = mat('deck', (0.006, 0.007, 0.009), 0.65)
    capm = mat('cap', (0.021, 0.022, 0.027), 0.55)
    capx = mat('capx', (0.050, 0.053, 0.063), 0.55)
    led = mat('led', (0.4, 0.4, 0.4), 0.3, emit=(0.8, 0.88, 1.0), strength=1.4)
    keys = rows()
    W = 22.5 * U
    D = 6.25 * U
    ox, oy = -W / 2, D / 2
    slab('Case', rrect(0, 0, W + 20, D + 18, 9, 8), 0.0, 14.0, case, bevel=3.0, bseg=4)
    slab('Deck', rrect(0, 0, W + 5, D + 4, 4, 5), 13.2, 1.0, deck, bevel=0.35, bseg=2)
    meshes = {}
    plain = lambda code: code.startswith(('Key', 'Digit', 'Numpad', 'Space', 'Minus', 'Equal', 'Bracket', 'Semi', 'Quote', 'Backs', 'IntlB', 'Comma', 'Period', 'Slash', 'Backq')) and code not in ('Backspace', 'NumpadEnter', 'NumLock')
    for code, x, row, w, h in keys:
        wx, wy = w * U - 1.1, h * U - 1.1
        cx = ox + (x + w / 2) * U
        cy = oy - (row + h / 2) * U
        m = capm if plain(code) else capx
        k = (round(w, 2), round(h, 2), m.name)
        name = 'Key_' + code
        if k not in meshes:
            o = cap_mesh(name, rrect(0, 0, wx, wy, 1.8, 3), rrect(0, 0.9, wx - 4.4, wy - 4.2, 2.6, 3), 8.6, m)
            meshes[k] = o.data
        else:
            o = bpy.data.objects.new(name, meshes[k])
            bpy.context.collection.objects.link(o)
        o.location = Vector((cx, cy, 14.4)) * S
    # the ISO enter key: two rows high, the upper part wider
    x0, y0 = ox + 13.5 * U, oy - 2.25 * U
    def ell(inset, lift):
        a, b = x0 + 0.55 + inset, x0 + 1.5 * U - 0.55 - inset
        c = x0 + 0.25 * U + 0.55 + inset
        top, mid, low = y0 - 0.55 - inset + lift, y0 - U + 0.55 + inset + lift, y0 - 2 * U + 0.55 + inset + lift
        return [(a, top), (a, mid), (c, mid), (c, low), (b, low), (b, top)]
    def round_(pts, r):
        out = []
        for i, p in enumerate(pts):
            p, a, b = Vector(p), Vector(pts[i - 1]), Vector(pts[(i + 1) % len(pts)])
            s, e = p + (a - p).normalized() * r, p + (b - p).normalized() * r
            out += [tuple(s * (1 - t) ** 2 + p * 2 * t * (1 - t) + e * t * t) for t in (0, .33, .66, 1)]
        return out
    cx, cy = x0 + 0.85 * U, y0 - 0.75 * U
    lb = [(x - cx, y - cy) for x, y in round_(ell(0, 0), 1.8)]
    lt = [(x - cx, y - cy) for x, y in round_(ell(2.2, 0.9), 2.2)]
    o = cap_mesh('Key_Enter', lb, lt, 8.6, capx)
    o.location = Vector((cx, cy, 14.4)) * S
    for i in range(3):
        slab(f'Led{i}', rrect(ox + (19.0 + i) * U + 8, oy - 0.5 * U, 4.5, 1.6, 0.7), 14.0, 0.5, led if i == 0 else capx, bevel=0.2, bseg=1)
    bake_ao(rays=40, reach=6.0, strength=0.55, soften=1)


if __name__ == '__main__':
    a = args()
    build()
    export('keyboard')
    if 'render' in a:
        render(a['render'], views={'top': (0, -0.001, 1), 'quarter': (-0.5, -0.8, 0.75), 'front': (0, -1, 0.35), 'side': (1, -0.2, 0.35)}, size=(1200, 640))
