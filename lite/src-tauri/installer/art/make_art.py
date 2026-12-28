# Draws the pictures of the Windows setup window at twice the design size (the setup scales them to the screen).
# Run: python make_art.py   (needs Pillow). Text is not drawn into the pictures, except the product name.
import os, random
from PIL import Image, ImageDraw, ImageFilter, ImageFont, ImageChops

OUT = os.path.dirname(os.path.abspath(__file__))
K = 2                      # output pixels per design pixel
S = 3                      # supersampling on top of that
PANEL = (12, 13, 20)       # must match OBSY_BG in ui.nsh

def u(v): return int(round(v * K * S))

def grad(size, c1, c2, diag=False):
    w, h = size
    g = Image.linear_gradient('L')
    if diag:
        g = ImageChops.add(g, g.rotate(90), 2)
    g = g.resize((w, h))
    return Image.composite(Image.new('RGBA', size, c2), Image.new('RGBA', size, c1), g)

def rmask(size, box, r):
    m = Image.new('L', size, 0)
    ImageDraw.Draw(m).rounded_rectangle(box, r, fill=255)
    return m

def glow(img, xy, r, color, alpha):
    l = Image.new('RGBA', img.size, color + (0,))
    a = Image.new('L', img.size, 0)
    ImageDraw.Draw(a).ellipse([xy[0]-r, xy[1]-r, xy[0]+r, xy[1]+r], fill=alpha)
    l.putalpha(a.filter(ImageFilter.GaussianBlur(r * 0.55)))
    img.alpha_composite(l)

def poly(img, pts, c1, c2, diag=True):
    xs, ys = [p[0] for p in pts], [p[1] for p in pts]
    bx, by = int(min(xs)), int(min(ys))
    w, h = int(max(xs)) - bx + 2, int(max(ys)) - by + 2
    m = Image.new('L', (w, h), 0)
    ImageDraw.Draw(m).polygon([(x - bx, y - by) for x, y in pts], fill=255)
    f = grad((w, h), c1, c2, diag)
    f.putalpha(ImageChops.multiply(f.getchannel('A'), m))
    img.alpha_composite(f, (bx, by))

def gem(img, cx, cy, w):
    P = lambda x, y: (cx + x * w, cy + y * w)
    l, r, tl, tr = P(-.5, -.12), P(.5, -.12), P(-.28, -.38), P(.28, -.38)
    tm, ml, mr, b = P(0, -.38), P(-.17, -.12), P(.17, -.12), P(0, .46)
    poly(img, [l, tl, ml], (120, 205, 255, 255), (80, 140, 240, 255))
    poly(img, [tl, tm, ml], (214, 240, 255, 255), (140, 190, 255, 255))
    poly(img, [tm, mr, ml], (190, 200, 255, 255), (138, 136, 252, 255))
    poly(img, [tm, tr, mr], (230, 214, 255, 255), (176, 140, 255, 255))
    poly(img, [tr, r, mr], (198, 140, 255, 255), (150, 92, 232, 255))
    poly(img, [l, ml, b], (84, 190, 240, 255), (30, 86, 170, 255))
    poly(img, [ml, P(0, -.12), b], (126, 170, 255, 255), (66, 72, 190, 255))
    poly(img, [P(0, -.12), mr, b], (150, 140, 255, 255), (76, 58, 180, 255))
    poly(img, [mr, r, b], (206, 122, 240, 255), (92, 48, 160, 255))
    d = ImageDraw.Draw(img)
    for a in ([l, tl, tr, r, b, l], [l, r], [tl, ml, b, mr, tr], [ml, tm, mr]):
        d.line(a, fill=(255, 255, 255, 120), width=u(.7), joint='curve')

