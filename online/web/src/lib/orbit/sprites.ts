// Two small painted pictures that Pendel borrows from here.
const make = (w: number, h: number) => { const c = document.createElement("canvas"); c.width = w; c.height = h; return c; };
function radial(g: CanvasRenderingContext2D, x: number, y: number, r0: number, x1: number, y1: number, r1: number, stops: [number, string][]) {
  const k = g.createRadialGradient(x, y, r0, x1, y1, r1);
  for (const [at, color] of stops) k.addColorStop(at, color);
  return k;
}
const FACETS: [string, string, string][] = [
  ["10,40 30,22 38,40", "#6f8dff", "#2b3fa8"], ["30,22 50,40 38,40", "#b4c6ff", "#4e6dff"], ["30,22 70,22 50,40", "#eef2ff", "#9fb3ff"],
  ["70,22 62,40 50,40", "#d9b8ff", "#7d54e8"], ["70,22 90,40 62,40", "#c18bff", "#5a2fc2"], ["10,40 34,40 50,86", "#28b6ea", "#16358f"],
  ["34,40 50,40 50,86", "#7ad8ff", "#3b6cf0"], ["50,40 66,40 50,86", "#9d8cff", "#4a35c9"], ["66,40 90,40 50,86", "#e08cff", "#7a2ec0"],
];

export function glow(rgb: string, strength: number) {
  const c = make(128, 128), g = c.getContext("2d")!;
  g.fillStyle = radial(g, 64, 64, 0, 64, 64, 64, [[0, `rgba(${rgb},${strength})`], [0.35, `rgba(${rgb},${strength * 0.38})`], [1, `rgba(${rgb},0)`]]);
  g.fillRect(0, 0, 128, 128);
  return c;
}
export function gemPicture() {
  const c = make(192, 192), g = c.getContext("2d")!;
  g.translate(96, 96); g.scale(1.9, 1.9); g.translate(-50, -52);
  const trace = (points: string) => { g.beginPath(); points.split(" ").forEach((p, i) => { const [x, y] = p.split(",").map(Number); if (i) g.lineTo(x, y); else g.moveTo(x, y); }); g.closePath(); };
  for (const [points, a, b] of FACETS) {
    const xs = points.split(" ").map((p) => +p.split(",")[0]), ys = points.split(" ").map((p) => +p.split(",")[1]);
    const k = g.createLinearGradient(Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys));
    k.addColorStop(0, a); k.addColorStop(1, b);
    trace(points); g.fillStyle = k; g.fill();
    g.strokeStyle = "rgba(255,255,255,0.6)"; g.lineWidth = 1; g.lineJoin = "round"; g.stroke();
  }
  return c;
}
