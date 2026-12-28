// The whole page breaks like a pane and mends itself: copies of it, each cut to one splinter. Only a
// picture for a moment; the page underneath is not touched apart from being hidden while they fly.
type Pt = [number, number];

/** keep the side of the polygon that lies nearer to a than to b */
function cut(poly: Pt[], a: Pt, b: Pt): Pt[] {
  const side = (p: Pt) => (p[0] - (a[0] + b[0]) / 2) * (b[0] - a[0]) + (p[1] - (a[1] + b[1]) / 2) * (b[1] - a[1]);
  const out: Pt[] = [];
  poly.forEach((p, i) => {
    const q = poly[(i + 1) % poly.length], sp = side(p), sq = side(q);
    if (sp <= 0) out.push(p);
    if (sp * sq < 0) out.push([p[0] + ((q[0] - p[0]) * sp) / (sp - sq), p[1] + ((q[1] - p[1]) * sp) / (sp - sq)]);
  });
  return out;
}

/** the splinters of a w by h pane struck at (x, y): small near the knock, wide further out */
export function splinters(w: number, h: number, x: number, y: number, rnd: () => number = Math.random): Pt[][] {
  const seeds: Pt[] = [], far = Math.hypot(Math.max(x, w - x), Math.max(y, h - y));
  [[0.08, 4], [0.24, 5], [0.55, 6], [0.9, 7]].forEach(([d, n]) => {
    for (let i = 0; i < n; i++) {
      const a = ((i + rnd() * 0.6) / n) * Math.PI * 2;
      const p: Pt = [x + Math.cos(a) * d * far, y + Math.sin(a) * d * far];
      if (p[0] > 0 && p[0] < w && p[1] > 0 && p[1] < h) seeds.push(p);
    }
  });
  return seeds.map((a) => seeds.reduce<Pt[]>((poly, b) => (a === b ? poly : cut(poly, a, b)), [[0, 0], [w, 0], [w, h], [0, h]])).filter((p) => p.length > 2);
}

/** returns the function that puts everything back at once; it also runs by itself at the end */
export function shatterPage(root: HTMLElement, x: number, y: number, ms = 3300): () => void {
  const w = innerWidth, h = innerHeight, top = root.getBoundingClientRect().top;
  const layer = document.createElement("div");
  layer.setAttribute("aria-hidden", "true");
  layer.inert = true;
  layer.style.cssText = "position:fixed;inset:0;z-index:990;overflow:hidden;pointer-events:none;perspective:1100px";
  for (const poly of splinters(w, h, x, y)) {
    const shard = document.createElement("div"), copy = root.cloneNode(true) as HTMLElement;
    const cx = poly.reduce((s, p) => s + p[0], 0) / poly.length, cy = poly.reduce((s, p) => s + p[1], 0) / poly.length;
    copy.removeAttribute("id");
    copy.querySelectorAll("video, audio, iframe, script, .egg").forEach((e) => e.remove());
    copy.querySelectorAll("[id]").forEach((e) => { if (!e.closest("svg")) e.removeAttribute("id"); });
    copy.style.marginTop = `${top}px`;
    shard.style.cssText = `position:absolute;inset:0;overflow:hidden;background:var(--bg,#07070d);clip-path:polygon(${poly.map((p) => `${p[0]}px ${p[1]}px`).join(",")});transform-origin:${cx}px ${cy}px`;
    shard.append(copy);
    layer.append(shard);
    const d = Math.hypot(cx - x, cy - y) / Math.hypot(w, h), push = 0.08 + 0.5 * Math.random() * (1 - d);
    const away = `translate3d(${(cx - x) * push}px, ${(cy - y) * push + 30 * Math.random()}px, ${60 + 260 * Math.random()}px) rotateX(${(Math.random() - 0.5) * 70}deg) rotateY(${(Math.random() - 0.5) * 70}deg) rotateZ(${(Math.random() - 0.5) * 30}deg)`;
    shard.animate(
      [
        { transform: "none", offset: 0 },
        { transform: "none", offset: 0.08, easing: "cubic-bezier(0.1, 0.8, 0.2, 1)" },
        { transform: away, offset: 0.45, easing: "linear" },
        { transform: away, offset: 0.55, easing: "cubic-bezier(0.7, 0, 0.2, 1)" },
        { transform: "none", offset: 0.93 },
        { transform: "none", offset: 1 },
      ],
      { duration: ms, fill: "forwards" },
    );
  }
  const was = root.style.visibility;
  document.body.append(layer);
  // in the Home Screen app the page scrolls inside itself (.page), and a copy starts at the top
  const scrolled = root.querySelector(".page")?.scrollTop;
  if (scrolled) layer.querySelectorAll(".page").forEach((page) => { page.scrollTop = scrolled; });
  root.style.visibility = "hidden";
  const restore = () => { clearTimeout(timer); root.style.visibility = was; layer.remove(); };
  const timer = setTimeout(restore, ms);
  return restore;
}
