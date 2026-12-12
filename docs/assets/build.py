"""Draws the pictures of the README and the wiki: the hero, one banner per wiki page, the feature
icons (the app's own icons) and a strip of profile pictures. Run from anywhere: `python docs/assets/build.py`.
Needs Google Chrome (headless renders the HTML) and Pillow. Uses the app's Inter font and screenshots
from promo/assets/shots, which show Obsydyn's own sample games."""
import json, pathlib, re, subprocess, shutil, tempfile, random
from PIL import Image

HERE = pathlib.Path(__file__).resolve().parent
ROOT = HERE.parents[1]
SHOTS = ROOT / 'promo' / 'assets' / 'shots'
FONT = ROOT / 'app' / 'node_modules' / '@fontsource-variable' / 'inter' / 'files' / 'inter-latin-wght-normal.woff2'
CHROME = next(p for p in [r'C:\Program Files\Google\Chrome\Application\chrome.exe', '/usr/bin/google-chrome', '/usr/bin/chromium'] if pathlib.Path(p).exists())

ICONS = dict(re.findall(r"^  (\w+): '(.*)',?$", (ROOT / 'app/src/lib/icons.ts').read_text(encoding='utf-8'), re.M))

# the gem from Logo.svelte
FACETS = [('10,40 30,22 38,40', '#6f8dff', '#2b3fa8'), ('30,22 50,40 38,40', '#b4c6ff', '#4e6dff'), ('30,22 70,22 50,40', '#eef2ff', '#9fb3ff'),
          ('70,22 62,40 50,40', '#d9b8ff', '#7d54e8'), ('70,22 90,40 62,40', '#c18bff', '#5a2fc2'),
          ('10,40 34,40 50,86', '#28b6ea', '#16358f'), ('34,40 50,40 50,86', '#7ad8ff', '#3b6cf0'), ('50,40 66,40 50,86', '#9d8cff', '#4a35c9'), ('66,40 90,40 50,86', '#e08cff', '#7a2ec0')]
def gem(size):
    d = ''.join(f'<linearGradient id="g{i}" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="{a}"/><stop offset="1" stop-color="{b}"/></linearGradient>' for i, (_, a, b) in enumerate(FACETS))
    p = ''.join(f'<polygon points="{pts}" fill="url(#g{i})"/>' for i, (pts, _, _) in enumerate(FACETS))
    return (f'<svg width="{size}" height="{size}" viewBox="0 0 100 100" style="overflow:visible;filter:drop-shadow(0 0 28px rgba(140,160,255,.6)) drop-shadow(0 10px 24px rgba(0,0,0,.5))"><defs>{d}</defs>{p}'
            '<path d="M30 22H70L90 40L50 86L10 40Z M10 40H90 M30 22L38 40L50 40L62 40L70 22 M30 22L50 40L70 22 M34 40L50 86L66 40 M50 40V86" fill="none" stroke="rgba(255,255,255,.55)" stroke-width="1.1" stroke-linejoin="round"/></svg>')

def icon(name, size, color='#fff', sw=1.6):
    return f'<svg width="{size}" height="{size}" viewBox="0 0 24 24" fill="none" stroke="{color}" stroke-width="{sw}" stroke-linecap="round" stroke-linejoin="round">{ICONS[name]}</svg>'

BASE = f'''<style>
@font-face {{ font-family: Inter; src: url('{FONT.as_uri()}'); font-weight: 100 900; }}
* {{ margin: 0; box-sizing: border-box; }}
body {{ font-family: Inter, 'Segoe UI', sans-serif; color: #fff; background: #05060d; overflow: hidden; -webkit-font-smoothing: antialiased; }}
.sky {{ position: absolute; inset: 0; background:
  radial-gradient(40% 70% at 12% 30%, rgba(78,109,255,.45), transparent 70%),
  radial-gradient(35% 60% at 55% 0%, rgba(125,84,232,.42), transparent 70%),
  radial-gradient(40% 60% at 95% 85%, rgba(40,182,234,.30), transparent 70%),
  radial-gradient(60% 80% at 40% 110%, rgba(224,140,255,.20), transparent 70%), #05060d; }}
.grid {{ position: absolute; left: -20%; right: -20%; bottom: -30%; height: 70%; transform: perspective(600px) rotateX(62deg);
  background-image: linear-gradient(rgba(160,180,255,.13) 1px, transparent 1px), linear-gradient(90deg, rgba(160,180,255,.13) 1px, transparent 1px);
  background-size: 70px 70px; -webkit-mask-image: linear-gradient(to top, #000 10%, transparent 85%); }}
.stars i {{ position: absolute; width: 2px; height: 2px; border-radius: 50%; background: #fff; }}
.chip {{ display: inline-flex; align-items: center; gap: 10px; height: 44px; padding: 0 20px; border-radius: 22px; font-size: 19px; font-weight: 600;
  background: rgba(255,255,255,.07); border: 1px solid rgba(255,255,255,.14); color: rgba(255,255,255,.85); }}
.eyebrow {{ font-size: 17px; font-weight: 750; letter-spacing: .22em; text-transform: uppercase; color: #b4c6ff; }}
</style>'''

