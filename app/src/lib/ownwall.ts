// Keeps a picture as the profile's own background: made smaller, and measured so text stays readable.
import { setP, toast } from './state.svelte'
import { brightLevel } from './wallcontrast'

export async function setOwnWall(src: string): Promise<boolean> {
  const img = new Image()
  img.src = src
  try { await img.decode() } catch { toast('That picture cannot be opened'); return false }
  // 2560 wide is sharp on a 4K TV and stays small enough to keep with the profile
  const s = Math.min(1, 2560 / img.naturalWidth)
  const cv = document.createElement('canvas')
  cv.width = Math.round(img.naturalWidth * s); cv.height = Math.round(img.naturalHeight * s)
  cv.getContext('2d')!.drawImage(img, 0, 0, cv.width, cv.height)
  const small = document.createElement('canvas')
  small.width = 64; small.height = 36
  const x = small.getContext('2d')!
  x.drawImage(cv, 0, 0, 64, 36)
  await setP('wall_pic_lum', String(brightLevel(x.getImageData(0, 0, 64, 36).data)))
  await setP('wall_pic', cv.toDataURL('image/jpeg', 0.82))
  return true
}
