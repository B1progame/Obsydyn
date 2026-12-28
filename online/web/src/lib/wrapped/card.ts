// The share picture, drawn in the browser: 1080 x 1920, only the own name, the year and figures.
import type { Year } from "./data";

export interface CardText { title: string; name: string; year: string; hours: string; hoursLabel: string; topLabel: string; top: { name: string; value: string }[]; stats: { label: string; value: string }[] }

const FACETS: [number[], string][] = [
  [[10, 40, 30, 22, 38, 40], "#4e6dff"], [[30, 22, 50, 40, 38, 40], "#8aa4ff"], [[30, 22, 70, 22, 50, 40], "#dfe6ff"], [[70, 22, 62, 40, 50, 40], "#a67cf2"], [[70, 22, 90, 40, 62, 40], "#8a4fe0"],
  [[10, 40, 34, 40, 50, 86], "#2178c4"], [[34, 40, 50, 40, 50, 86], "#57b4f5"], [[50, 40, 66, 40, 50, 86], "#7260e8"], [[66, 40, 90, 40, 50, 86], "#b458e6"],
];

function fit(x: CanvasRenderingContext2D, text: string, max: number) {
  if (x.measureText(text).width <= max) return text;
  let s = [...text];
  while (s.length && x.measureText(s.join("") + "…").width > max) s = s.slice(0, -1);
  return s.join("") + "…";
}

export function drawCard(t: CardText, accent: string): HTMLCanvasElement {
  const W = 1080, H = 1920, cv = document.createElement("canvas");
  cv.width = W; cv.height = H;
  const x = cv.getContext("2d")!;
  const font = (size: number, weight = 400) => { x.font = `${weight} ${size}px Inter, "Segoe UI", system-ui, sans-serif`; };
  x.fillStyle = "#07080c"; x.fillRect(0, 0, W, H);
  for (const [cx, cy, r, color] of [[240, 140, 900, accent], [960, 1500, 800, "#2b7f9e"]] as const) {
    const g = x.createRadialGradient(cx, cy, 0, cx, cy, r);
    g.addColorStop(0, color); g.addColorStop(1, "transparent");
    x.globalAlpha = 0.26; x.fillStyle = g; x.fillRect(0, 0, W, H);
  }
  x.globalAlpha = 1;
  for (const [p, color] of FACETS) {
    x.beginPath();
    for (let i = 0; i < p.length; i += 2) x.lineTo(70 + p[i] * 1.3, 40 + p[i + 1] * 1.3);
    x.closePath(); x.fillStyle = color; x.fill();
  }
  x.textBaseline = "alphabetic";
  x.fillStyle = "#f3f4f8"; font(40, 600); x.fillText(t.title, 230, 128);
  if (t.name) { x.fillStyle = "#b3b7c4"; font(30); x.fillText(fit(x, t.name, 770), 230, 172); }
  x.fillStyle = "#b3b7c4"; font(54, 500); x.fillText(t.year, 80, 340);
  x.fillStyle = "#f3f4f8"; font(300, 700); x.fillText(t.hours, 66, 610, 940);
  x.fillStyle = accent; font(48, 600); x.fillText(fit(x, t.hoursLabel, 920), 80, 690);
  const panel = (y: number, h: number) => { x.beginPath(); x.roundRect(60, y, 960, h, 44); x.fillStyle = "rgba(255,255,255,0.055)"; x.fill(); x.strokeStyle = "rgba(255,255,255,0.14)"; x.lineWidth = 2; x.stroke(); };
  if (t.top.length) {
    panel(780, 150 + t.top.length * 165);
    x.fillStyle = "#b3b7c4"; font(34, 500); x.fillText(t.topLabel, 110, 860);
    t.top.forEach((g, i) => {
      const y = 985 + i * 165;
      x.fillStyle = accent; font(54, 700); x.fillText(String(i + 1), 110, y);
      x.fillStyle = "#f3f4f8"; font(46, 600); x.fillText(fit(x, g.name, 780), 190, y - 8);
      x.fillStyle = "#9da2b2"; font(30); x.fillText(g.value, 190, y + 36);
    });
  }
  const stats = t.stats.slice(0, 2);
  const low = t.top.length ? 970 + t.top.length * 165 : 780;
  stats.forEach((s, i) => {
    const w = stats.length === 1 ? 960 : 465, left = 60 + i * (w + 30);
    x.beginPath(); x.roundRect(left, low, w, 220, 44); x.fillStyle = "rgba(255,255,255,0.055)"; x.fill(); x.strokeStyle = "rgba(255,255,255,0.14)"; x.stroke();
    x.fillStyle = "#f3f4f8"; font(66, 700); x.fillText(fit(x, s.value, w - 80), left + 44, low + 105);
    x.fillStyle = "#9da2b2"; font(30); x.fillText(fit(x, s.label, w - 80), left + 44, low + 170);
  });
  return cv;
}

/** Offers the picture to the phone's share sheet, or saves it. Says which it did. */
export async function sharePicture(cv: HTMLCanvasElement, name: string, year: Year["y"]): Promise<"shared" | "saved" | "cancelled" | "failed"> {
  const blob = await new Promise<Blob | null>((done) => cv.toBlob(done, "image/png"));
  if (!blob) return "failed";
  const file = new File([blob], name, { type: "image/png" });
  if (navigator.canShare?.({ files: [file] })) {
    try { await navigator.share({ files: [file], title: `Obsydyn Wrapped ${year}` }); return "shared"; }
    catch (e) { if ((e as Error).name === "AbortError") return "cancelled"; }
  }
  const a = document.createElement("a");
  a.href = URL.createObjectURL(blob);
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 30_000);
  return "saved";
}
