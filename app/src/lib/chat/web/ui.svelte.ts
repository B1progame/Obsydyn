/** less motion: asked for by Windows, or switched on in Obsydyn's settings (data-motion on the stage) */
export const calm = () => typeof matchMedia !== 'undefined' && (matchMedia('(prefers-reduced-motion: reduce)').matches || (typeof document !== 'undefined' && !!document.querySelector('[data-motion="reduced"]')))