def stars(n, w, h, seed):
    r = random.Random(seed)
    return '<div class="stars">' + ''.join(f'<i style="left:{r.random()*w:.0f}px;top:{r.random()*h*.7:.0f}px;opacity:{r.uniform(.15,.7):.2f}"></i>' for _ in range(n)) + '</div>'

def shoot(html, out, w, h, jpg=True):
    tmp = pathlib.Path(tempfile.mkdtemp())
    page = tmp / 'p.html'
    page.write_text(f'<!doctype html><html><head><meta charset="utf-8">{BASE}</head><body style="width:{w}px;height:{h}px;position:relative">{html}</body></html>', encoding='utf-8')
    png = tmp / 'p.png'
    subprocess.run([CHROME, '--headless=new', '--disable-gpu', '--hide-scrollbars', '--force-device-scale-factor=1', '--allow-file-access-from-files',
                    '--virtual-time-budget=4000', f'--window-size={w},{h}', f'--screenshot={png}', page.as_uri()], check=True, capture_output=True)
    im = Image.open(png).convert('RGB').crop((0, 0, w, h))
    out.parent.mkdir(parents=True, exist_ok=True)
    if jpg: im.save(out, quality=90, optimize=True, progressive=True)
    else: im.save(out, optimize=True)
    shutil.rmtree(tmp, ignore_errors=True)
    print('drew', out.relative_to(ROOT))

def hero():
    w, h = 1800, 760
    shot = lambda n: (SHOTS / n).as_uri()
    html = f'''<div class="sky"></div><div class="grid"></div>{stars(90, w, h, 1)}
<div style="position:absolute;left:110px;top:150px;width:760px">
  {gem(118)}
  <div style="font-size:124px;font-weight:820;letter-spacing:-.035em;line-height:1;margin-top:34px;background:linear-gradient(180deg,#fff 30%,#c9d3ff);-webkit-background-clip:text;color:transparent">Obsydyn</div>
  <div style="font-size:36px;font-weight:560;line-height:1.3;margin-top:22px;color:rgba(255,255,255,.82)">Every game on your PC.<br>One console screen.</div>
  <div style="display:flex;gap:12px;margin-top:40px;flex-wrap:wrap">
    <span class="chip">{icon('pad', 22, '#b4c6ff')}Controller first</span><span class="chip">{icon('desktop', 22, '#b4c6ff')}Windows and Bazzite</span><span class="chip">{icon('heart', 22, '#b4c6ff')}Free</span>
  </div>
</div>
<div style="position:absolute;left:880px;top:90px;width:1180px;height:664px;transform:perspective(2200px) rotateY(-16deg) rotateX(4deg);transform-origin:left center">
  <img src="{shot('library.png')}" style="position:absolute;left:150px;top:-40px;width:1000px;border-radius:26px;opacity:.55;box-shadow:0 40px 90px rgba(0,0,0,.6)">
  <img src="{shot('home.png')}" style="position:absolute;left:0;top:60px;width:1040px;border-radius:26px;border:1px solid rgba(255,255,255,.18);box-shadow:0 60px 120px rgba(0,0,0,.7),0 0 80px rgba(110,130,255,.25)">
</div>
<div style="position:absolute;inset:auto 0 0 0;height:120px;background:linear-gradient(transparent,#05060d)"></div>'''
    shoot(html, HERE / 'hero.jpg', w, h)

