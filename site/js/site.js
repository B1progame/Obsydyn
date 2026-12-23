/* Obsydyn website. No libraries and no third-party requests. The download page asks GitHub for the release list, nothing else leaves the page. */
(function () {
  'use strict';
  var d = document, root = d.documentElement;
  var $ = function (s, c) { return (c || d).querySelector(s); };
  var $$ = function (s, c) { return Array.prototype.slice.call((c || d).querySelectorAll(s)); };
  var rm = matchMedia('(prefers-reduced-motion: reduce)');
  var fine = matchMedia('(hover: hover) and (pointer: fine)');
  var store = {
    get: function (k) { try { return localStorage.getItem(k); } catch (e) { return null; } },
    set: function (k, v) { try { localStorage.setItem(k, v); } catch (e) {} }
  };
  var clamp = function (v, a, b) { return Math.min(b, Math.max(a, v)); };

  /* ---------- accent: the light behind the glass ---------- */
  var ACC = [
    { id: 'amethyst', name: 'Amethyst', c1: '#9d8cff', c2: '#6f7bff' },
    { id: 'azure', name: 'Azure', c1: '#5ba3ff', c2: '#3d6bff' },
    { id: 'glacier', name: 'Glacier', c1: '#4fd5e9', c2: '#3a9dff' },
    { id: 'jade', name: 'Jade', c1: '#4ee0a4', c2: '#27b5a2' },
    { id: 'amber', name: 'Amber', c1: '#ffbd5a', c2: '#ff8a3d' },
    { id: 'coral', name: 'Coral', c1: '#ff7b68', c2: '#ff4d7d' },
    { id: 'rose', name: 'Rose', c1: '#ff7ec2', c2: '#c46cff' }
  ];
  var curAcc = store.get('obsydyn-accent');
  if (!ACC.some(function (a) { return a.id === curAcc; })) curAcc = 'amethyst';
  function setAccent(id, save) {
    curAcc = id;
    if (id === 'amethyst') root.removeAttribute('data-accent'); else root.setAttribute('data-accent', id);
    if (save) store.set('obsydyn-accent', id);
    var meta = $('meta[name="theme-color"]'); if (meta) meta.setAttribute('content', '#000000');
  }
  setAccent(curAcc, false);

  var accSlot = $('[data-accent-slot]');
  var pops = [];
  function closeAll(except) { pops.forEach(function (p) { if (p !== except) p.close(); }); }
  function makePop(btn, pop, onOpen, host) {
    var o = { open: false };
    o.set = function (v, back) {
      o.open = v; (host || pop).classList.toggle('open', v); btn.setAttribute('aria-expanded', v ? 'true' : 'false');
      if (v && onOpen) onOpen();
      if (!v && back) btn.focus();
    };
    o.close = function (back) { if (o.open) o.set(false, back); };
    btn.addEventListener('click', function (e) { e.stopPropagation(); closeAll(o); o.set(!o.open); });
    pop.addEventListener('click', function (e) { e.stopPropagation(); });
    pop.addEventListener('keydown', function (e) { if (e.key === 'Escape') { e.stopPropagation(); o.close(true); } });
    pops.push(o);
    return o;
  }
  d.addEventListener('click', function () { closeAll(); });
  d.addEventListener('keydown', function (e) { if (e.key === 'Escape') closeAll(); });

  if (accSlot) {
    accSlot.innerHTML = '<button class="icon-btn acc-btn" type="button" aria-label="Accent colour" aria-expanded="false" aria-controls="acc-pop"><span class="sw"></span></button>';
    var popHtml = '<div class="pop glass dark-glass" id="acc-pop" data-lens role="group" aria-label="Accent colour"><h2>Accent colour</h2><fieldset class="swatches"><legend class="sr">Choose the light behind the glass</legend>' +
      ACC.map(function (a) {
        return '<label><input type="radio" name="accent" value="' + a.id + '"' + (a.id === curAcc ? ' checked' : '') + '><span style="--c1:' + a.c1 + ';--c2:' + a.c2 + '"></span><span class="sr">' + a.name + '</span></label>';
      }).join('') + '</fieldset><p class="fine" aria-live="polite"></p></div>';
    ($('.nav') || accSlot).insertAdjacentHTML('beforeend', popHtml);
    var abtn = $('.acc-btn', accSlot), apop = $('#acc-pop'), alabel = $('.fine', apop);
    var say = function () { var a = ACC.filter(function (x) { return x.id === curAcc; })[0]; alabel.textContent = a.name + ', remembered on this device'; };
    say();
    makePop(abtn, apop);
    $$('input', apop).forEach(function (i) { i.addEventListener('change', function () { setAccent(i.value, true); say(); }); });
  }

  /* mobile menu */
  var mbtn = $('.menu-btn'), sheet = $('.sheet');
  if (mbtn && sheet) {
    makePop(mbtn, sheet);
    sheet.addEventListener('click', function (e) { if (e.target.closest('a')) closeAll(); });
  }

  /* ---------- which system ---------- */
  var OS = {
    win: { name: 'Windows', label: 'Download for Windows', card: 'card-win', ext: 'setup.exe', note: 'Windows 10 and 11, 64-bit' },
    bazzite: { name: 'Bazzite', label: 'Install on Bazzite', card: 'card-flatpak', note: 'Flatpak, with updates' },
    flatpak: { name: 'Linux, Flatpak', label: 'Install with Flatpak', card: 'card-flatpak', note: 'Any distribution with Flatpak' },
    appimage: { name: 'Linux, AppImage', label: 'Download the AppImage', card: 'card-appimage', ext: '.appimage', note: 'No install, any distribution' }
  };
  var ICON = {
    win: 'M3.5 5.6l7-1v6.8h-7zM12 4.4l8.5-1.2v8.2H12zM3.5 12.6h7v6.8l-7-1zM12 12.6h8.5v8.2L12 19.6z',
    bazzite: 'M12 3.5l7 5.6-7 11.4L5 9.1zM5 9.1h14M9.4 9.1L12 20.5M14.6 9.1L12 20.5',
    flatpak: 'M4 8l8-4 8 4v8l-8 4-8-4zM4 8l8 4 8-4M12 12v8',
    appimage: 'M6.5 3h8l4 4v14h-12zM14.5 3v4h4M9.5 13h6M9.5 17h6'
  };
  function detect() {
    var ua = navigator.userAgent || '', u = navigator.userAgentData, plat = (u && u.platform) || '';
    var mobile = (u && u.mobile) || /Android|iPhone|iPad|iPod|Mobi/i.test(ua) || (/Macintosh/.test(ua) && navigator.maxTouchPoints > 1);
    if (mobile) return { key: '', phone: true, text: /Android/i.test(ua) ? 'Android' : 'iOS' };
    if (/^Windows$/i.test(plat) || (!plat && /Windows/.test(ua))) return { key: 'win', text: 'Windows' };
    if (/^macOS$/i.test(plat) || /Macintosh|Mac OS X/.test(ua)) return { key: '', text: 'macOS' };
    if (/CrOS/.test(ua)) return { key: '', text: 'ChromeOS' };
    if (/^Linux$/i.test(plat) || /Linux|X11/.test(ua)) return { key: 'bazzite', text: 'Linux' };
    return { key: '', text: 'this device' };
  }
  var det = detect(), choice = det.key;
  var saved = store.get('obsydyn-os'); if (saved && OS[saved]) choice = saved;
  var onSub = root.hasAttribute('data-sub');          /* page lives one folder down */
  var base = onSub ? (root.getAttribute('data-sub') === '2' ? '../../' : '../') : '';
  var onDl = d.body.getAttribute('data-page') === 'download';
  var rel = null;                                      /* the release, once GitHub answered */
  var LATEST = 'https://github.com/B1progame/Obsydyn/releases/latest';
  function asset(ext) {
    if (!rel) return null;
    ext = ext.toLowerCase();
    return (rel.assets || []).filter(function (a) { return a.name.toLowerCase().slice(-ext.length) === ext; })[0] || null;
  }
  function size(n) { return Math.max(1, Math.round(n / 1e6)) + ' MB'; }
  function hrefFor(k) {
    if (!onDl) return base + 'download/#' + OS[k].card;
    if (k === 'win' || k === 'appimage') { var f = row(OS[k].card); return f ? f.href : LATEST; }
    return base + 'obsydyn.flatpakref';
  }
  function row(id) {
    var c = d.getElementById(id); if (!c) return null;
    var a = $('[data-asset]', c), sz = $('[data-size]', c), dg = $('[data-digest]', c);
    return a && { href: a.href, size: sz ? sz.textContent : '', hash: dg ? dg.getAttribute('data-full') || '' : '' };
  }

  /* checksums: shortened on screen, copied in full */
  function setSum(code, hash) {
    code.setAttribute('data-full', hash);
    code.textContent = hash ? 'SHA-256 ' + hash.slice(0, 8) + '\u2026' + hash.slice(-8) : '';
    code.parentNode.hidden = !hash;
  }
  $$('.sum [data-digest]').forEach(function (code) {
    var b = d.createElement('button'); b.type = 'button'; b.textContent = 'Copy'; b.setAttribute('aria-label', 'Copy the full SHA-256 checksum');
    code.parentNode.appendChild(b);
    setSum(code, code.textContent.replace(/^SHA-256\s*/, '').trim());
    b.addEventListener('click', function () { copy(b, code.getAttribute('data-full'), code); });
  });
  function copy(b, t, node) {
    function ok() { b.textContent = 'Copied'; b.classList.add('done'); setTimeout(function () { b.textContent = 'Copy'; b.classList.remove('done'); }, 1800); }
    function fb() { node.textContent = t; var r = d.createRange(); r.selectNodeContents(node); var s = getSelection(); s.removeAllRanges(); s.addRange(r); try { if (!d.execCommand('copy')) throw 0; ok(); } catch (e) { b.textContent = 'Press Ctrl+C'; } }
    if (navigator.clipboard && isSecureContext) navigator.clipboard.writeText(t).then(ok, fb); else fb();
  }

  /* a phone cannot run Obsydyn: hand the download page to the PC */
  if (det.phone) {
    var url = 'https://b1progame.github.io/Obsydyn/download/';
    $$('[data-send-box]').forEach(function (e) { e.hidden = false; });
    $$('[data-send]').forEach(function (b) {
      b.hidden = false;
      var state = $('[data-send-state]', b.closest('.send, .hero') || d);
      function tell(t) { if (state) state.textContent = t; }
      function clip() {
        if (navigator.clipboard && isSecureContext) navigator.clipboard.writeText(url).then(function () { tell('Link copied. Send it to yourself and open it on the PC.'); }, function () { tell('Open this on your PC: ' + url); });
        else tell('Open this on your PC: ' + url);
      }
      b.addEventListener('click', function () {
        if (navigator.share) navigator.share({ title: 'Obsydyn', text: 'Download Obsydyn on your PC', url: url }).catch(function (e) { if (!e || e.name !== 'AbortError') clip(); });
        else clip();
      });
    });
    root.classList.add('phone');
  }

  var boxes = $$('[data-osbox]');
  function renderOS() {
    var o = OS[choice];
    $$('[data-os-main]').forEach(function (a) {
      var sp = $('span', a);
      if (o) { sp.textContent = o.label; a.href = hrefFor(choice); }
      else { sp.textContent = 'See all downloads'; a.href = base + 'download/'; }
      a.classList.toggle('pri', !det.phone); a.classList.toggle('glass', !!det.phone);
    });
    $$('[data-os-detected]').forEach(function (e) {
      if (det.key) e.textContent = 'Detected ' + det.text + (choice && choice !== det.key ? ', showing ' + o.name : '') + '.';
      else e.textContent = 'Obsydyn is for Windows and Linux. You are on ' + det.text + (o ? ', showing ' + o.name : '') + '.';
    });
    boxes.forEach(function (box) {
      $$('[data-os-opt]', box).forEach(function (a) {
        if (a.getAttribute('data-os-opt') === choice) a.setAttribute('aria-current', 'true'); else a.removeAttribute('aria-current');
      });
    });
    $$('.sys-btn').forEach(function (b) { b.setAttribute('aria-pressed', b.getAttribute('data-sys') === choice ? 'true' : 'false'); });
    ['card-win', 'card-flatpak', 'card-appimage'].forEach(function (id) {
      var c = d.getElementById(id); if (c) c.classList.toggle('you', !!o && o.card === id);
    });
    renderMain();
  }
  function choose(k) { choice = k; store.set('obsydyn-os', k); renderOS(); }
  boxes.forEach(function (box) {
    var t = $('.os-toggle', box), list = $('.os-list', box);
    $$('[data-os-opt]', list).forEach(function (a) {
      var k = a.getAttribute('data-os-opt');
      a.insertAdjacentHTML('afterbegin', '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="' + ICON[k] + '"/></svg>');
      a.insertAdjacentHTML('beforeend', '<svg class="tick" viewBox="0 0 24 24" aria-hidden="true"><path d="M5 12.5l4.5 4.5L19 7.5"/></svg>');
      a.addEventListener('click', function (e) {
        if (onDl || a.getAttribute('data-stay') != null) e.preventDefault();
        choose(k); closeAll();
      });
    });
    makePop(t, list, null, box);
    list.addEventListener('keydown', function (e) { if (e.key === 'Escape') { e.stopPropagation(); closeAll(); t.focus(); } });
    d.addEventListener('focusin', function (e) { if (box.classList.contains('open') && !box.contains(e.target)) { box.classList.remove('open'); t.setAttribute('aria-expanded', 'false'); } });
  });

  /* the three steps under the download card follow the chosen system */
  var STEPS = {
    win: ['Get the installer', 'Press Download and open the file when it has arrived.', 'Let Windows run it', 'The installer is not code-signed yet, so Windows may warn. Choose More info, then Run anyway.', 'Obsydyn setup', 'win'],
    flat: ['Copy the command', 'Copy the install line above. Or open the .flatpakref file in your software centre.', 'Run it in a terminal', 'No root needed. It also adds the repository that brings updates.', 'obsydyn.flatpakref', 'flat'],
    appimage: ['Get the AppImage', 'One file for any distribution. Nothing to install.', 'Allow it to run', 'In the file properties, allow running it as a program, or use chmod +x. Then open it.', 'Obsydyn AppImage', 'appimage']
  };
  var TEXT = {
    win: ['Windows', 'For Windows 10 and 11, 64-bit. Installs for your own account and needs no administrator rights.'],
    bazzite: ['Bazzite', 'Bazzite already has Flatpak. One command installs Obsydyn and keeps it up to date with the rest of your system.'],
    flatpak: ['Linux, Flatpak', 'Any distribution with Flatpak. One command installs Obsydyn and adds the signed repository that delivers updates.'],
    appimage: ['Linux, AppImage', 'Runs on any distribution without installing. Settings, Updates replaces the file when there is a new version.']
  };
  var main = $('[data-main]');
  function renderMain() {
    if (!main) return;
    var k = OS[choice] ? choice : 'win', isFlat = k === 'bazzite' || k === 'flatpak', f = isFlat ? null : row(OS[k].card);
    $('[data-m-title]', main).textContent = TEXT[k][0];
    $('[data-m-text]', main).textContent = TEXT[k][1];
    var btn = $('[data-m-btn]', main);
    btn.href = isFlat ? base + 'obsydyn.flatpakref' : f.href;
    $('span', btn).textContent = isFlat ? 'Open the .flatpakref' : k === 'win' ? 'Download the installer' : 'Download the AppImage';
    $('[data-size]', btn).textContent = f ? f.size : '';
    btn.classList.toggle('pri', !det.phone); btn.classList.toggle('glass', !!det.phone);
    $('[data-m-cmd]', main).hidden = !isFlat;
    setSum($('[data-m-sum] code', main), f ? f.hash : '');
    var st = STEPS[isFlat ? 'flat' : k];
    $$('[data-step]').forEach(function (e) { e.textContent = st[+e.getAttribute('data-step')]; });
    var sf = $('[data-step-file]'); if (sf) sf.textContent = st[4];
    $$('[data-for]').forEach(function (e) { e.hidden = e.getAttribute('data-for') !== st[5]; });
  }

  /* links like download/#card-appimage choose that system; other files open the list */
  var files = $('#files');
  function fromHash() {
    var h = location.hash.slice(1); if (!files || !h) return;
    var k = { 'card-win': 'win', 'card-flatpak': 'flatpak', 'card-appimage': 'appimage' }[h];
    if (k) { if (!(k === 'flatpak' && choice === 'bazzite')) choose(k); scrollTo(0, 0); }
    else if (h === 'files' || h === 'check' || /^card-/.test(h)) { files.open = true; var t = d.getElementById(h); if (t) t.scrollIntoView(); }
  }

  function fillRows() {
    $$('[data-asset]').forEach(function (a) {
      var ext = a.getAttribute('data-asset'), f = asset(ext); if (!f) return;
      a.href = f.browser_download_url;
    });
    $$('[data-size]').forEach(function (e) { var f = e.getAttribute('data-size') && asset(e.getAttribute('data-size')); if (f) e.textContent = size(f.size); });
    $$('[data-name]').forEach(function (e) { var f = asset(e.getAttribute('data-name')); if (f) e.textContent = f.name; });
    $$('.file [data-digest]').forEach(function (e) { var f = asset(e.getAttribute('data-digest')); if (f && f.digest) setSum(e, String(f.digest).replace(/^sha256:/, '')); });
  }
  if ($('[data-release]')) {
    fetch('https://api.github.com/repos/B1progame/Obsydyn/releases?per_page=1', { headers: { Accept: 'application/vnd.github+json' } })
      .then(function (r) { if (!r.ok) throw 0; return r.json(); })
      .then(function (list) {
        var r = list && list[0]; if (!r) throw 0;
        rel = r;
        $$('[data-version]').forEach(function (e) { e.textContent = r.tag_name.replace(/^v/, '').replace('-beta.', ' beta '); });
        $$('[data-date]').forEach(function (e) { e.textContent = new Date(r.published_at).toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' }); });
        $$('[data-notes]').forEach(function (a) { a.href = r.html_url; });
        $$('[data-news]').forEach(function (e) { e.hidden = r.tag_name.indexOf(e.getAttribute('data-news')) < 0; });
        fillRows(); renderOS();
      })
      .catch(function () {
        var st = $('[data-rel-state]'); if (st) st.textContent = 'GitHub could not be asked for a newer release just now. The downloads work.';
      });
  }
  $$('.sys-btn').forEach(function (b) { b.addEventListener('click', function () { choose(b.getAttribute('data-sys')); }); });
  renderOS();
  fromHash();
  addEventListener('hashchange', fromHash);

  /* copy buttons */
  $$('[data-copy]').forEach(function (b) {
    b.addEventListener('click', function () { var code = b.parentNode.querySelector('code'); copy(b, code.textContent.trim(), code); });
  });

  /* ---------- reveals ---------- */
  var rvs = $$('.rv,.rv-s,.rv-x');
  if (rvs.length) {
    if (rm.matches || !('IntersectionObserver' in window)) rvs.forEach(function (e) { e.classList.add('in'); });
    else {
      var rio = new IntersectionObserver(function (es) {
        es.forEach(function (e) { if (e.isIntersecting) { e.target.classList.add('in'); rio.unobserve(e.target); } });
      }, { rootMargin: '0px 0px -8% 0px', threshold: .08 });
      rvs.forEach(function (e) { rio.observe(e); });
    }
  }

  /* ---------- the pane: scroll rises it, the pointer tilts it, the picture lights the room ---------- */
  var slab = $('[data-slab]'), pane = slab && $('.pane', slab), hero = $('.hero');
  var tgt = { x: 0, y: 0 }, cur = { x: 0, y: 0 }, heroVis = true, raf = 0;
  function frame() {
    raf = 0;
    var y = scrollY, vh = innerHeight;
    if (slab) {
      var p = rm.matches ? 1 : clamp(y / (vh * .5), 0, 1);
      p = 1 - Math.pow(1 - p, 3);
      slab.parentNode.style.setProperty('--p', p.toFixed(4));
      if (fine.matches && !rm.matches) {
        cur.x += (tgt.x - cur.x) * .09; cur.y += (tgt.y - cur.y) * .09;
        slab.style.setProperty('--ry', (cur.x * 4.5).toFixed(3) + 'deg');
        slab.style.setProperty('--rx', (-cur.y * 3.2).toFixed(3) + 'deg');
        if (pane) { pane.style.setProperty('--mx', (50 + cur.x * 60).toFixed(1) + '%'); pane.style.setProperty('--my', (50 + cur.y * 60).toFixed(1) + '%'); }
        if (Math.abs(tgt.x - cur.x) > .002 || Math.abs(tgt.y - cur.y) > .002) raf = requestAnimationFrame(frame);
      }
    }
    if (!rm.matches) {
      for (var i = 0; i < vis.length; i++) {
        var el = vis[i], r = el.getBoundingClientRect(), c = (r.top + r.height / 2 - vh / 2);
        var k = parseFloat(el.getAttribute('data-par')) || 0;
        el.style.setProperty('--py', clamp(-c * k, -22, 22).toFixed(1) + 'px');
        if (el.hasAttribute('data-par-cap')) { var cp = $('.cap', el.parentNode); if (cp) cp.style.setProperty('--cy', clamp(c * .07, -34, 34).toFixed(1) + 'px'); }
      }
    }
  }
  function ask() { if (!raf) raf = requestAnimationFrame(frame); }
  var vis = [];
  var pars = $$('[data-par]');
  if (pars.length && 'IntersectionObserver' in window) {
    var pio = new IntersectionObserver(function (es) {
      es.forEach(function (e) { var i = vis.indexOf(e.target); if (e.isIntersecting) { if (i < 0) vis.push(e.target); } else if (i >= 0) vis.splice(i, 1); });
      ask();
    }, { rootMargin: '20% 0px' });
    pars.forEach(function (p) { pio.observe(p); });
  }
  addEventListener('scroll', ask, { passive: true });
  addEventListener('resize', ask);
  if (slab && hero) {
    hero.addEventListener('pointermove', function (e) {
      if (!fine.matches || rm.matches) return;
      var r = slab.getBoundingClientRect();
      tgt.x = clamp((e.clientX - (r.left + r.width / 2)) / (innerWidth / 2), -1, 1);
      tgt.y = clamp((e.clientY - (r.top + r.height / 2)) / (innerHeight / 2), -1, 1);
      ask();
    });
    hero.addEventListener('pointerleave', function () { tgt.x = 0; tgt.y = 0; ask(); });
  }
  ask();

  /* ---------- videos: they load when near, play while visible, and always have a Pause ---------- */
  var vids = $$('video[data-v]');
  function load(v) { if (v.getAttribute('data-ready')) return; v.setAttribute('data-ready', '1'); $$('source[data-src]', v).forEach(function (s) { s.src = s.getAttribute('data-src'); }); v.load(); }
  function play(v) { var p = v.play(); if (p && p.catch) p.catch(function () {}); }
  var amb = $('.ambi canvas'), actx = amb && amb.getContext('2d'), ambTimer = 0, heroVid = $('[data-slab] video');
  function paintAmb(src) { if (!actx) return; try { actx.drawImage(src, 0, 0, amb.width, amb.height); } catch (e) {} }
  var poster = $('[data-slab] img');
  function ambStart() { if (ambTimer || !actx) return; ambTimer = setInterval(function () { if (heroVid && !heroVid.paused) paintAmb(heroVid); }, 200); }
  function ambStop() { clearInterval(ambTimer); ambTimer = 0; }
  if (poster && actx) { var pp = function () { paintAmb(poster); }; if (poster.complete) pp(); else poster.addEventListener('load', pp); }
  vids.forEach(function (v) {
    var btn = v.parentNode.querySelector('.vpause'), user = rm.matches, inView = false;
    function sync() {
      if (inView && !user) { load(v); play(v); } else v.pause();
      if (btn) btn.textContent = user ? 'Play' : 'Pause';
    }
    v.addEventListener('playing', function () { v.classList.add('on'); if (v === heroVid) ambStart(); });
    v.addEventListener('pause', function () { if (v === heroVid) ambStop(); });
    if (btn) btn.addEventListener('click', function () { user = !user; if (!user) inView = true; sync(); });
    if ('IntersectionObserver' in window) {
      new IntersectionObserver(function (es) {
        es.forEach(function (e) { inView = e.isIntersecting; if (inView && v === heroVid) { var go = function () { sync(); }; if (d.readyState === 'complete') setTimeout(go, 400); else addEventListener('load', function () { setTimeout(go, 400); }, { once: true }); } else sync(); });
      }, { threshold: .25 }).observe(v);
    }
    sync();
  });

  /* ---------- the lens: edge refraction on floating glass, Chromium only ---------- */
  var chromium = !!(navigator.userAgentData && navigator.userAgentData.brands && navigator.userAgentData.brands.some(function (b) { return /Chromium/.test(b.brand); }));
  if (chromium && fine.matches && !rm.matches && innerWidth >= 900 && !matchMedia('(prefers-reduced-transparency: reduce)').matches) {
    var NS = 'http://www.w3.org/2000/svg';
    var svg = d.createElementNS(NS, 'svg'); svg.setAttribute('width', '0'); svg.setAttribute('height', '0'); svg.setAttribute('aria-hidden', 'true'); svg.style.position = 'absolute';
    var defs = d.createElementNS(NS, 'defs'); svg.appendChild(defs); d.body.appendChild(svg);
    var n = 0, cache = {};
    var mapURL = function (w, h, r, b) {
      var key = [w, h, r, b].join('x'); if (cache[key]) return cache[key];
      var s = Math.min(1, Math.sqrt(150000 / (w * h))), cw = Math.max(2, Math.round(w * s)), ch = Math.max(2, Math.round(h * s));
      var c = d.createElement('canvas'); c.width = cw; c.height = ch;
      var x = c.getContext('2d'), img = x.createImageData(cw, ch), q = img.data, hw = w / 2, hh = h / 2;
      for (var j = 0; j < ch; j++) for (var i = 0; i < cw; i++) {
        var px = (i + .5) / s - hw, py = (j + .5) / s - hh;
        var qx = Math.abs(px) - (hw - r), qy = Math.abs(py) - (hh - r);
        var ox = Math.max(qx, 0), oy = Math.max(qy, 0);
        var depth = -(Math.sqrt(ox * ox + oy * oy) + Math.min(Math.max(qx, qy), 0) - r);
        var nx = 0, ny = 0, m = 0;
        if (depth < b) {
          if (qx > 0 && qy > 0) { var l = Math.sqrt(qx * qx + qy * qy) || 1; nx = (px < 0 ? -1 : 1) * qx / l; ny = (py < 0 ? -1 : 1) * qy / l; }
          else if (qx > qy) nx = px < 0 ? -1 : 1; else ny = py < 0 ? -1 : 1;
          var t = Math.max(0, 1 - depth / b); m = t * t;
        }
        var k = (j * cw + i) * 4;
        q[k] = Math.round(128 - nx * m * 127); q[k + 1] = Math.round(128 - ny * m * 127); q[k + 2] = 128; q[k + 3] = 255;
      }
      x.putImageData(img, 0, 0);
      return (cache[key] = c.toDataURL());
    };
    var lensEls = [];
    function build(el) {
      var w = Math.round(el.offsetWidth), h = Math.round(el.offsetHeight); if (w < 40 || h < 24) return;
      if (el._lw === w && el._lh === h) return; el._lw = w; el._lh = h;
      var r = Math.min(parseFloat(getComputedStyle(el).borderTopLeftRadius) || 0, w / 2, h / 2);
      var b = clamp(Math.min(w, h) * .42, 10, 34), id = el._lid || (el._lid = 'lf' + (++n));
      var f = d.getElementById(id);
      if (!f) { f = d.createElementNS(NS, 'filter'); f.setAttribute('id', id); f.setAttribute('color-interpolation-filters', 'sRGB'); defs.appendChild(f); }
      f.setAttribute('filterUnits', 'userSpaceOnUse'); f.setAttribute('primitiveUnits', 'userSpaceOnUse');
      f.setAttribute('x', '0'); f.setAttribute('y', '0'); f.setAttribute('width', w); f.setAttribute('height', h);
      f.innerHTML = '<feImage href="' + mapURL(w, h, r, b) + '" x="0" y="0" width="' + w + '" height="' + h + '" preserveAspectRatio="none" result="m"/><feDisplacementMap in="SourceGraphic" in2="m" scale="' + (b * 1.5).toFixed(1) + '" xChannelSelector="R" yChannelSelector="G"/>';
      el.style.setProperty('--lens', 'url(#' + id + ')');
    }
    var lio = new IntersectionObserver(function (es) {
      es.forEach(function (e) {
        if (e.isIntersecting) { build(e.target); e.target.classList.add('lens-live'); } else e.target.classList.remove('lens-live');
      });
    }, { rootMargin: '10% 0px' });
    var rt = 0, lro = new ResizeObserver(function (es) { clearTimeout(rt); rt = setTimeout(function () { es.forEach(function (e) { if (e.target.classList.contains('lens-live')) build(e.target); }); }, 120); });
    $$('[data-lens]').forEach(function (el) { el.classList.add('glass'); lensEls.push(el); lio.observe(el); lro.observe(el); });
  }

  /* ---------- guide: the chapter in view is marked in the table of contents ---------- */
  var tocLinks = $$('.toc a'), chs = $$('.chapter');
  if (tocLinks.length && chs.length) {
    var tick = 0, cur = null;
    var mark = function () {
      tick = 0;
      var vh = window.innerHeight, pick = null;
      chs.forEach(function (c) { if (c.getBoundingClientRect().top <= vh * 0.35) pick = c; });
      if (window.innerHeight + window.scrollY >= document.documentElement.scrollHeight - 4) pick = chs[chs.length - 1];
      pick = pick || chs[0];
      if (pick === cur) return;
      cur = pick;
      tocLinks.forEach(function (a) { if (a.getAttribute('href') === '#' + pick.id) a.setAttribute('aria-current', 'true'); else a.removeAttribute('aria-current'); });
    };
    var req = function () { if (!tick) tick = requestAnimationFrame(mark); };
    window.addEventListener('scroll', req, { passive: true });
    window.addEventListener('resize', req);
    mark();
  }
})();
