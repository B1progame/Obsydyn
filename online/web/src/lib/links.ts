// Web addresses in a message become links. Only http and https, only where the text itself is the address,
// and nothing is ever fetched to look at it. What is shown names the host one really goes to.

export interface Part { text: string; href?: string }

export function linkParts(body: string): Part[] {
  const parts: Part[] = [];
  let done = 0;
  for (const m of body.matchAll(/https?:\/\/[^\s<>"']+/gi)) {
    // the full stop or bracket after an address belongs to the sentence
    let raw = m[0].replace(/[.,;:!?…“”»«]+$/, "");
    while (raw.endsWith(")") && raw.split("(").length < raw.split(")").length) raw = raw.slice(0, -1);
    let url: URL;
    try { url = new URL(raw); } catch { continue; }
    // "https://bank.example@evil.example" reads like the bank and is not
    if (url.username || url.password) continue;
    // letters that only look like others turn into xn--…: then the real form is shown
    const typed = raw.slice(raw.indexOf("//") + 2).split(/[/?#]/)[0].toLowerCase();
    if (m.index > done) parts.push({ text: body.slice(done, m.index) });
    parts.push({ text: typed === url.host ? raw : url.href, href: url.href });
    done = m.index + raw.length;
  }
  if (done < body.length) parts.push({ text: body.slice(done) });
  return parts;
}