def banner(slug, title, sub, ic, seed):
    w, h = 1800, 380
    html = f'''<div class="sky" style="filter:hue-rotate({(seed * 23) % 60 - 30}deg)"></div><div class="grid" style="height:110%"></div>{stars(50, w, h, seed)}
<div style="position:absolute;left:110px;top:0;bottom:0;display:flex;align-items:center;gap:46px">
  <div style="width:150px;height:150px;border-radius:44px;display:grid;place-items:center;background:linear-gradient(150deg,rgba(255,255,255,.18),rgba(255,255,255,.04));border:1px solid rgba(255,255,255,.2);box-shadow:0 24px 60px rgba(0,0,0,.45),0 0 80px rgba(120,140,255,.35)">{icon(ic, 74)}</div>
  <div><div class="eyebrow">Obsydyn wiki</div><div style="font-size:84px;font-weight:800;letter-spacing:-.03em;line-height:1.05;margin-top:12px">{title}</div><div style="font-size:30px;color:rgba(255,255,255,.72);margin-top:12px">{sub}</div></div>
</div>
<div style="position:absolute;right:110px;top:50%;transform:translateY(-50%);opacity:.9">{gem(120)}</div>'''
    shoot(html, HERE / 'wiki' / f'{slug}.jpg', w, h)

def tiles():
    # one small drawn tile per feature, SVG so it stays sharp; the colours follow the gem
    pairs = [('#4e6dff', '#7ad8ff'), ('#7d54e8', '#d9b8ff'), ('#2b8fd6', '#7ad8ff'), ('#a347d1', '#e08cff'), ('#3b6cf0', '#b4c6ff'), ('#5a2fc2', '#c18bff')]
    names = ['library', 'play', 'trophy', 'pad', 'users', 'image', 'download', 'gauge', 'film', 'camera', 'globe', 'note', 'gear', 'shield', 'wrench', 'book', 'monitor', 'bolt', 'search', 'heart']
    for i, n in enumerate(names):
        a, b = pairs[i % len(pairs)]
        svg = (f'<svg xmlns="http://www.w3.org/2000/svg" width="64" height="64" viewBox="0 0 64 64"><defs><linearGradient id="t" x1="0" y1="0" x2="1" y2="1">'
               f'<stop offset="0" stop-color="{b}"/><stop offset="1" stop-color="{a}"/></linearGradient></defs><rect width="64" height="64" rx="18" fill="url(#t)"/>'
               f'<rect x=".5" y=".5" width="63" height="63" rx="17.5" fill="none" stroke="#fff" stroke-opacity=".35"/>'
               f'<g transform="translate(16 16) scale(1.333)" fill="none" stroke="#fff" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">{ICONS[n]}</g></svg>')
        (HERE / 'icons').mkdir(exist_ok=True)
        (HERE / 'icons' / f'{n}.svg').write_text(svg, encoding='utf-8')
    print('drew', len(names), 'icons')

def avatars():
    w, h = 1800, 300
    pick = [f'a{n:03d}' for n in (1, 17, 31, 46, 61, 76, 91, 106, 5, 20, 40, 52, 66, 84, 96, 108, 13, 27, 44, 57, 70, 89, 101, 119)]
    av = ROOT / 'app' / 'public' / 'avatars'
    row = lambda ids, dy: ''.join(f'<img src="{(av / (i + ".svg")).as_uri()}" style="width:108px;height:108px;border-radius:50%;box-shadow:0 14px 30px rgba(0,0,0,.5);border:2px solid rgba(255,255,255,.16);transform:translateY({dy if k % 2 else 0}px)">' for k, i in enumerate(ids))
    html = f'''<div class="sky"></div>{stars(40, w, h, 7)}
<div style="position:absolute;inset:0;display:flex;flex-direction:column;justify-content:center;gap:22px;align-items:center">
  <div style="display:flex;gap:22px;margin-right:110px">{row(pick[:12], 10)}</div><div style="display:flex;gap:22px;margin-left:110px">{row(pick[12:], -10)}</div>
</div>'''
    shoot(html, HERE / 'avatars.jpg', w, h)

def gallery():
    # the screenshots, framed, so the README's pictures look like one set
    for n in ['home', 'library', 'hub', 'control', 'who', 'settings', 'family', 'pcsetup']:
        w, h = 1600, 920
        html = f'''<div class="sky"></div><img src="{(SHOTS / (n + '.png')).as_uri()}" style="position:absolute;left:48px;top:44px;width:1504px;border-radius:24px;border:1px solid rgba(255,255,255,.16);box-shadow:0 40px 80px rgba(0,0,0,.6)">'''
        shoot(html, HERE / 'shots' / f'{n}.jpg', w, h)

PAGES = json.loads((HERE / 'pages.json').read_text(encoding='utf-8'))

if __name__ == '__main__':
    hero(); tiles(); avatars(); gallery()
    for i, p in enumerate(PAGES): banner(p['slug'], p['title'], p['sub'], p['icon'], i + 2)
