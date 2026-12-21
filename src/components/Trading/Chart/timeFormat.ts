import { TickMarkType } from 'lightweight-charts'

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']
const pad = (n: number) => String(n).padStart(2, '0')

const parts = (seconds: number, utc: boolean) => {
  const d = new Date(seconds * 1000)
  return utc
    ? {
        y: d.getUTCFullYear(),
        mo: d.getUTCMonth(),
        d: d.getUTCDate(),
        h: d.getUTCHours(),
        mi: d.getUTCMinutes()
      }
    : { y: d.getFullYear(), mo: d.getMonth(), d: d.getDate(), h: d.getHours(), mi: d.getMinutes() }
}

/** Axis labels in UTC or the viewer's local time (lightweight-charts is UTC-only by default). */
export const tickMark = (utc: boolean) => (time: number, type: TickMarkType) => {
  const p = parts(time, utc)
  if (type === TickMarkType.Year) return String(p.y)
  if (type === TickMarkType.Month) return MONTHS[p.mo]
  if (type === TickMarkType.DayOfMonth) return String(p.d)
  return `${pad(p.h)}:${pad(p.mi)}`
}

/** Crosshair label: "6 Dec '26 14:00". */
export const crosshairTime = (utc: boolean) => (time: number) => {
  const p = parts(time, utc)
  return `${p.d} ${MONTHS[p.mo]} '${String(p.y).slice(2)} ${pad(p.h)}:${pad(p.mi)}`
}
