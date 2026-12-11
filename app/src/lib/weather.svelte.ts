// Real weather for a city the person picks, from Open-Meteo: free, no account and no key. Only the
// city's position is sent, never anything about the person or this PC. Nothing is asked until a city is set.
import { app, gs, setG } from './state.svelte'

export type City = { name: string; region: string; lat: number; lon: number }
export type Hour = { at: number; temp: number; code: number; day: boolean; rain: number }
export type Day = { at: number; min: number; max: number; code: number; rain: number }
export type Weather = { temp: number; feels: number; code: number; day: boolean; wind: number; humidity: number; hours: Hour[]; days: Day[]; sunrise: string; sunset: string }
export const wx = $state({ now: null as Weather | null, failed: false, at: 0, key: '' })

export const city = (): City | null => { try { return JSON.parse(gs('wx_city', 'null')) } catch { return null } }
export const weatherOn = () => gs('wx_on', 'true') === 'true'
const US = ['US', 'LR', 'MM', 'BS', 'BZ', 'KY', 'PW']
export const unit = () => { const u = gs('wx_unit', 'auto'); return u !== 'auto' ? u : US.includes((navigator.language.split('-')[1] ?? '').toUpperCase()) ? 'f' : 'c' }
/** Degrees the way the person reads them. */
export const deg = (c: number) => `${Math.round(unit() === 'f' ? c * 1.8 + 32 : c) || 0}\u00b0`
export const wind = (k: number) => unit() === 'f' ? `${Math.round(k * 0.621)} mph` : `${Math.round(k)} km/h`

/** A WMO weather code as words and an icon. */
export function sky(code: number, day = true): { text: string; icon: string } {
  if (code === 0) return { text: day ? 'Sunny' : 'Clear night', icon: day ? 'sun' : 'moon' }
  if (code === 1) return { text: 'Mostly clear', icon: day ? 'sun' : 'moon' }
  if (code === 2) return { text: 'Partly cloudy', icon: day ? 'suncloud' : 'mooncloud' }
  if (code === 3) return { text: 'Cloudy', icon: 'cloud' }
  if (code === 45 || code === 48) return { text: 'Fog', icon: 'fog' }
  if (code >= 51 && code <= 57) return { text: 'Drizzle', icon: 'drizzle' }
  if (code === 61 || code === 80) return { text: 'Light rain', icon: 'rain' }
  if (code === 63 || code === 81) return { text: 'Rain', icon: 'rain' }
  if (code === 65 || code === 82) return { text: 'Heavy rain', icon: 'rain' }
  if (code === 66 || code === 67) return { text: 'Freezing rain', icon: 'rain' }
  if (code === 71 || code === 85) return { text: 'Light snow', icon: 'snow' }
  if (code === 73 || code === 77) return { text: 'Snow', icon: 'snow' }
  if (code === 75 || code === 86) return { text: 'Heavy snow', icon: 'snow' }
  if (code >= 95) return { text: 'Thunderstorm', icon: 'storm' }
  return { text: 'Cloudy', icon: 'cloud' }
}

async function ask(url: string) {
  const r = await fetch(url, { signal: AbortSignal.timeout(12000), referrerPolicy: 'no-referrer', credentials: 'omit' })
  if (!r.ok) throw new Error(String(r.status))
  return r.json()
}

export async function findCity(name: string): Promise<City[]> {
  const j = await ask(`https://geocoding-api.open-meteo.com/v1/search?count=6&language=${app.lang}&name=${encodeURIComponent(name)}`)
  return (j.results ?? []).map((r: any) => ({ name: r.name, region: [r.admin1, r.country].filter((v, i, a) => v && v !== r.name && a.indexOf(v) === i).join(', '), lat: +r.latitude.toFixed(2), lon: +r.longitude.toFixed(2) }))
}

let busy = ''
export async function loadWeather(force = false) {
  const c = city()
  if (!c || !weatherOn() || app.offline) return
  const key = `${c.lat},${c.lon}`
  if (busy === key) return
  if (!force && wx.key === key && wx.now && Date.now() - wx.at < 20 * 60000) return
  busy = key
  try {
    const j = await ask(`https://api.open-meteo.com/v1/forecast?latitude=${c.lat}&longitude=${c.lon}&timezone=auto&timeformat=unixtime&forecast_days=6&forecast_hours=25`
      + '&current=temperature_2m,apparent_temperature,relative_humidity_2m,is_day,weather_code,wind_speed_10m'
      + '&hourly=temperature_2m,weather_code,is_day,precipitation_probability'
      + '&daily=weather_code,temperature_2m_max,temperature_2m_min,precipitation_probability_max,sunrise,sunset')
    if (busy !== key) return // another city was picked meanwhile
    // times are shown as they are in that city, not on this PC
    const shift = (j.utc_offset_seconds ?? 0), clock = (s: number) => new Date((s + shift) * 1000).toISOString().slice(11, 16)
    wx.now = {
      temp: j.current.temperature_2m, feels: j.current.apparent_temperature, code: j.current.weather_code, day: !!j.current.is_day,
      wind: j.current.wind_speed_10m, humidity: j.current.relative_humidity_2m,
      hours: j.hourly.time.map((t: number, i: number) => ({ at: t + shift, temp: j.hourly.temperature_2m[i], code: j.hourly.weather_code[i], day: !!j.hourly.is_day[i], rain: j.hourly.precipitation_probability?.[i] ?? 0 })),
      days: j.daily.time.map((t: number, i: number) => ({ at: t + shift, min: j.daily.temperature_2m_min[i], max: j.daily.temperature_2m_max[i], code: j.daily.weather_code[i], rain: j.daily.precipitation_probability_max?.[i] ?? 0 })),
      sunrise: clock(j.daily.sunrise[0]), sunset: clock(j.daily.sunset[0]),
    }
    wx.at = Date.now(); wx.key = key; wx.failed = false
  } catch { if (busy === key) { wx.failed = true; if (wx.key !== key) wx.now = null } }
  if (busy === key) busy = ''
}

export async function setCity(c: City | null) {
  wx.now = null; wx.key = ''
  await setG('wx_city', JSON.stringify(c))
  await loadWeather(true)
}
