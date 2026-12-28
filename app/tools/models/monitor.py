"""A thin monitor on a slim stand. The app paints the object `Screen`."""
import os, sys, math
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import bpy
from mathutils import Vector
from lib import *


def upright(o, y=0.0, z=0.0):
    """A flat part drawn in the x/y plane, stood up to face the viewer (-y)."""
    o.rotation_euler = (math.pi / 2, 0, 0)
    o.location = Vector((0, y, z)) * S
    return o


def build():
    reset()
    frame = mat('frame', (0.012, 0.013, 0.016), 0.22, coat=0.4)
    alu = mat('alu', (0.36, 0.38, 0.42), 0.32, metal=0.95)
    screen = mat('screen', (0.003, 0.004, 0.006), 0.1)
    W, H = 320.0, 186.0
    upright(slab('Frame', rrect(0, 0, W, H, 6, 6), 0.0, 9.0, frame, bevel=1.4, bseg=3), y=4.5)
    upright(slab('Back', rrect(0, -8, W * 0.55, H * 0.55, 20, 8), 0.0, 9.0, frame, bevel=6.0, bseg=4), y=13.0)
    w, h = W - 9, H - 9
    o = obj('Screen', [(-w / 2, -4.75, -h / 2), (w / 2, -4.75, -h / 2), (w / 2, -4.75, h / 2), (-w / 2, -4.75, h / 2)], [(0, 1, 2, 3)], screen, smooth=False)
    uv = o.data.uv_layers.new()
    for i, c in enumerate(((0, 0), (1, 0), (1, 1), (0, 1))):
        uv.data[i].uv = c
    neck = slab('Neck', rrect(0, 0, 34, 98, 10, 8), 0.0, 7.0, alu, bevel=1.5, bseg=3)
    upright(neck, y=22.0, z=-H / 2 - 4)
    foot = slab('Foot', rrect(0, 8, 130, 74, 30, 12), 0.0, 5.0, alu, bevel=2.0, bseg=4)
    foot.location = Vector((0, 0, -H / 2 - 55)) * S


if __name__ == '__main__':
    a = args()
    build()
    export('monitor', uv=True)
    if 'render' in a:
        render(a['render'], views={'front': (0, -1, 0.1), 'quarter': (-0.8, -1, 0.35)}, size=(800, 600))
