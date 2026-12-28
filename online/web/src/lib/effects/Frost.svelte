<!-- Frost on a bubble: wipe it away with the finger or the mouse; a tap (or Enter) clears it at once. -->
<script lang="ts">
  import { mt } from "../media/medialang";

  let { onready, ondone }: { onready: () => void; ondone: () => void } = $props();
  let gone = $state(false);

  function frost(c: HTMLCanvasElement) {
    const w = (c.width = Math.max(1, c.clientWidth)), h = (c.height = Math.max(1, c.clientHeight));
    const x = c.getContext("2d")!;
    let n = 7;
    const rnd = () => ((n = (n * 16807) % 2147483647) / 2147483647);
    const g = x.createLinearGradient(0, 0, w, h);
    g.addColorStop(0, "#dbe6fb"); g.addColorStop(0.5, "#a9bbe0"); g.addColorStop(1, "#c6d3f2");
    x.fillStyle = g; x.fillRect(0, 0, w, h);
    // ice ferns growing in from the edges
    x.strokeStyle = "#fff"; x.lineCap = "round";
    const fern = (px: number, py: number, a: number, len: number, depth: number) => {
      const ex = px + Math.cos(a) * len, ey = py + Math.sin(a) * len;
      x.globalAlpha = 0.35 + depth * 0.18; x.lineWidth = depth * 0.6;
      x.beginPath(); x.moveTo(px, py); x.lineTo(ex, ey); x.stroke();
      if (depth < 2) return;
      for (const at of [0.35, 0.65]) for (const side of [-1, 1]) fern(px + (ex - px) * at, py + (ey - py) * at, a + side * 1.05, len * 0.45, depth - 1);
      fern(ex, ey, a + (rnd() - 0.5) * 0.5, len * 0.6, depth - 1);
    };
    for (let i = 0; i < Math.round((w + h) / 34); i++) {
      const top = i % 2 === 0, px = rnd() * w, py = rnd() * h;
      if (top) fern(px, i % 4 ? h : 0, i % 4 ? -1.57 + (rnd() - 0.5) : 1.57 + (rnd() - 0.5), 10 + rnd() * 12, 3);
      else fern(i % 4 === 1 ? 0 : w, py, i % 4 === 1 ? (rnd() - 0.5) : 3.14 + (rnd() - 0.5), 10 + rnd() * 14, 3);
    }
    x.globalAlpha = 0.8; x.fillStyle = "#fff";
    for (let i = 0; i < (w * h) / 90; i++) x.fillRect(rnd() * w, rnd() * h, 1, 1);
    x.globalAlpha = 1; x.font = "700 14px system-ui, sans-serif"; x.textAlign = "center"; x.textBaseline = "middle";
    // the label on a patch of its own, so that the ferns never run through it
    const label = mt("fx.wipe"), wide = Math.min(w - 8, x.measureText(label).width + 24);
    x.fillStyle = "rgba(255,255,255,.92)"; x.beginPath(); x.roundRect((w - wide) / 2, h / 2 - 13, wide, 26, 13); x.fill();
    x.fillStyle = "#0b1030"; x.fillText(label, w / 2, h / 2 + 0.5, wide - 16);
    onready();

    // which squares have been wiped: enough of them and the rest goes by itself
    const cols = Math.ceil(w / 16), rows = Math.ceil(h / 16), open = new Set<number>();
    let last: [number, number] | null = null, start: [number, number] | null = null, moved = false;
    const at = (e: PointerEvent): [number, number] => { const r = c.getBoundingClientRect(); return [((e.clientX - r.left) / r.width) * w, ((e.clientY - r.top) / r.height) * h]; };
    const wipe = (to: [number, number]) => {
      x.globalCompositeOperation = "destination-out"; x.strokeStyle = "rgba(0,0,0,.92)"; x.lineWidth = 34; x.lineJoin = "round";
      x.beginPath(); x.moveTo(...(last ?? to)); x.lineTo(to[0] + 0.1, to[1]); x.stroke();
      const [ax, ay] = last ?? to;
      for (let t = 0; t <= 1; t += 0.2) {
        const px = ax + (to[0] - ax) * t, py = ay + (to[1] - ay) * t;
        for (const dy of [-10, 0, 10]) if (py + dy >= 0 && py + dy < h && px >= 0 && px < w) open.add(Math.floor((py + dy) / 16) * cols + Math.floor(px / 16));
      }
      last = to;
      if (open.size > cols * rows * 0.6) done();
    };
    const move = (e: PointerEvent) => {
      if (e.pointerType === "mouse" && !e.buttons) { start = null; last = null; return; }
      const p = at(e);
      if (start && Math.hypot(p[0] - start[0], p[1] - start[1]) > 6) moved = true;
      if (moved) wipe(p);
    };
    const down = (e: PointerEvent) => { start = at(e); last = start; moved = false; };
    const click = (e: MouseEvent) => { if (!moved || e.detail === 0) done(); };
    const host = c.parentElement!;
    host.addEventListener("pointerdown", down); host.addEventListener("pointermove", move); host.addEventListener("click", click);
    return { destroy() { host.removeEventListener("pointerdown", down); host.removeEventListener("pointermove", move); host.removeEventListener("click", click); } };
  }
  function done() {
    if (gone) return;
    gone = true;
    setTimeout(ondone, 450);
  }
</script>

<button type="button" class="frost" class:gone aria-label={mt("fx.reveal")}><canvas use:frost></canvas></button>

<style>
  .frost { position: absolute; inset: 0; width: 100%; padding: 0; border-radius: 20px; overflow: hidden; touch-action: pan-y; transition: opacity 0.45s ease; }
  .frost.gone { opacity: 0; }
  canvas { display: block; width: 100%; height: 100%; }
</style>
