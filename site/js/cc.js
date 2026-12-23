/* The control center, rebuilt from app/src/lib/ControlCenter.svelte so it can be tried in the browser.
   A demo: nothing on the visitor's computer is changed. No scroll capture, no focus stealing. */
(function () {
  'use strict';
  var d = document, stage = d.querySelector('[data-cc-demo]');
  if (!stage) return;

  var P = {
    home: '<path d="M4 11 12 4l8 7"/><path d="M6 10v9h4v-5h4v5h4v-9"/>',
    switcher: '<rect x="4" y="4" width="7" height="7" rx="1.6"/><rect x="13" y="4" width="7" height="7" rx="1.6"/><rect x="4" y="13" width="7" height="7" rx="1.6"/><rect x="13" y="13" width="7" height="7" rx="1.6"/>',
    notes: '<path d="M6 17V11a6 6 0 0 1 12 0v6l1.5 2h-15z"/><path d="M10 21h4"/>',
    friends: '<circle cx="9" cy="9" r="3.2"/><path d="M3 19c.6-3.3 3-4.8 6-4.8s5.4 1.5 6 4.8"/><circle cx="17" cy="9.6" r="2.5"/><path d="M17 14.2c2.2.1 3.7 1.4 4.1 4"/>',
    music: '<path d="M9 18V5l11-2v13"/><circle cx="6.5" cy="18" r="2.5"/><circle cx="17.5" cy="16" r="2.5"/>',
    downloads: '<path d="M12 4v11m-4-4 4 4 4-4M5 20h14"/>',
    network: '<path d="M3 9.5a14 14 0 0 1 18 0M6 13a9 9 0 0 1 12 0M9.2 16.4a4.5 4.5 0 0 1 5.6 0"/><circle cx="12" cy="19.5" r="1"/>',
    sound: '<path d="M4 10v4h3l5 4V6L7 10z"/><path d="M16 9a4.5 4.5 0 0 1 0 6M18.6 6.4a8.2 8.2 0 0 1 0 11.2"/>',
    controller: '<path d="M7.6 6.5h8.8a4.5 4.5 0 0 1 4.4 3.6l1 5.3a2.6 2.6 0 0 1-4.6 2.1L15.6 15H8.4l-1.6 2.5a2.6 2.6 0 0 1-4.6-2.1l1-5.3a4.5 4.5 0 0 1 4.4-3.6z"/><path d="M8 9.3v3.4M6.3 11h3.4"/><circle cx="15.4" cy="9.9" r=".7"/><circle cx="17.3" cy="12" r=".7"/>',
    perf: '<path d="M3.5 16.5a8.5 8.5 0 0 1 17 0"/><path d="m12 16.5 4-5"/><circle cx="12" cy="16.5" r="1.2"/><path d="M6 10.5l1 1M12 8v1.6M18 10.5l-1 1"/>',
    party: '<path d="M5 11V8.5A2.5 2.5 0 0 1 7.5 6h9A2.5 2.5 0 0 1 19 8.5V11"/><path d="M3.5 13a1.5 1.5 0 0 1 3 0v1.5h11V13a1.5 1.5 0 0 1 3 0v4.5h-17zM5.5 17.5V19M18.5 17.5V19"/>',
    profile: '<circle cx="12" cy="8.5" r="3.6"/><path d="M5 20c.8-3.8 3.6-5.6 7-5.6s6.2 1.8 7 5.6"/>',
    power: '<path d="M12 4v8"/><path d="M7 6.8a7.5 7.5 0 1 0 10 0"/>',
    moon: '<path d="M20 14.5A8.5 8.5 0 0 1 9.5 4 8.5 8.5 0 1 0 20 14.5z"/>',
    refresh: '<path d="M20 11a8 8 0 0 0-14.3-3.6M4 13a8 8 0 0 0 14.3 3.6M5 3.5v4h4M19 20.5v-4h-4"/>',
    desktop: '<rect x="3" y="4" width="18" height="12" rx="2"/><path d="M8 20h8M12 16v4"/><path d="m9.5 8.5 2 2-2 2M13 12.5h2"/>',
    left: '<path d="m15 5-7 7 7 7"/>',
    right: '<path d="m9 5 7 7-7 7"/>'
  };
  function svg(n, cls) { return '<svg class="' + (cls || 'ci') + '" viewBox="0 0 24 24" aria-hidden="true">' + P[n] + '</svg>'; }

  var st = { music: 0, volMusic: 35, vol: 100, volMain: 80, volUi: 60, dnd: false, offline: false, fps: false, stats: false, party: false };
  var PACKS = ['Matches the theme', 'Winter', 'Spring', 'Summer', 'Autumn', 'Aurora', 'Deep', 'Glass', 'Off'];
  var ITEMS = [
    ['home', 'Home'], ['switcher', 'Switcher'], ['notes', 'Notifications'], ['friends', 'Friends'], ['music', 'Music'],
    ['downloads', 'Downloads'], ['network', 'Network'], ['sound', 'Sound'], ['controller', 'Controllers'],
    ['perf', 'Performance'], ['party', 'Party mode'], ['profile', 'Profile'], ['power', 'Power']
  ];

  /* rows, the same kinds the app's Row component has */
  function text(label, desc) { return '<span class="rl">' + label + (desc ? '<small>' + desc + '</small>' : '') + '</span>'; }
  function toggle(key, label, desc) { return '<button type="button" class="crow" data-f role="switch" aria-checked="' + st[key] + '" data-toggle="' + key + '">' + text(label, desc) + '<span class="knob" aria-hidden="true"></span></button>'; }
  function slider(key, label, desc) { return '<label class="crow">' + text(label, desc) + '<input type="range" data-f data-range="' + key + '" min="0" max="100" step="5" value="' + st[key] + '"><output>' + st[key] + '</output></label>'; }
  function cycle(label) { return '<button type="button" class="crow" data-f data-cycle aria-label="' + label + ': ' + PACKS[st.music] + '. Left and right change it.">' + text(label) + '<span class="cyc" aria-hidden="true">' + svg('left', 'sm') + '<b>' + PACKS[st.music] + '</b>' + svg('right', 'sm') + '</span></button>'; }
  function action(label, desc, value, say) { return '<button type="button" class="crow" data-f data-say="' + say + '">' + text(label, desc) + '<span class="rv-val">' + (value || '') + svg('right', 'sm') + '</span></button>'; }
  function muted(t) { return '<p class="cmuted">' + t + '</p>'; }
  /* the game icons are cut out of the Home picture behind the control center */
  function game(cx, cy, size, name, when) {
    var k = 40 / size;
    return '<button type="button" class="crow game" data-f data-say="In Obsydyn this starts ' + name + '."><span class="art" style="background-size:' + (1600 * k).toFixed(1) + 'px auto;background-position:' + (20 - cx * k).toFixed(1) + 'px ' + (20 - cy * k).toFixed(1) + 'px"></span>' + text(name, when) + '</button>';
  }

  var PANES = {
    switcher: function () { return muted('Nothing is running. Start one of your games:') + game(243, 191, 144, 'Modrinth App', 'Just now') + game(366, 159, 78, 'VTOL VR', '2 days ago') + game(460, 159, 78, 'Totally Accurate Battle Simulator', '9 days ago') + game(554, 159, 78, 'Liftoff', '3 weeks ago'); },
    notes: function () { return toggle('dnd', 'Do not disturb', 'No trophy cards over your games. They still show up here.') + muted('Nothing new. Messages from Obsydyn show up here.'); },
    friends: function () { return muted('Add your Steam Web API key in Settings, Accounts to see your friends.'); },
    music: function () { return cycle('Background music') + slider('volMusic', 'Music volume'); },
    downloads: function () { return muted('Nothing is downloading. Games install and update through their own store.') + action('Updates', 'Obsydyn and your other apps', '', 'In Obsydyn this opens Updates.'); },
    network: function () { return action('Connection', 'Wi-Fi and cable, in your system’s settings', 'Connected', 'In Obsydyn this opens the network settings.') + toggle('offline', 'Offline mode', 'Hide things that need the internet'); },
    sound: function () { return slider('vol', 'Volume') + slider('volMain', 'Obsydyn', 'Music and interface sounds') + slider('volUi', 'Interface sounds'); },
    controller: function () { return muted(padName ? 'This browser sees your controller. You are using it now.' : 'No controller found. Connect one, then press a button on it.') + action('Use a phone', 'Scan a code and play with your phone', 'Connect', 'In Obsydyn this shows a code to scan.') + action('Bluetooth', 'Pair a controller or headphones', 'Open', 'In Obsydyn this opens Bluetooth pairing.') + action('Controller settings', '', 'Open', 'In Obsydyn this opens Settings, Controllers.'); },
    perf: function () { return toggle('fps', 'FPS counter') + toggle('stats', 'Stats panel', 'GPU, CPU and memory') + '<div class="meters"><div><small>CPU</small><b>24%</b></div><div><small>GPU</small><b>36%</b><span>43 °C</span></div><div><small>Memory</small><b>9.4 GB</b><span>of 33 GB</span></div></div>' + muted('Sample readings. Obsydyn shows your PC’s own.'); },
    party: function () { return toggle('party', 'Party mode', 'Home shows only games for playing together on one screen: couch co-op and split screen'); },
    profile: function () { return '<div class="who"><span class="face" aria-hidden="true">P</span><b>Player</b></div>' + action('Switch profile', '', '', 'In Obsydyn this opens Who is playing.') + action('Manage my profile', '', '', 'In Obsydyn this opens your profile settings.'); },
    power: function () {
      return [['moon', 'Sleep'], ['refresh', 'Restart'], ['power', 'Turn off'], ['desktop', 'Switch to desktop'], ['left', 'Exit Obsydyn']].map(function (p) {
        return '<button type="button" class="crow pw" data-f data-power="' + p[1] + '">' + svg(p[0]) + text(p[1]) + '</button>';
      }).join('');
    }
  };

  var rail = stage.querySelector('.ccx-rail'), pane = stage.querySelector('.ccx-pane'), light = stage.querySelector('.ccx-light'),
    label = stage.querySelector('.ccx-name'), card = stage.querySelector('.ccx-card'), toast = stage.querySelector('.ccx-toast');
  var cur = 0, open = '', armed = '', padName = '', toastT = 0;

  rail.innerHTML = ITEMS.map(function (it, i) {
    return '<button type="button" class="ti" data-i="' + i + '" tabindex="' + (i ? -1 : 0) + '" aria-label="' + it[1] + '"' + (PANES[it[0]] ? ' aria-expanded="false" aria-controls="ccx-pane"' : '') + '>' + svg(it[0]) + '</button>';
  }).join('');
  var tiles = Array.prototype.slice.call(rail.children);

  function info(id) {
    return id === 'network' ? (st.offline ? 'Offline mode' : 'Connected') : id === 'controller' ? (padName ? '1 connected' : 'None connected')
      : id === 'music' ? PACKS[st.music] : id === 'notes' ? (st.dnd ? 'Do not disturb' : '') : id === 'party' ? (st.party ? 'On' : 'Off') : id === 'profile' ? 'Player' : '';
  }
  function centre(b) { var s = stage.getBoundingClientRect(), r = b.getBoundingClientRect(); return { x: r.left - s.left + r.width / 2, y: r.top - s.top, w: s.width }; }
  function place() {
    var id = ITEMS[cur][0], c = centre(tiles[cur]);
    tiles.forEach(function (t, i) {
      t.classList.toggle('cur', i === cur); t.tabIndex = i === cur ? 0 : -1;
      t.style.setProperty('--g', [1, .66, .52, .46][Math.min(3, Math.abs(i - cur))]);
      if (t.hasAttribute('aria-expanded')) t.setAttribute('aria-expanded', open === ITEMS[i][0] ? 'true' : 'false');
    });
    light.style.transform = 'translate(' + c.x + 'px,' + (c.y + tiles[cur].offsetHeight) + 'px)';
    var i = info(id);
    label.innerHTML = '<span>' + ITEMS[cur][1] + (i ? '<em>' + i + '</em>' : '') + '</span>';
    var sp = label.firstChild, half = sp.offsetWidth / 2;
    sp.style.left = Math.max(8, Math.min(c.w - 8 - half * 2, c.x - half)) + 'px';
    stage.classList.toggle('has-pane', !!open);
    if (open) {
      var pc = centre(tiles[Math.max(0, ITEMS.map(function (x) { return x[0]; }).indexOf(open))]), pw = pane.offsetWidth;
      pane.style.left = c.w < 700 ? '' : Math.max(16, Math.min(c.w - pw - 16, pc.x - pw / 2)) + 'px';
    }
  }
  function say(t) { toast.textContent = t; toast.classList.add('on'); clearTimeout(toastT); toastT = setTimeout(function () { toast.classList.remove('on'); }, 3200); }
  function light_(i) { cur = (i + tiles.length) % tiles.length; place(); }
  function focus(el) { if (el) el.focus({ preventScroll: true }); }
  function shut(back) {
    var id = open; open = ''; armed = ''; pane.hidden = true; pane.innerHTML = '';
    if (id) cur = ITEMS.map(function (x) { return x[0]; }).indexOf(id);
    place(); if (back) focus(tiles[cur]);
  }
  function show(id) {
    open = id; armed = ''; pane.hidden = false;
    var name = ITEMS.filter(function (x) { return x[0] === id; })[0][1];
    pane.innerHTML = (id === 'profile' || id === 'power' ? '' : '<h3>' + name + '</h3>') + PANES[id]();
    pane.setAttribute('aria-label', name);
    pane.classList.remove('in'); void pane.offsetWidth; pane.classList.add('in');
    place();
  }
  function press(i, enter) {
    cur = i; var id = ITEMS[i][0];
    if (id === 'home') { shut(false); say('Home: the control center steps aside.'); place(); return; }
    if (open === id) { shut(false); return; }
    show(id);
    if (enter) focus(pane.querySelector('[data-f]'));
  }

  rail.addEventListener('click', function (e) {
    var b = e.target.closest('.ti'); if (!b) return;
    press(+b.getAttribute('data-i'), e.detail === 0);
  });
  rail.addEventListener('focusin', function (e) {
    var b = e.target.closest('.ti'); if (!b) return;
    var i = +b.getAttribute('data-i');
    if (i !== cur) { cur = i; if (open && open !== ITEMS[i][0] && b.matches(':focus-visible')) shut(false); else place(); }
  });
  rail.addEventListener('pointerover', function (e) { var b = e.target.closest('.ti'); if (b && e.pointerType === 'mouse') light_(+b.getAttribute('data-i')); });

  function change(btn, dir) {
    st.music = (st.music + dir + PACKS.length) % PACKS.length;
    btn.querySelector('b').textContent = PACKS[st.music];
    btn.setAttribute('aria-label', 'Background music: ' + PACKS[st.music] + '. Left and right change it.');
    place();
  }
  pane.addEventListener('click', function (e) {
    var b = e.target.closest('button'); if (!b) return;
    var k;
    if ((k = b.getAttribute('data-toggle'))) { st[k] = !st[k]; b.setAttribute('aria-checked', st[k]); place(); }
    else if (b.hasAttribute('data-cycle')) change(b, e.target.closest('.cyc svg:first-child') ? -1 : 1);
    else if ((k = b.getAttribute('data-say'))) say(k + ' This page only shows it.');
    else if ((k = b.getAttribute('data-power'))) {
      if (armed !== k) { armed = k; say('Press ' + k + ' again to confirm.'); }
      else { armed = ''; say('This is a demo. Nothing happens to your computer.'); }
    }
  });
  pane.addEventListener('input', function (e) {
    var k = e.target.getAttribute('data-range'); if (!k) return;
    st[k] = +e.target.value; e.target.nextSibling.textContent = st[k]; e.target.style.setProperty('--v', st[k] + '%');
  });
  new MutationObserver(function () {
    pane.querySelectorAll('input[type=range]').forEach(function (r) { r.style.setProperty('--v', r.value + '%'); });
  }).observe(pane, { childList: true });

  /* one step in a direction, from the keyboard or a controller; true when it was used */
  function move(dir) {
    var a = d.activeElement, inPane = pane.contains(a);
    if (!inPane) {
      if (dir === 'left' || dir === 'right') { light_(cur + (dir === 'left' ? -1 : 1)); if (open) shut(false); focus(tiles[cur]); return true; }
      if (dir === 'up' && open) { var f = pane.querySelectorAll('[data-f]'); focus(f[f.length - 1]); return f.length > 0; }
      return false;
    }
    if (dir === 'left' || dir === 'right') {
      if (a.hasAttribute('data-cycle')) { change(a, dir === 'left' ? -1 : 1); return true; }
      if (a.type === 'range') { if (dir === 'left') a.stepDown(); else a.stepUp(); a.dispatchEvent(new Event('input', { bubbles: true })); return true; }
      return false;
    }
    var all = Array.prototype.slice.call(pane.querySelectorAll('[data-f]')), i = all.indexOf(a) + (dir === 'up' ? -1 : 1);
    if (i >= all.length) focus(tiles[cur]); else focus(all[Math.max(0, i)]);
    return true;
  }
  stage.addEventListener('keydown', function (e) {
    if (e.altKey || e.ctrlKey || e.metaKey) return;
    var dir = { ArrowLeft: 'left', ArrowRight: 'right', ArrowUp: 'up', ArrowDown: 'down' }[e.key];
    if (dir) { if (move(dir)) e.preventDefault(); return; }
    if (e.key === 'Escape' && open) { e.preventDefault(); e.stopPropagation(); shut(true); }
    if ((e.key === 'Home' || e.key === 'End') && rail.contains(e.target)) { e.preventDefault(); light_(e.key === 'Home' ? 0 : tiles.length - 1); focus(tiles[cur]); }
  });

  /* a real controller, through the Gamepad API, only while the demo is on screen */
  var seen = false, raf = 0, held = {};
  function poll() {
    raf = 0;
    var pads = navigator.getGamepads ? Array.prototype.filter.call(navigator.getGamepads(), Boolean) : [];
    var name = pads.length ? pads[0].id : '';
    if (!!name !== !!padName) { padName = name; if (open === 'controller') show(open); else place(); }
    if (!seen || !pads.length || d.hidden) { if (seen && pads.length) raf = requestAnimationFrame(poll); return; }
    var g = pads[0], b = function (n) { return g.buttons[n] && g.buttons[n].pressed; }, ax = g.axes[0] || 0, ay = g.axes[1] || 0;
    var now = { left: b(14) || ax < -.6, right: b(15) || ax > .6, up: b(12) || ay < -.6, down: b(13) || ay > .6, a: b(0), b: b(1) };
    var t = performance.now();
    Object.keys(now).forEach(function (k) {
      if (!now[k]) { delete held[k]; return; }
      var repeat = k !== 'a' && k !== 'b';
      if (held[k] !== undefined && (!repeat || t < held[k])) return;
      held[k] = t + (held[k] === undefined ? 380 : 140);
      if (!stage.contains(d.activeElement)) { focus(tiles[cur]); return; }
      if (k === 'a') {
        var el = d.activeElement;
        if (el.classList.contains('ti')) press(+el.getAttribute('data-i'), true); else if (el.click && el.type !== 'range') el.click();
      } else if (k === 'b') shut(true);
      else move(k);
    });
    raf = requestAnimationFrame(poll);
  }
  function wake() { if (!raf) raf = requestAnimationFrame(poll); }
  addEventListener('gamepadconnected', wake);
  addEventListener('gamepaddisconnected', wake);
  if ('IntersectionObserver' in window) new IntersectionObserver(function (es) { seen = es[0].isIntersecting; if (seen) { wake(); place(); } }, { threshold: .4 }).observe(stage);
  addEventListener('resize', place);
  if (d.fonts) d.fonts.ready.then(place);
  place();
})();
