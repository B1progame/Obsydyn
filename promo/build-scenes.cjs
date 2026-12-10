// Writes the scene files from one place so their shared look stays identical. Run: node build-scenes.cjs
const fs = require('fs')
const base = `
  #root { position: absolute; inset: 0; overflow: hidden; background: #05060c; font-family: Inter, sans-serif; color: #f2f5ff; }
  .shot { position: absolute; left: 0; top: 0; width: 1920px; height: 1080px; }
  .cam { position: absolute; inset: 0; }
  .blob { position: absolute; border-radius: 50%; filter: blur(140px); }
  .band { position: absolute; left: 0; right: 0; height: 360px; }
  .kick { position: absolute; font-weight: 700; font-size: 30px; letter-spacing: 0.16em; text-transform: uppercase; color: #9aa3bf; }
  .title { position: absolute; font-weight: 900; font-size: 120px; letter-spacing: -0.04em; line-height: 1; text-shadow: 0 6px 40px rgba(0,0,0,.55); }`
const aurora = (p) => `
    <div class="blob" style="left:${380}px;top:${200}px;width:700px;height:700px;background:#3b6bff;opacity:.45"></div>
    <div class="blob" style="left:${980}px;top:${260}px;width:640px;height:640px;background:#8b5cf6;opacity:.42"></div>
    <div class="blob" style="left:${700}px;top:${640}px;width:560px;height:560px;background:#ec4899;opacity:.3"></div>`
const scene = (id, dur, css, html, js) => `<template>
  <style>${base}${css}</style>
  <div id="root" data-composition-id="${id}" data-width="1920" data-height="1080" data-start="0" data-duration="${dur}">${html}
  </div>
  <script>
    const tl = gsap.timeline({ paused: true });
${js}
    window.__timelines["${id}"] = tl;
  </script>
</template>
`
const S = {}

S.who = scene('who', 2.4, '', `
    <div id="who-cam" class="cam"><img class="shot" src="assets/shots/who.png" alt="" /></div>
    <div id="who-kick" class="kick" style="left:96px;top:96px">Friday, 8 pm</div>`, `
    tl.fromTo("#who-cam", { scale: 1, transformOrigin: "960px 540px" }, { scale: 1.06, duration: 2.4, ease: "none" }, 0);
    tl.fromTo("#who-kick", { opacity: 0, filter: "blur(8px)" }, { opacity: 1, filter: "blur(0px)", duration: 0.35, ease: "expo.out" }, 0.1);`)

const stores = [['Steam', 300, 300], ['Epic Games', 1300, 250], ['Xbox', 520, 760], ['Modrinth', 1420, 640], ['Lunar Client', 860, 460], ['CurseForge', 300, 560], ['Minecraft', 1180, 860]]
S.stores = scene('stores', 2.4, `
  .w { position: absolute; font-weight: 900; font-size: 104px; letter-spacing: -0.04em; white-space: nowrap; color: #e8ecff; }`, `
    ${aurora()}
    <div id="st-kick" class="kick" style="left:96px;top:96px">Every game lives somewhere else</div>
    ${stores.map(([w, x, y], i) => `<div id="st-w${i}" class="w" style="left:${x}px;top:${y}px">${w}</div>`).join('\n    ')}
    <div id="st-one" class="title" style="left:0;right:0;top:480px;text-align:center">One home.</div>`, `
    tl.fromTo("#st-kick", { opacity: 0 }, { opacity: 1, duration: 0.3 }, 0);
${stores.map(([, x, y], i) => `    tl.fromTo("#st-w${i}", { xPercent: -50, yPercent: -50, scale: 1.3, opacity: 0 }, { scale: 1, opacity: ${(1 - i * 0.07).toFixed(2)}, duration: 0.22, ease: "expo.out" }, ${(0.1 + i * 0.17).toFixed(2)});
    tl.to("#st-w${i}", { x: ${960 - x}, y: ${540 - y}, scale: 0.05, opacity: 0, duration: 0.4, ease: "power3.in" }, ${(1.45 + i * 0.02).toFixed(2)});`).join('\n')}
    tl.to("#st-kick", { opacity: 0, duration: 0.2 }, 1.6);
    tl.fromTo("#st-one", { scale: 0.6, opacity: 0 }, { scale: 1, opacity: 1, duration: 0.35, ease: "expo.out" }, 1.85);`)

const band = (id, top) => `<div id="${id}" class="band" style="${top ? 'top:0;height:420px;background:linear-gradient(180deg, rgba(5,6,12,.97) 52%, rgba(5,6,12,0))' : 'bottom:0;height:440px;background:linear-gradient(0deg, rgba(5,6,12,.98) 58%, rgba(5,6,12,0))'}"></div>`
const caption = (p, kick, title, top) => `
    ${band(p + '-band', top)}
    <div id="${p}-k" class="kick" style="left:96px;${top ? 'top:96px' : 'top:820px'}">${kick}</div>
    <div id="${p}-t" class="title" style="left:90px;${top ? 'top:140px' : 'top:866px'};font-size:104px">${title}</div>`
