/* Draws the "every launcher, one row" diagram. Horizontal on wide screens, vertical on phones,
   so the labels stay readable. Names are plain text; no store logos are used. */
(function () {
  var svg = document.getElementById('dia-find-svg');
  if (!svg) return;
  var NS = 'http://www.w3.org/2000/svg';
  var SRC = ['Steam', 'Epic Games', 'GOG', 'Ubisoft Connect', 'Xbox', 'Amazon Games', 'Heroic and Legendary', 'Prism (Minecraft)', 'Emulators', 'Linux app menu', 'Your own programs'];
  var ART = [
    ['#2b1d57', '#8a5cf0', 'circle'], ['#0b3a45', '#2fd0c0', 'tri'], ['#4a2a0c', '#f0a040', 'sun'],
    ['#10244f', '#6a8cff', 'wave'], ['#16301c', '#7bd36a', 'sq'], ['#4a1236', '#ff6fa8', 'circle']
  ];
  function el(n, a, p) { var e = document.createElementNS(NS, n); for (var k in a) e.setAttribute(k, a[k]); if (p) p.appendChild(e); return e; }
  function txt(p, x, y, s, a) { var t = el('text', Object.assign({ x: x, y: y }, a || {}), p); t.textContent = s; return t; }
  function tile(g, x, y, w, i, focus) {
    var c = ART[i % ART.length], id = 'ga' + i + (focus ? 'f' : '');
    var defs = el('defs', {}, g), lg = el('linearGradient', { id: id, x1: 0, y1: 0, x2: 0, y2: 1 }, defs);
    el('stop', { offset: 0, 'stop-color': c[0] }, lg); el('stop', { offset: 1, 'stop-color': c[1] }, lg);
    var t = el('g', { 'class': 'tile', style: '--w:' + (13 + i) }, g);
    el('rect', { x: x, y: y, width: w, height: w, rx: w * 0.24, fill: 'url(#' + id + ')' }, t);
    var cx = x + w / 2, cy = y + w / 2, s = w * 0.2;
    if (c[2] === 'circle') el('circle', { cx: cx, cy: cy, r: s, fill: 'rgba(255,255,255,.55)' }, t);
    if (c[2] === 'sun') el('circle', { cx: cx, cy: cy - s * .4, r: s * .8, fill: 'rgba(255,255,255,.6)' }, t);
    if (c[2] === 'tri') el('path', { d: 'M' + (cx - s) + ' ' + (cy + s) + 'L' + cx + ' ' + (cy - s) + 'L' + (cx + s) + ' ' + (cy + s) + 'Z', fill: 'rgba(255,255,255,.55)' }, t);
    if (c[2] === 'sq') el('rect', { x: cx - s, y: cy - s, width: s * 2, height: s * 2, rx: 4, fill: 'rgba(255,255,255,.5)' }, t);
    if (c[2] === 'wave') el('path', { d: 'M' + (x + w * .12) + ' ' + (cy + s) + 'Q' + (x + w * .3) + ' ' + (cy - s) + ' ' + cx + ' ' + cy + 'T' + (x + w * .88) + ' ' + (cy + s * .2), fill: 'none', stroke: 'rgba(255,255,255,.65)', 'stroke-width': 3, 'stroke-linecap': 'round' }, t);
    if (focus) el('rect', { x: x - 4, y: y - 4, width: w + 8, height: w + 8, rx: w * 0.24 + 4, fill: 'none', stroke: '#fff', 'stroke-width': 2.4 }, t);
  }
  function node(g, x, y, w, label, i) {
    var n = el('g', { 'class': 'n', style: '--w:' + i }, g);
    el('rect', { x: x, y: y, width: w, height: 30, rx: 15 }, n);
    txt(n, x + 16, y + 20, label, { 'font-size': 15, 'font-weight': 560 });
  }
  function wire(g, d, i) { el('path', { 'class': 'wire', pathLength: 1, d: d, style: '--w:' + i }, g); }
  function draw(vertical) {
    while (svg.childNodes.length > 2) svg.removeChild(svg.lastChild);
    var g = el('g', {}, svg), i;
    if (!vertical) {
      svg.setAttribute('viewBox', '0 0 960 430');
      for (i = 0; i < SRC.length; i++) wire(g, 'M220 ' + (21 + i * 38) + 'C350 ' + (21 + i * 38) + ' 360 215 452 215', i);
      for (i = 0; i < SRC.length; i++) node(g, 0, 6 + i * 38, 220, SRC[i], i);
      var h = el('g', { 'class': 'n', style: '--w:11' }, g);
      el('circle', { cx: 480, cy: 215, r: 28 }, h); el('circle', { cx: 480, cy: 215, r: 7, fill: '#8aa4ff' }, h);
      txt(g, 480, 266, 'Scan', { 'text-anchor': 'middle', 'font-size': 15, 'class': 'dim' });
      wire(g, 'M508 215H552', 12);
      for (i = 0; i < 5; i++) tile(g, 560 + i * 80, i === 1 ? 175 : 182, i === 1 ? 70 : 66, i, i === 1);
      txt(g, 560, 300, 'Home', { 'font-size': 22, 'font-weight': 700 });
      txt(g, 560, 328, 'One row. Press A to play.', { 'font-size': 16, 'class': 'dim' });
    } else {
      svg.setAttribute('viewBox', '0 0 420 560');
      for (i = 0; i < SRC.length; i++) { var cx = (i % 2) ? 320 : 100, cy = ((i / 2) | 0) * 38; wire(g, 'M' + cx + ' ' + (cy + 15) + 'C' + cx + ' ' + (cy + 120) + ' 210 ' + (cy + 100) + ' 210 296', i); }
      for (i = 0; i < SRC.length; i++) node(g, (i % 2) ? 220 : 0, ((i / 2) | 0) * 38, 200, SRC[i], i);
      var h2 = el('g', { 'class': 'n', style: '--w:11' }, g);
      el('circle', { cx: 210, cy: 320, r: 24 }, h2); el('circle', { cx: 210, cy: 320, r: 6, fill: '#8aa4ff' }, h2);
      wire(g, 'M210 344V384', 12);
      for (i = 0; i < 4; i++) tile(g, 22 + i * 92, i === 1 ? 392 : 398, i === 1 ? 82 : 76, i, i === 1);
      txt(g, 22, 520, 'Home. One row. Press A.', { 'font-size': 20, 'font-weight': 700 });
    }
  }
  var mq = window.matchMedia('(max-width:720px)');
  draw(mq.matches);
  var fn = function () { draw(mq.matches); };
  if (mq.addEventListener) mq.addEventListener('change', fn);
})();
