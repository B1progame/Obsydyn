// Generated picture for demo calls: slow drifting light and an initial, drawn on a canvas. No camera, no network.

const running = new Set<() => void>();
let timer: ReturnType<typeof setInterval> | undefined;

function loop() {
  if (!timer) timer = setInterval(() => running.forEach((draw) => draw()), 66);
}

export function fakeStream(label: string, hue: number, screen = false): MediaStream {
  const c = document.createElement("canvas");
  c.width = 640; c.height = 360;
  const x = c.getContext("2d")!;
  const still = matchMedia("(prefers-reduced-motion: reduce)").matches;
  let f = hue;
  const draw = () => {
    f += still ? 0 : 1;
    x.fillStyle = `hsl(${hue} 18% 9%)`;
    x.fillRect(0, 0, 640, 360);
    if (screen) {
      // a shared "game": horizon and drifting blocks
      x.fillStyle = `hsl(${hue} 25% 16%)`;
      x.fillRect(0, 230, 640, 130);
      for (let i = 0; i < 7; i++) {
        x.fillStyle = `hsl(${hue + i * 6} 45% ${30 + i * 4}%)`;
        x.fillRect(((i * 120 + f * (2 + (i % 3))) % 760) - 80, 190 - (i % 3) * 38, 56, 40 + (i % 3) * 38);
      }
    } else {
      const g = x.createRadialGradient(320 + Math.sin(f / 40) * 110, 120 + Math.cos(f / 55) * 50, 20, 320, 180, 380);
      g.addColorStop(0, `hsl(${hue} 45% 34%)`);
      g.addColorStop(1, `hsl(${hue} 30% 8%)`);
      x.fillStyle = g;
      x.fillRect(0, 0, 640, 360);
      const bob = Math.sin(f / 18) * 4;
      x.fillStyle = "rgba(255,255,255,.14)";
      x.beginPath(); x.arc(320, 150 + bob, 58, 0, Math.PI * 2); x.fill();
      x.beginPath(); x.ellipse(320, 330 + bob, 130, 92, 0, 0, Math.PI * 2); x.fill();
      x.fillStyle = "rgba(255,255,255,.92)";
      x.font = "600 54px Inter, system-ui, sans-serif";
      x.textAlign = "center"; x.textBaseline = "middle";
      x.fillText(label.slice(0, 1).toUpperCase(), 320, 152 + bob);
    }
  };
  draw();
  running.add(draw);
  loop();
  const s = c.captureStream(15);
  const track = s.getVideoTracks()[0];
  const stop = track.stop.bind(track);
  track.stop = () => { running.delete(draw); stop(); if (!running.size) { clearInterval(timer); timer = undefined; } };
  return s;
}
