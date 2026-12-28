// The pictures behind Home: never more than two, the game selected last always on top.
export type Layer = { id: string; key: number; fade: '' | 'in' | 'out' }

/** The layers after `id` ('' for a place without a picture) has been chosen. A crossfade that is still running is
 *  cut off cleanly: its newer picture becomes the solid one underneath, everything older goes. */
export function push(layers: Layer[], id: string, key: number): Layer[] {
  const top = layers.at(-1)
  if (!id) return top && top.fade !== 'out' ? [{ ...top, fade: 'out' }] : layers
  if (top && top.id === id && top.fade !== 'out') return layers
  const under: Layer[] = top ? [{ ...top, fade: '' }] : []
  return [...under, { id, key, fade: top ? 'in' : '' }]
}

/** The layers once the fade is over. */
export function settle(layers: Layer[]): Layer[] {
  const top = layers.at(-1)
  return !top || top.fade === 'out' ? [] : [{ ...top, fade: '' }]
}
