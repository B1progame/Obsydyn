(function () {
  var RM = window.matchMedia('(prefers-reduced-motion:reduce)').matches;
  var REL = 'https://github.com/B1progame/Obsydyn/releases/latest';

  /* reveal on scroll: progressive enhancement. Content is visible by default; only blocks that start
     below the fold are hidden, and a timer reveals anything left, so nothing can stay faded. */
  /* extra reveal targets, staggered by their position among siblings */
  document.querySelectorAll('.list .item, .dl .card, .tbl-wrap, .priv, .ticks li, .faq-list details, #faq details, .bars, .pair figure, .mosaic figure, .store-media figure').forEach(function (n) {
    if (!n.classList.contains('rv')) n.classList.add('rv');
    if (!n.style.getPropertyValue('--i')) { var k = 0, q = n; while ((q = q.previousElementSibling)) k++; n.style.setProperty('--i', Math.min(k, 6)); }
  });
  var rv = document.querySelectorAll('.rv');
  function revealAll() { rv.forEach(function (n) { n.classList.add('in'); }); }
  if ('IntersectionObserver' in window && !RM) {
    var io = new IntersectionObserver(function (es) {
      es.forEach(function (e) { if (e.isIntersecting) { e.target.classList.add('in'); io.unobserve(e.target); } });
    }, { rootMargin: '0px 0px -6% 0px', threshold: 0 });
    rv.forEach(function (n) {
      if (n.getBoundingClientRect().top < window.innerHeight * 0.92) { n.classList.add('in'); return; }
      n.classList.add('pre'); io.observe(n);
    });
    setTimeout(revealAll, 6000);
    window.addEventListener('beforeprint', revealAll);
  }

  /* clips: muted loops that play only while visible; none at all with reduced motion (the poster stays) */
  var vids = document.querySelectorAll('video.clip');
  if (vids.length && !RM && 'IntersectionObserver' in window) {
    var vo = new IntersectionObserver(function (es) {
      es.forEach(function (e) { var v = e.target; if (v.dataset.held) return; if (e.isIntersecting) { v.preload = 'auto'; var p = v.play(); if (p && p.catch) p.catch(function () {}); } else v.pause(); });
    }, { threshold: 0.35 });
    vids.forEach(function (v) {
      vo.observe(v);
      var b = document.createElement('button'); b.type = 'button'; b.className = 'vpause'; b.textContent = 'Pause'; b.setAttribute('aria-label', 'Pause the recording');
      b.addEventListener('click', function () { if (v.paused) { v.dataset.held = ''; delete v.dataset.held; v.play(); b.textContent = 'Pause'; b.setAttribute('aria-label', 'Pause the recording'); } else { v.dataset.held = '1'; v.pause(); b.textContent = 'Play'; b.setAttribute('aria-label', 'Play the recording'); } });
      v.parentNode.appendChild(b);
    });
  }

  /* mobile menu */
  var mb = document.querySelector('.nav .menu'), ml = document.getElementById('menu');
  if (mb) {
    var close = function () { ml.classList.remove('open'); mb.setAttribute('aria-expanded', 'false'); };
    mb.addEventListener('click', function () { var o = ml.classList.toggle('open'); mb.setAttribute('aria-expanded', o); });
    ml.addEventListener('click', function (e) { if (e.target.tagName === 'A') close(); });
    document.addEventListener('keydown', function (e) { if (e.key === 'Escape' && ml.classList.contains('open')) { close(); mb.focus(); } });
  }

  /* hero tilt follows the pointer a few degrees; off for touch and reduced motion */
  var tilt = document.getElementById('tilt');
  if (tilt && !RM && window.matchMedia('(pointer:fine)').matches) {
    var st = tilt.parentNode;
    st.addEventListener('pointermove', function (e) {
      var r = st.getBoundingClientRect(), x = (e.clientX - r.left) / r.width - .5, y = (e.clientY - r.top) / r.height - .5;
      tilt.style.setProperty('--ry', (x * 5).toFixed(2) + 'deg'); tilt.style.setProperty('--rx', (-y * 4).toFixed(2) + 'deg');
    });
    st.addEventListener('pointerleave', function () { tilt.style.setProperty('--ry', '0deg'); tilt.style.setProperty('--rx', '0deg'); });
  }

  /* pointer glow on cards, items and buttons; tilt and scroll parallax on the big screenshots (fine pointers, no reduced motion) */
  if (!RM && window.matchMedia('(pointer:fine)').matches) {
    document.addEventListener('pointermove', function (e) {
      var t = e.target.closest && e.target.closest('.card, .item, .btn, .shot.tl');
      if (!t) return;
      var r = t.getBoundingClientRect();
      t.style.setProperty('--mx', (e.clientX - r.left) + 'px'); t.style.setProperty('--my', (e.clientY - r.top) + 'px');
    }, { passive: true });
    document.querySelectorAll('.pair .shot, .mosaic .shot, .store-media .shot, .split .shot').forEach(function (sh) {
      if (sh.closest('#tilt')) return;
      sh.classList.add('tl');
      sh.addEventListener('pointermove', function (e) {
        var r = sh.getBoundingClientRect(), x = (e.clientX - r.left) / r.width - .5, y = (e.clientY - r.top) / r.height - .5;
        sh.style.transform = 'perspective(1400px) rotateY(' + (x * 3.2).toFixed(2) + 'deg) rotateX(' + (-y * 2.6).toFixed(2) + 'deg)';
      });
      sh.addEventListener('pointerleave', function () { sh.style.transform = ''; });
    });
  }
  if (!RM && 'IntersectionObserver' in window) {
    var pars = [], pio = new IntersectionObserver(function (es) { es.forEach(function (e) { e.target._vis = e.isIntersecting; }); upd(); }, { rootMargin: '10% 0px' });
    document.querySelectorAll('.pair .shot, .mosaic .shot, .split .shot, .store-media .shot').forEach(function (box) {
      if (box.closest('.storestrip') || !box.querySelector(':scope > img')) return;
      box.classList.add('par'); pars.push(box); pio.observe(box);
    });
    var tick = false;
    function upd() {
      tick = false; var h = window.innerHeight;
      pars.forEach(function (b) {
        if (!b._vis) return;
        var r = b.getBoundingClientRect(), d = ((r.top + r.height / 2) - h / 2) / h;
        b.style.setProperty('--py', (Math.max(-1, Math.min(1, d)) * -14).toFixed(1) + 'px');
      });
    }
    window.addEventListener('scroll', function () { if (!tick) { tick = true; requestAnimationFrame(upd); } }, { passive: true });
  }

  /* anchors: smooth scroll with the sticky-nav offset, keeps the URL hash and moves focus */
  document.querySelectorAll('a[href^="#"]').forEach(function (a) {
    a.addEventListener('click', function (e) {
      var id = a.getAttribute('href').slice(1), t = id && document.getElementById(id);
      if (!t) return;
      e.preventDefault();
      t.scrollIntoView({ behavior: RM ? 'auto' : 'smooth', block: 'start' });
      history.pushState(null, '', '#' + id);
      if (!t.hasAttribute('tabindex')) t.setAttribute('tabindex', '-1');
      t.focus({ preventScroll: true });
    });
  });

  /* which system is this */
  var ua = navigator.userAgent, isWin = /Windows/.test(ua), isLinux = /Linux|X11/.test(ua) && !/Android/.test(ua);
  var cw = document.getElementById('card-win'), cl = document.getElementById('card-linux');
  if (isWin && cw) cw.classList.add('you'); else if (isLinux && cl) cl.classList.add('you');
  var label = isWin ? 'Download for Windows' : isLinux ? 'Download for Linux' : 'Download';
  document.querySelectorAll('[data-label]').forEach(function (a) { a.querySelector('span').textContent = label; });

  /* latest release: version and direct links. Falls back to the plain "latest" link. */
  function size(n) { return n > 1e8 ? Math.round(n / 1e6) + ' MB' : (n / 1e6).toFixed(0) + ' MB'; }
  fetch('https://api.github.com/repos/B1progame/Obsydyn/releases?per_page=1', { headers: { Accept: 'application/vnd.github+json' } })
    .then(function (r) { if (!r.ok) throw 0; return r.json(); })
    .then(function (list) {
      var rel = list && list[0]; if (!rel) return;
      var pretty = rel.tag_name.replace(/^v/, '').replace('-beta.', ' beta ');
      var v = document.getElementById('ver'); if (v) v.textContent = 'Version ' + pretty + ' for Windows 10 and 11, Linux, Bazzite';
      var rl = document.getElementById('rel-line'); if (rl) rl.textContent = 'Version ' + pretty + (rel.prerelease ? ' is a beta.' : '.') + ' Pick the file for your system.';
      var by = function (ext) { return (rel.assets || []).filter(function (a) { return a.name.toLowerCase().slice(-ext.length) === ext.toLowerCase(); })[0]; };
      document.querySelectorAll('[data-asset]').forEach(function (a) {
        var f = by(a.getAttribute('data-asset')); if (!f) return;
        a.href = f.browser_download_url; var s = a.querySelector('[data-size]'); if (s) s.textContent = size(f.size);
      });
      var main = by(isWin ? 'setup.exe' : '.flatpak');
      if (main) document.querySelectorAll('[data-dl="auto"]').forEach(function (a) { a.href = main.browser_download_url; });
    })
    .catch(function () { /* offline or rate limited: links already point at the latest release page */ });
})();
