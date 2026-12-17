/* Obsydyn site, second edition. No libraries, no outside requests except the version check to GitHub. */
(function () {
  'use strict';
  var d = document, root = d.documentElement;
  var rmQ = matchMedia('(prefers-reduced-motion: reduce)'), wideQ = matchMedia('(min-width: 980px) and (min-height: 560px)');
  var $ = function (s, c) { return (c || d).querySelector(s); }, $$ = function (s, c) { return Array.prototype.slice.call((c || d).querySelectorAll(s)); };

  /* mode: the sticky stage and the growing screen only with motion allowed and a wide, tall window */
  function mode() {
    var on = wideQ.matches && !rmQ.matches;
    root.classList.toggle('stage', on);
    root.classList.toggle('no-grow', !on);
    layout();
  }

  /* mobile menu */
  var mb = $('.menu'), ml = $('#menu');
  if (mb && ml) {
    mb.addEventListener('click', function () { var o = ml.classList.toggle('open'); mb.setAttribute('aria-expanded', o); });
    ml.addEventListener('click', function (e) { if (e.target.tagName === 'A') { ml.classList.remove('open'); mb.setAttribute('aria-expanded', 'false'); } });
    d.addEventListener('keydown', function (e) { if (e.key === 'Escape' && ml.classList.contains('open')) { ml.classList.remove('open'); mb.setAttribute('aria-expanded', 'false'); mb.focus(); } });
  }

  /* videos play only while visible; a visible Pause button for each */
  var vids = $$('video');
  /* the opening recording waits for the first sign of life (or five seconds), so the first view stays light and the poster carries it */
  var hold = !!$('.screen video');
  function release() {
    if (!hold) return; hold = false;
    var v = $('.screen video'); if (v && vio) { vio.unobserve(v); vio.observe(v); }
  }
  ['scroll', 'pointerdown', 'keydown', 'touchstart'].forEach(function (n) { addEventListener(n, release, { once: true, passive: true }); });
  setTimeout(release, 5000);
  var vio = 'IntersectionObserver' in window ? new IntersectionObserver(function (es) {
    es.forEach(function (e) {
      var v = e.target;
      if (hold && v.closest('.screen')) return;
      if (e.isIntersecting && !v._paused) { if (!v.querySelector('source[src]')) { $$('source[data-src]', v).forEach(function (s) { s.src = s.getAttribute('data-src'); }); v.load(); } var p = v.play(); if (p && p.catch) p.catch(function () {}); }
      else v.pause();
    });
  }, { threshold: .2 }) : null;
  vids.forEach(function (v) {
    var btn = v.parentNode.querySelector('.vpause');
    if (btn) {
      if (rmQ.matches) { v._paused = true; btn.textContent = 'Play'; btn.setAttribute('aria-pressed', 'true'); }
      btn.addEventListener('click', function () {
        v._paused = !v._paused; btn.textContent = v._paused ? 'Play' : 'Pause'; btn.setAttribute('aria-pressed', v._paused);
        if (v._paused) { v.pause(); return; }
        if (!v.querySelector('source[src]')) { $$('source[data-src]', v).forEach(function (s) { s.src = s.getAttribute('data-src'); }); v.load(); }
        v.play().catch(function () {});
      });
    }
    if (vio && v.hasAttribute('data-v')) vio.observe(v);
  });

  /* 2. the screen grows while you scroll down to it */
  var scr = $('.scr'), screen = $('.screen');
  function grow() {
    if (!scr || !screen || root.classList.contains('no-grow')) { if (screen) screen.style.removeProperty('--g'); return; }
    var r = scr.getBoundingClientRect(), span = r.height - innerHeight, p = Math.min(1, Math.max(0, -r.top / (span * .55)));
    var e = 1 - Math.pow(1 - p, 3);
    screen.style.setProperty('--g', (.8 + .2 * e).toFixed(4));
  }
  /* 3. the stage: the chapter in the middle of the view decides which screen is shown */
  var chaps = $$('.chap'), figs = $$('.stage .fig');
  function show(id) {
    chaps.forEach(function (c) { c.classList.toggle('on', c.id === id); });
    figs.forEach(function (f) {
      var on = f.getAttribute('data-for') === id;
      f.classList.toggle('on', on); f.setAttribute('aria-hidden', on ? 'false' : 'true');
      var v = $('video', f); if (v) { if (on) { if (!v._started) { v._started = 1; $$('source[data-src]', v).forEach(function (s) { s.src = s.getAttribute('data-src'); }); v.load(); } if (!v._paused) v.play().catch(function () {}); } else v.pause(); }
    });
  }
  var cur = '';
  function pick() {
    if (!root.classList.contains('stage')) return;
    if (!chaps.length) return;
    var mid = innerHeight * .5, best = null, bd = 1e9;
    chaps.forEach(function (c) { var r = c.getBoundingClientRect(), dd = Math.abs((r.top + r.bottom) / 2 - mid); if (dd < bd) { bd = dd; best = c; } });
    var first = chaps[0], lastc = chaps[chaps.length - 1];
    if (first.getBoundingClientRect().top > innerHeight * .9 || lastc.getBoundingClientRect().bottom < innerHeight * .1) { if (cur) { cur = ''; show(''); } return; }
    if (best && best.id !== cur) { cur = best.id; show(cur); }
  }
  function layout() { grow(); pick(); }
  var tick = 0;
  function onScroll() { if (tick) return; tick = requestAnimationFrame(function () { tick = 0; layout(); }); }
  addEventListener('scroll', onScroll, { passive: true });
  addEventListener('resize', onScroll);
  chaps.forEach(function (c) { c.addEventListener('focusin', function () { if (root.classList.contains('stage')) { cur = c.id; show(c.id); } }); });
  if (rmQ.addEventListener) { rmQ.addEventListener('change', mode); wideQ.addEventListener('change', mode); }
  mode();

  /* which system is this, and a way to pick another one when the guess is wrong */
  var OS = {
    win: { name: 'Windows', label: 'Download for Windows', card: 'card-win', ext: 'setup.exe' },
    bazzite: { name: 'Bazzite', label: 'Download for Linux (Bazzite)', card: 'card-flatpak' },
    flatpak: { name: 'Linux (Flatpak)', label: 'Download for Linux (Flatpak)', card: 'card-flatpak' },
    appimage: { name: 'Linux (AppImage)', label: 'Download for Linux (AppImage)', card: 'card-appimage', ext: '.appimage' }
  };
  var ICON = {
    win: 'M3 5.5l7-1v7H3zM11 4.4l10-1.4v8.5H11zM3 12.5h7v7l-7-1zM11 12.5h10V21l-10-1.4z',
    bazzite: 'M12 3l7 6-7 12L5 9zM5 9h14M9.5 9L12 21M14.5 9L12 21',
    flatpak: 'M4 8l8-4 8 4v8l-8 4-8-4zM4 8l8 4 8-4M12 12v8',
    appimage: 'M6 3h9l4 4v14H6zM15 3v4h4M9 13h6M9 17h6'
  };
  function detect() {
    var ua = navigator.userAgent || '', u = navigator.userAgentData, plat = (u && u.platform) || '';
    var mobile = (u && u.mobile) || /Android|iPhone|iPad|iPod|Mobi/i.test(ua) || (/Macintosh/.test(ua) && navigator.maxTouchPoints > 1);
    if (mobile) return { key: '', text: /Android/i.test(ua) ? 'Android' : /iPhone|iPad|iPod|Macintosh/i.test(ua) ? 'iOS' : 'a phone' };
    if (/^Windows$/i.test(plat) || (!plat && /Windows/.test(ua))) return { key: 'win', text: 'Windows' };
    if (/^macOS$/i.test(plat) || /Macintosh|Mac OS X/.test(ua)) return { key: '', text: 'macOS' };
    if (/CrOS/.test(ua) || /Chrome OS/i.test(plat)) return { key: '', text: 'ChromeOS' };
    if (/^Linux$/i.test(plat) || /Linux|X11/.test(ua)) return { key: 'bazzite', text: 'Linux' };
    return { key: '', text: 'this device' };
  }
  var det = detect(), choice = det.key, relAssets = [];
  try { var st = localStorage.getItem('obsydyn-os'); if (st && OS[st]) choice = st; } catch (e) {}
  var onDl = d.body.hasAttribute('data-page');
  var asset = function (ext) { return relAssets.filter(function (a) { return a.name.toLowerCase().slice(-ext.length) === ext; })[0]; };
  var LATEST = 'https://github.com/B1progame/Obsydyn/releases/latest';
  function hrefFor(k) {
    if (!onDl) return OS[k] ? 'download/#' + OS[k].card : 'download/';
    if (k === 'win' || k === 'appimage') { var f = asset(OS[k].ext.toLowerCase()); return f ? f.browser_download_url : LATEST; }
    return '../obsydyn.flatpakref';
  }
  var boxes = $$('[data-osbox]');
  boxes.forEach(function (box) {
    $$('[data-os-opt]', box).forEach(function (a) {
      if (!$('svg', a)) a.insertAdjacentHTML('afterbegin', '<svg class="osi" viewBox="0 0 24 24" aria-hidden="true"><path d="' + ICON[a.getAttribute('data-os-opt')] + '"/></svg>');
    });
  });
  function render() {
    var o = OS[choice];
    $$('[data-os-detected]').forEach(function (e) {
      e.textContent = det.key ? 'Detected: ' + det.text + (choice && choice !== det.key ? '. Showing: ' + o.name : '.') :
        (choice ? 'Obsydyn is for Windows and Linux. Showing: ' + o.name + '.' : 'Obsydyn is for Windows and Linux. You are on ' + det.text + '. Choose a system:');
    });
    $$('[data-os-main]').forEach(function (a) {
      var sp = $('span', a); a.hidden = false;
      if (o) { sp.textContent = o.label; a.href = hrefFor(choice); }
      else if (onDl) a.hidden = true; else { sp.textContent = 'See all downloads'; a.href = 'download/'; }
    });
    root.setAttribute('data-os', choice || 'none');
    ['card-win', 'card-flatpak', 'card-appimage'].forEach(function (id) {
      var c = d.getElementById(id); if (!c) return;
      var on = !!o && o.card === id; c.classList.toggle('you', on); c.style.order = on ? '-1' : ''; $$('.btn[data-asset]', c).forEach(function (bt) { bt.classList.toggle('pri', on); });
    });
    $$('.bz').forEach(function (e) { e.hidden = choice !== 'bazzite'; });
    boxes.forEach(function (box) {
      var always = !choice, t = $('.os-toggle', box);
      box.classList.toggle('always', always);
      if (t) { t.hidden = always; }
      $$('[data-os-opt]', box).forEach(function (a) { if (a.getAttribute('data-os-opt') === choice) a.setAttribute('aria-current', 'true'); else a.removeAttribute('aria-current'); });
    });
  }
  function choose(k) { choice = k; try { localStorage.setItem('obsydyn-os', k); } catch (e) {} render(); }
  boxes.forEach(function (box) {
    var t = $('.os-toggle', box), list = $('.os-list', box);
    function setOpen(v, back) { box.classList.toggle('open', v); t.setAttribute('aria-expanded', v ? 'true' : 'false'); if (!v && back) t.focus(); }
    t.addEventListener('click', function () { var v = !box.classList.contains('open'); setOpen(v); if (v) { var f = $('[aria-current],a', list); if (f) f.focus({ preventScroll: true }); list.scrollIntoView({ block: 'nearest', behavior: 'auto' }); } });
    box.addEventListener('keydown', function (e) { if (e.key === 'Escape' && box.classList.contains('open')) { e.stopPropagation(); setOpen(false, true); } });
    box.addEventListener('focusout', function (e) { if (box.classList.contains('open') && !box.contains(e.relatedTarget)) setOpen(false); });
    d.addEventListener('click', function (e) { if (box.classList.contains('open') && !box.contains(e.target)) setOpen(false); });
    $$('[data-os-opt]', list).forEach(function (a) {
      a.addEventListener('click', function (e) {
        e.preventDefault(); choose(a.getAttribute('data-os-opt')); setOpen(false, !box.classList.contains('always'));
        if (onDl) { var c = d.getElementById(OS[choice].card); if (c && c.scrollIntoView) c.scrollIntoView({ block: 'nearest' }); }
      });
    });
  });
  render();
  root.classList.add('os-ready');

  /* a command that is too long glides to its end and back; it waits while someone points at it, focuses it or moves it */
  $$('.cmd code').forEach(function (c) {
    c.tabIndex = 0;
    var box = c.parentNode, held = false, seen = false, raf = 0, last = 0, pos = 0, dir = 1, wait = 1400;
    function max() { return c.scrollWidth - c.clientWidth; }
    function edge() { c.classList.toggle('more-l', c.scrollLeft > 2); c.classList.toggle('more-r', c.scrollLeft < max() - 2); }
    function step(t) {
      raf = 0;
      var dt = Math.min(50, t - (last || t)), m = max();
      last = t;
      if (held || !seen || rmQ.matches || m < 4) { last = 0; return; }
      if (wait > 0) wait -= dt;
      else {
        pos += dir * dt * (dir > 0 ? .06 : .16);
        if (pos >= m || pos <= 0) { pos = Math.max(0, Math.min(m, pos)); dir = -dir; wait = 1800; }
        c.scrollLeft = pos;
      }
      raf = requestAnimationFrame(step);
    }
    function go() { if (!raf) raf = requestAnimationFrame(step); }
    function hold() { held = true; }
    function free() { if (box.matches(':hover') || box.contains(d.activeElement)) return; held = false; pos = c.scrollLeft; wait = 1400; go(); }
    ['pointerenter', 'pointerdown', 'focusin', 'wheel'].forEach(function (e) { box.addEventListener(e, hold, { passive: true }); });
    box.addEventListener('pointerleave', function () { setTimeout(free, 0); });
    box.addEventListener('focusout', function () { setTimeout(free, 0); });
    c.addEventListener('scroll', edge, { passive: true });
    addEventListener('resize', function () { edge(); go(); });
    if ('IntersectionObserver' in window) new IntersectionObserver(function (en) { seen = en[en.length - 1].isIntersecting; if (seen) go(); }).observe(box);
    edge();
  });

  /* copy buttons */
  $$('[data-copy]').forEach(function (b) {
    b.addEventListener('click', function () {
      var code = b.parentNode.querySelector('code'), t = code.textContent.trim();
      function ok() { b.textContent = 'Copied'; b.classList.add('done'); setTimeout(function () { b.textContent = 'Copy'; b.classList.remove('done'); }, 1800); }
      function fb() { var r = d.createRange(); r.selectNodeContents(code); var s = getSelection(); s.removeAllRanges(); s.addRange(r); try { d.execCommand('copy'); ok(); } catch (e) { b.textContent = 'Press Ctrl+C'; } }
      if (navigator.clipboard && isSecureContext) navigator.clipboard.writeText(t).then(ok, fb); else fb();
    });
  });

  /* latest release: version, notes and direct links. Without it the links point at the latest release page. */
  function size(n) { return Math.max(1, Math.round(n / 1e6)) + ' MB'; }
  if ($('[data-asset],#ver,#rel-line')) {
    fetch('https://api.github.com/repos/B1progame/Obsydyn/releases?per_page=1', { headers: { Accept: 'application/vnd.github+json' } })
      .then(function (r) { if (!r.ok) throw 0; return r.json(); })
      .then(function (list) {
        var rel = list && list[0]; if (!rel) return;
        var pretty = rel.tag_name.replace(/^v/, '').replace('-beta.', ' beta ');
        $$('#ver').forEach(function (v) { v.textContent = 'Version ' + pretty; });
        var rl = $('#rel-line'); if (rl) rl.textContent = 'Version ' + pretty + (rel.prerelease ? ' is a beta.' : '.') + ' Pick the file for your system.';
        $$('[data-notes]').forEach(function (a) { a.href = rel.html_url; });
        relAssets = rel.assets || []; render();
        var by = function (ext) { return (rel.assets || []).filter(function (a) { return a.name.toLowerCase().slice(-ext.length) === ext.toLowerCase(); })[0]; };
        $$('[data-asset]').forEach(function (a) {
          var f = by(a.getAttribute('data-asset')); if (!f) return;
          a.href = f.browser_download_url; var s = $('[data-size]', a); if (s) s.textContent = size(f.size);
        });
      })
      .catch(function () {});
  }
})();
