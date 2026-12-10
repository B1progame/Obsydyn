/** On a picture that fails to load: try the smaller one, and if that fails too, hide it so the
 *  placeholder behind it shows instead of a broken-image icon. */
export function fallback(img: HTMLImageElement, small?: string) {
  let alt = small
  const bad = () => {
    if (alt && img.src !== alt) { img.src = alt; alt = undefined; return }
    img.style.visibility = 'hidden'
  }
  img.addEventListener('error', bad)
  return { update(s?: string) { alt = s; img.style.visibility = '' }, destroy() { img.removeEventListener('error', bad) } }
}
