// The picture behind Home: only ever one. The one before greys out and goes, then the game selected last comes.
export type Layer = { id: string; key: number; fade: '' | 'in' | 'out' }

/** The layers after `id` ('' for a place without a picture) has been chosen. A picture on screen leaves first;
 *  the new one waits for `settle`. */
export function push(layers: Layer[], id: string, key: number): Layer[] {
  const top = layers.at(-1)
  if (!top) return id ? [{ id, key, fade: 'in' }] : layers
  // back to the picture that is just leaving: it comes back
  if (top.id === id) return top.fade === 'out' ? [{ ...top, fade: 'in' }] : layers
  return top.fade === 'out' ? layers : [{ ...top, fade: 'out' }]
}

/** The old picture is gone: the game wanted now comes in, or nothing. */
export function settle(layers: Layer[], id: string, key: number): Layer[] {
  const top = layers.at(-1)
  if (!top || top.fade === 'out') return id ? [{ id, key, fade: 'in' }] : []
  return layers
}
