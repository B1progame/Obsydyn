// What this system can do with windows (Linux differs by desktop): asked once, so only that is offered.
import { api } from './api'

export const desk = $state({ borderless: false, screentime: true })
api.desktopCaps().then(c => Object.assign(desk, c)).catch(() => {})