def bubble(img, x, y, w):
    # the speech bubble of the Lite icon (lite/src-tauri/icon.svg)
    P = lambda a, b: (x + a * w, y + b * w)
    m = Image.new('L', img.size, 0)
    d = ImageDraw.Draw(m)
    d.rounded_rectangle([*P(0, 0), *P(1, .556)], int(.222 * w), fill=255)
    d.polygon([P(.27, .5), P(.27, .74), P(.32, .72), P(.54, .5)], fill=255)
    m = m.filter(ImageFilter.GaussianBlur(u(.8))).point(lambda v: max(0, min(255, (v - 110) * 8)))
    sh = Image.new('RGBA', img.size, (0, 0, 20, 0))
    sh.putalpha(m.filter(ImageFilter.GaussianBlur(u(5))).point(lambda v: v * 170 // 255))
    img.alpha_composite(sh, (0, u(3)))
    img.paste((238, 241, 255, 255), (0, 0), m)
    d = ImageDraw.Draw(img)
    for a in (.3, .5, .7):
        cx, cy = P(a, .278)
        d.ellipse([cx - .072 * w, cy - .072 * w, cx + .072 * w, cy + .072 * w], fill=(91, 73, 214, 255))

def hero():
    W, H = u(300), u(500)
    img = grad((W, H), (17, 19, 44, 255), (7, 8, 13, 255))
    glow(img, (u(40), u(90)), u(150), (64, 110, 255), 120)
    glow(img, (u(290), u(230)), u(140), (158, 72, 235), 125)
    glow(img, (u(60), u(430)), u(150), (190, 46, 120), 85)
    glow(img, (u(230), u(470)), u(110), (40, 150, 220), 60)
    random.seed(7)
    d = ImageDraw.Draw(img)
    for _ in range(70):
        x, y, r = random.randrange(W), random.randrange(int(H * .8)), random.choice([.5, .6, .8, 1.1])
        d.ellipse([x, y, x + u(r), y + u(r)], fill=(190, 205, 255, random.randrange(40, 150)))
    # liquid glass tile behind the gem
    box = [u(58), u(120), u(242), u(304)]
    m = rmask(img.size, box, u(46))
    sh = Image.new('RGBA', img.size, (0, 0, 0, 0))
    sh.paste((0, 0, 0, 150), (0, u(18)), m)
    img.alpha_composite(sh.filter(ImageFilter.GaussianBlur(u(20))))
    blurred = img.filter(ImageFilter.GaussianBlur(u(14)))
    tint = Image.new('RGBA', img.size, (255, 255, 255, 18))
    blurred.alpha_composite(tint)
    img.paste(blurred, (0, 0), m)
    # gloss on the upper half and a bright rim that fades downwards
    gl = Image.new('RGBA', img.size, (0, 0, 0, 0))
    gl.paste(grad((u(184), u(92)), (255, 255, 255, 46), (255, 255, 255, 0)), (box[0], box[1]))
    gl.putalpha(ImageChops.multiply(gl.getchannel('A'), m))
    img.alpha_composite(gl)
    rim = ImageChops.subtract(m, rmask(img.size, [box[0]+u(1.2), box[1]+u(1.2), box[2]-u(1.2), box[3]-u(1.2)], u(45)))
    fade = Image.new('L', img.size, 0)
    fade.paste(grad((u(184), u(184)), (215, 215, 215, 255), (60, 60, 60, 255)).convert('L'), (box[0], box[1]))
    edge = Image.new('RGBA', img.size, (210, 224, 255, 0))
    edge.putalpha(ImageChops.multiply(rim, fade))
    img.alpha_composite(edge)
    glow(img, (u(150), u(214)), u(62), (120, 130, 255), 150)
    gem(img, u(142), u(200), u(116))
    bubble(img, u(156), u(224), u(68))
    # the gem's light on the floor
    glow(img, (u(150), u(336)), u(34), (110, 120, 255), 70)
    d = ImageDraw.Draw(img)
    f = ImageFont.truetype(r'C:\Windows\Fonts\seguisb.ttf', u(30))
    t = 'Obsydyn Lite'
    d.text((u(150), u(384)), t, font=f, fill=(240, 242, 255, 255), anchor='mm')
    d.line([u(132), u(414), u(168), u(414)], fill=(150, 140, 255, 200), width=u(1.5))
    # soft seam to the panel on the right
    d.line([W - u(.8), 0, W - u(.8), H], fill=(120, 130, 190, 70), width=u(1))
    save(img.convert('RGB'), 'hero.png', (600, 1000))

def save(img, name, size):
    img.resize(size, Image.LANCZOS).save(os.path.join(OUT, name), optimize=True)

# A button picture: flat panel colour around a rounded body. The outer 6 design pixels are cut away by the
# setup (window region), the focus ring sits just inside them.
def button(name, w, h, c1, c2, rim, ring=False, lift=0, r=11):
    size = (u(w), u(h))
    img = Image.new('RGBA', size, PANEL + (255,))
    box = [u(8), u(8), u(w - 8), u(h - 8)]
    m = rmask(size, box, u(r))
    body = Image.new('RGBA', size, (0, 0, 0, 0))
    body.paste(grad((box[2] - box[0], box[3] - box[1]), c1, c2), (box[0], box[1]))
    body.putalpha(ImageChops.multiply(body.getchannel('A'), m))
    img.alpha_composite(body)
    if lift:
        l = Image.new('RGBA', size, (255, 255, 255, 0)); l.putalpha(m.point(lambda v: v * lift // 255))
        img.alpha_composite(l)
    o = Image.new('RGBA', size, (0, 0, 0, 0))
    ImageDraw.Draw(o).rounded_rectangle(box, u(r), outline=rim, width=u(1))
    img.alpha_composite(o)
    if ring:
        ImageDraw.Draw(img).rounded_rectangle([u(5.5), u(5.5), u(w - 5.5), u(h - 5.5)], u(r + 2.5), outline=(196, 206, 255, 255), width=u(1.6))
    save(img.convert('RGB'), name + '.png', (w * K, h * K))

def family(name, w, h, c1, c2, rim, r=11):
    button(name + '_n', w, h, c1, c2, rim, r=r)
    button(name + '_h', w, h, c1, c2, rim, lift=28, r=r)
    button(name + '_f', w, h, c1, c2, rim, ring=True, lift=14, r=r)

def cross(state, ring=False, back=None):
    w = h = 40
    img = Image.new('RGBA', (u(w), u(h)), PANEL + (255,))
    d = ImageDraw.Draw(img)
    if back: d.rounded_rectangle([u(7), u(7), u(33), u(33)], u(8), fill=back)
    for a in ([15, 15, 25, 25], [25, 15, 15, 25]):
        d.line([u(v) for v in a], fill=(225, 228, 245, 255), width=u(1.5))
    if ring: d.rounded_rectangle([u(6), u(6), u(34), u(34)], u(9), outline=(196, 206, 255, 255), width=u(1.6))
    save(img.convert('RGB'), 'close_' + state + '.png', (w * K, h * K))

def toggle(name, on, ring):
    w, h = 56, 36
    size = (u(w), u(h))
    img = Image.new('RGBA', size, PANEL + (255,))
    box = [u(8), u(8), u(48), u(28)]
    if on:
        body = Image.new('RGBA', size, (0, 0, 0, 0))
        body.paste(grad((u(40), u(20)), (132, 148, 255, 255), (108, 84, 224, 255)), (u(8), u(8)))
        body.putalpha(ImageChops.multiply(body.getchannel('A'), rmask(size, box, u(10))))
        img.alpha_composite(body)
    d = ImageDraw.Draw(img)
    if not on: d.rounded_rectangle(box, u(10), fill=(30, 32, 46, 255), outline=(120, 126, 160, 255), width=u(1))
    x = 38 if on else 18
    d.ellipse([u(x - 7), u(11), u(x + 7), u(25)], fill=(255, 255, 255, 255) if on else (190, 194, 214, 255))
    if on: d.line([u(34.5), u(18.2), u(37), u(20.6), u(41.5), u(15.6)], fill=(92, 80, 214, 255), width=u(1.6), joint='curve')
    if ring: d.rounded_rectangle([u(5.5), u(5.5), u(50.5), u(30.5)], u(12.5), outline=(196, 206, 255, 255), width=u(1.6))
    save(img.convert('RGB'), name + '.png', (w * K, h * K))

hero()
family('primary', 196, 56, (128, 144, 255, 255), (96, 76, 216, 255), (190, 196, 255, 150))
family('danger', 196, 56, (214, 76, 116, 255), (156, 44, 92, 255), (255, 180, 205, 140))
family('secondary', 140, 56, (34, 37, 54, 255), (25, 27, 40, 255), (140, 148, 190, 120))
family('small', 108, 48, (34, 37, 54, 255), (25, 27, 40, 255), (140, 148, 190, 120), r=9)
family('lang', 56, 44, (22, 23, 34, 255), (18, 19, 29, 255), (100, 106, 140, 110), r=8)
family('langon', 56, 44, (74, 72, 140, 255), (52, 48, 108, 255), (170, 174, 255, 200), r=8)
cross('n'); cross('h', back=(190, 58, 84, 255)); cross('f', ring=True)
toggle('tog_off', False, False); toggle('tog_offf', False, True)
toggle('tog_on', True, False); toggle('tog_onf', True, True)
print('ok', len([f for f in os.listdir(OUT) if f.endswith('.png')]), 'pictures')
