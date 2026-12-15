/* Draws the "every launcher, one row" diagram. Horizontal on wide screens, vertical on phones,
   so the labels stay readable. Names are plain text; no store logos are used.
   The tiles on the right are cut from real Home screenshots (assets/tile-*.webp). */
(function () {
  var svg = document.getElementById('dia-find-svg');
  if (!svg) return;
  var NS = 'http://www.w3.org/2000/svg';
  var BAG = 'M3.5 5.5h9l-.8 8H4.3zM6 5.5V5a2 2 0 0 1 4 0v.5';
  var ICON = {
    bag: BAG,
    pad: 'M5 5h6a3 3 0 0 1 2.9 3.7l-.6 2.6a1.8 1.8 0 0 1-3.1.6L9.5 10.5h-3l-.7 1.4a1.8 1.8 0 0 1-3.1-.6l-.6-2.6A3 3 0 0 1 5 5zM5.5 7v2M4.5 8h2',
    cube: 'M8 2l5 2.8v6.4L8 14l-5-2.8V4.8zM3 4.8l5 2.8 5-2.8M8 7.6V14',
    chip: 'M4.5 4h7a.5.5 0 0 1 .5.5v7a.5.5 0 0 1-.5.5h-7a.5.5 0 0 1-.5-.5v-7a.5.5 0 0 1 .5-.5zM6.5 2v2M9.5 2v2M6.5 12v2M9.5 12v2M2 6.5h2M2 9.5h2M12 6.5h2M12 9.5h2',
    term: 'M3.5 3h9A1.5 1.5 0 0 1 14 4.500v7a1.5 1.5 0 0 1-1.5 1.500h-9A1.5 1.5 0 0 1 2 11.500v-7A1.5 1.5 0 0 1 3.5 3zM5 7l2 1.500L5 10M8.5 10.500H11',
    win: 'M3.5 3h9A1.5 1.5 0 0 1 14 4.500v7a1.5 1.5 0 0 1-1.5 1.500h-9A1.5 1.5 0 0 1 2 11.500v-7A1.5 1.5 0 0 1 3.5 3zM2 6.200h12M8 7.800v3.400M6.3 9.500h3.4'
  };
  var SRC = [['Steam', 'bag'], ['Epic Games', 'bag'], ['GOG', 'bag'], ['Ubisoft Connect', 'bag'], ['Xbox', 'pad'], ['Amazon Games', 'bag'],
    ['Heroic and Legendary', 'bag'], ['Prism (Minecraft)', 'cube'], ['Emulators', 'chip'], ['Linux app menu', 'term'], ['Your own programs', 'win']];
  var TILES = ['tabs', 'drone', 'bloons', 'forza', 'trail'], FOCUS = 3;
  function el(n, a, p) { var e = document.createElementNS(NS, n); for (var k in a) e.setAttribute(k, a[k]); if (p) p.appendChild(e); return e; }
  function txt(p, x, y, s, a) { var t = el('text', Object.assign({ x: x, y: y }, a || {}), p); t.textContent = s; return t; }
  var uid = 0;
  function tile(g, x, y, w, name, focus, i) {
    var id = 'gt' + (uid++), r = Math.round(w * 0.24);
    var cp = el('clipPath', { id: id }, g); el('rect', { x: x, y: y, width: w, height: w, rx: r }, cp);
    var t = el('g', { 'class': 'tile' + (focus ? ' focus' : ''), style: '--w:' + (13 + i) }, g);
    if (focus) {
      el('rect', { 'class': 'halo', x: x - 9, y: y - 9, width: w + 18, height: w + 18, rx: r + 9 }, t);
    }
    el('rect', { x: x, y: y, width: w, height: w, rx: r, fill: '#10132a' }, t);
    el('image', { href: 'assets/tile-' + name + '.webp', x: x, y: y, width: w, height: w, preserveAspectRatio: 'xMidYMid slice', 'clip-path': 'url(#' + id + ')' }, t);
    el('rect', { x: x + .5, y: y + .5, width: w - 1, height: w - 1, rx: r, fill: 'none', stroke: 'rgba(255,255,255,.14)' }, t);
    if (focus) el('rect', { 'class': 'ring', x: x - 4, y: y - 4, width: w + 8, height: w + 8, rx: r + 4 }, t);
  }
  function pill(g, x, y, w, s, i, fs) {
    var n = el('g', { 'class': 'n pill', style: '--w:' + i }, g);
    el('rect', { x: x, y: y, width: w, height: 30, rx: 15 }, n);
    var ic = el('g', { 'class': 'pi', transform: 'translate(' + (x + 12) + ' ' + (y + 7) + ')' }, n);
    el('path', { d: ICON[s[1]] }, ic);
    txt(n, x + 36, y + 20, s[0], { 'font-size': fs, 'font-weight': 540 });
  }
  function wire(g, d, i, cls) {
    el('path', { 'class': 'wire', pathLength: 1, d: d, style: '--w:' + i }, g);
    el('path', { 'class': 'pulse ' + (cls || 'pl'), pathLength: 1, d: d, style: '--w:' + i }, g);
  }
  function scan(g, cx, cy, r) {
    var h = el('g', { 'class': 'n scan', style: '--w:11' }, g);
    el('circle', { 'class': 'sring', cx: cx, cy: cy, r: r }, h);
    el('circle', { 'class': 'sbody', cx: cx, cy: cy, r: r }, h);
    el('circle', { cx: cx, cy: cy, r: r * .5, fill: 'none', stroke: 'rgba(138,164,255,.55)', 'stroke-width': 1.2 }, h);
    el('circle', { cx: cx, cy: cy, r: 6.5, fill: '#8aa4ff' }, h);
  }
  function panel(g, x, y, w, h) {
    var p = el('g', { 'class': 'n panel', style: '--w:12' }, g);
    el('rect', { x: x, y: y, width: w, height: h, rx: 26 }, p);
  }
  function draw(vertical) {
    while (svg.childNodes.length > 2) svg.removeChild(svg.lastChild);
    var g = el('g', {}, svg), i, x, ts, fs;
    if (!vertical) {
      svg.setAttribute('viewBox', '0 0 960 410');
      for (i = 0; i < SRC.length; i++) wire(g, 'M214 ' + (21 + i * 37) + 'C300 ' + (21 + i * 37) + ' 300 ' + (205 + (i - 5) * 3.5) + ' 387 ' + (205 + (i - 5) * 3.5), i);
      for (i = 0; i < SRC.length; i++) pill(g, 0, 6 + i * 37, 214, SRC[i], i, 15);
      wire(g, 'M446 205H536', 12, 'pr');
      scan(g, 416, 205, 30);
      txt(g, 416, 262, 'Scan', { 'text-anchor': 'middle', 'font-size': 14, 'font-weight': 600, 'class': 'dim', 'letter-spacing': '.06em' });
      panel(g, 536, 105, 424, 200);
      txt(g, 560, 140, 'HOME', { 'font-size': 12, 'font-weight': 700, 'class': 'dim', 'letter-spacing': '.14em' });
      x = 556; ts = 62;
      for (i = 0; i < TILES.length; i++) {
        var f = i === FOCUS, w = f ? 84 : ts;
        tile(g, x, 205 - w / 2 + 2, w, TILES[i], f, i); x += w + 11;
      }
      txt(g, 560, 284, 'One row. Press A to play.', { 'font-size': 15, 'class': 'dim' });
    } else {
      svg.setAttribute('viewBox', '0 0 420 580');
      for (i = 0; i < SRC.length; i++) { var cx = i === 10 ? 210 : (i % 2) ? 320 : 100, cy = ((i / 2) | 0) * 38; wire(g, 'M' + cx + ' ' + (cy + 15) + 'C' + cx + ' ' + (cy + 130) + ' ' + (170 + i * 8) + ' ' + (cy + 100) + ' ' + (170 + i * 8) + ' 290', i); }
      for (i = 0; i < SRC.length; i++) pill(g, i === 10 ? 108 : (i % 2) ? 216 : 0, ((i / 2) | 0) * 38, 204, SRC[i], i, 13.5);
      scan(g, 210, 316, 24);
      wire(g, 'M210 340V366', 12, 'pr');
      panel(g, 0, 366, 420, 200);
      txt(g, 22, 400, 'HOME', { 'font-size': 11, 'font-weight': 700, 'class': 'dim', 'letter-spacing': '.14em' });
      x = 22; ts = 58;
      for (i = 0; i < TILES.length; i++) {
        var f2 = i === FOCUS, w2 = f2 ? 78 : ts;
        tile(g, x, 463 - w2 / 2, w2, TILES[i], f2, i); x += w2 + 12;
      }
      txt(g, 22, 542, 'One row. Press A to play.', { 'font-size': 14, 'class': 'dim' });
    }
  }
  var mq = window.matchMedia('(max-width:720px)');
  draw(mq.matches);
  var fn = function () { draw(mq.matches); };
  if (mq.addEventListener) mq.addEventListener('change', fn);
})();
