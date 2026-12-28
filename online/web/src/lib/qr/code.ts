// The sign-in QR code: drawing it, and accepting only our own link when one is read.
import qrcode from "qrcode-generator";

/** modules of a QR code as one SVG path; "H" survives the gem in the middle */
export function qrPath(text: string, level: "M" | "H" = "M") {
  const q = qrcode(0, level);
  q.addData(text);
  q.make();
  const n = q.getModuleCount();
  let d = "";
  for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) if (q.isDark(y, x)) d += `M${x} ${y}h1v1h-1z`;
  return { n, d };
}

/** The code in a read QR text, only for a link of this very site of the exact form /#/link/XXXX-XXXX. */
export function linkCode(text: string, origin: string): string | null {
  const head = origin + "/#/link/";
  if (!text.startsWith(head)) return null;
  const m = /^([A-Z0-9]{4})-?([A-Z0-9]{4})$/.exec(text.slice(head.length));
  return m ? `${m[1]}-${m[2]}` : null;
}