const capIn = (p, at, out) => `
    tl.fromTo("#${p}-band", { opacity: 0 }, { opacity: 1, duration: 0.3 }, ${at - 0.1});
    tl.fromTo("#${p}-k", { opacity: 0 }, { opacity: 1, duration: 0.3 }, ${at});
    tl.fromTo("#${p}-t", { opacity: 0, filter: "blur(10px)" }, { opacity: 1, filter: "blur(0px)", duration: 0.35, ease: "expo.out" }, ${at + 0.08});${out ? `
    tl.to(["#${p}-band", "#${p}-k", "#${p}-t"], { opacity: 0, duration: 0.3 }, ${out});` : ''}`

S.home = scene('home', 4.2, '', `
    ${aurora()}
    <div id="home-cam" class="cam"><img id="home-img" class="shot" src="assets/shots/home.png" alt="" /></div>${caption('home', 'Steam, Epic, Xbox and Minecraft', 'Every game. One row.', false)}`, `
    tl.fromTo("#home-img", { clipPath: "circle(0px at 960px 540px)" }, { clipPath: "circle(1200px at 960px 540px)", duration: 0.7, ease: "power3.inOut" }, 0);
    tl.fromTo("#home-cam", { scale: 1, transformOrigin: "96px 120px" }, { scale: 1.4, duration: 0.55, ease: "power3.inOut" }, 1.1);
    tl.to("#home-cam", { scale: 1, duration: 0.55, ease: "power3.inOut" }, 3.4);${capIn('home', 1.5, 3.3)}`)

S.hub = scene('hub', 3.6, '', `
    <img class="shot" src="assets/shots/home2.png" alt="" />
    <div id="hub-cam" class="cam"><img id="hub-img" class="shot" src="assets/shots/hub.png" alt="" /></div>${caption('hub', 'Press down', 'Trailer, store, wiki.', false)}`, `
    tl.fromTo("#hub-img", { y: 1080 }, { y: 0, duration: 0.6, ease: "power3.inOut" }, 0.05);
    tl.fromTo("#hub-cam", { scale: 1, transformOrigin: "96px 280px" }, { scale: 1.35, duration: 0.5, ease: "power3.inOut" }, 1.0);${capIn('hub', 1.3)}`)

S.control = scene('control', 2.4, '', `
    <img class="shot" src="assets/shots/home2.png" alt="" />
    <div id="cc-cam" class="cam">
      <img id="cc-dim" class="shot" src="assets/shots/control.png" alt="" />
      <div id="cc-dock" class="shot" style="background:url(assets/shots/control.png) 0 0 / 1920px 1080px;clip-path: inset(840px 0 20px 0)"></div>
    </div>${caption('cc', 'One button', 'Sound, Wi-Fi, power.', true)}`, `
    tl.fromTo("#cc-dim", { opacity: 0 }, { opacity: 1, duration: 0.3 }, 0.05);
    tl.fromTo("#cc-dock", { y: 160, opacity: 0 }, { y: 0, opacity: 1, duration: 0.45, ease: "expo.out" }, 0.1);
    tl.fromTo("#cc-cam", { scale: 1, transformOrigin: "960px 920px" }, { scale: 1.45, duration: 0.5, ease: "power3.inOut" }, 0.7);${capIn('cc', 0.9)}`)

S.setup = scene('setup', 4.2, '', `
    <div id="su-cam" class="cam"><img id="su-img" class="shot" src="assets/shots/pcsetup.png" alt="" /></div>${caption('su', 'Set up once', 'It starts by itself.', true)}`, `
    tl.fromTo("#su-img", { opacity: 0, scale: 0.96, transformOrigin: "960px 540px" }, { opacity: 1, scale: 1, duration: 0.45, ease: "expo.out" }, 0);
    tl.fromTo("#su-cam", { scale: 1, transformOrigin: "440px 650px" }, { scale: 1.5, duration: 0.55, ease: "power3.inOut" }, 1.2);${capIn('su', 1.6)}`)

S.claim = scene('claim', 1.8, '', `
    ${aurora()}
    <div class="title" style="left:0;right:0;top:470px;text-align:center;font-size:150px"><span id="cl-a">Turn it on.</span> <span id="cl-b" style="display:inline-block;color:#9fb3ff">Play.</span></div>`, `
    tl.fromTo("#cl-a", { opacity: 0, filter: "blur(10px)" }, { opacity: 1, filter: "blur(0px)", duration: 0.35, ease: "expo.out" }, 0.05);
    tl.fromTo("#cl-b", { opacity: 0, scale: 1.4 }, { opacity: 1, scale: 1, duration: 0.35, ease: "expo.out" }, 0.55);`)

S.end = scene('end', 4, '', `
    <video id="end-gem" class="clip shot" src="assets/gem.mp4" data-start="0" data-duration="3.2" data-media-start="0" data-track-index="0" muted playsinline style="object-fit:cover"></video>
    <img id="end-hold" class="clip shot" src="assets/gem-hold.png" alt="" data-start="3.2" data-duration="0.8" data-track-index="0" />
    <div id="end-cta" class="kick" style="left:0;right:0;top:962px;text-align:center;color:#c9d2f0">For Bazzite and Windows</div>`, `
    tl.fromTo("#end-cta", { opacity: 0, clipPath: "inset(0 50% 0 50%)" }, { opacity: 1, clipPath: "inset(0 0% 0 0%)", duration: 0.45, ease: "expo.out" }, 2.0);`)

for (const [k, v] of Object.entries(S)) fs.writeFileSync(`compositions/${k}.html`, v)
console.log('scenes:', Object.keys(S).join(', '))
