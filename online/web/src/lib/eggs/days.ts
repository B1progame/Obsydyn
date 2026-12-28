/** which greeting belongs to this moment, if any */
export function greetingFor(d: Date): "newyear" | "xmas" | "midnight" | null {
  if (d.getMonth() === 0 && d.getDate() === 1) return "newyear";
  if (d.getMonth() === 11 && d.getDate() === 24) return "xmas";
  return d.getHours() === 0 && d.getMinutes() === 0 ? "midnight" : null;
}
