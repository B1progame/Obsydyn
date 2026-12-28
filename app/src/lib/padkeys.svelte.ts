// A text box of a page, typed with a controller: A on it brings the on-screen keys (PadText.svelte).
export const padText = $state({ el: null as HTMLInputElement | null })

/** true: the field is a line of text and the keys come up for it */
export function padType(el: Element | null) {
  if (!(el instanceof HTMLInputElement) || !['text', 'search', 'url', 'email'].includes(el.type) || el.readOnly) return false
  padText.el = el
  return true
}
