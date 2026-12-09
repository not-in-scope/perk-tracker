const DAY_MS = 86400000;
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

const pad = (n) => String(n).padStart(2, '0');
const isLeap = (y) => (y % 4 === 0 && y % 100 !== 0) || y % 400 === 0;

export function parseDate(iso) {
  const [y, m, d] = iso.split('-').map(Number);
  return { y, m, d };
}

export function toIso(y, m, d) {
  return `${y}-${pad(m)}-${pad(d)}`;
}

function toUtc(iso) {
  const { y, m, d } = parseDate(iso);
  return Date.UTC(y, m - 1, d);
}

export function addDays(iso, n) {
  return new Date(toUtc(iso) + n * DAY_MS).toISOString().slice(0, 10);
}

export function daysBetween(from, to) {
  return Math.round((toUtc(to) - toUtc(from)) / DAY_MS);
}

export function addYears(iso, n) {
  const { y, m, d } = parseDate(iso);
  const day = m === 2 && d === 29 && !isLeap(y + n) ? 28 : d;
  return toIso(y + n, m, day);
}

export function prettyDate(iso) {
  const { m, d } = parseDate(iso);
  return `${MONTHS[m - 1]} ${d}`;
}

// Omit timeZone to use the device's zone.
export function todayIso(timeZone, now = new Date()) {
  const options = { year: 'numeric', month: '2-digit', day: '2-digit' };
  if (timeZone) options.timeZone = timeZone;
  const parts = new Intl.DateTimeFormat('en-US', options).formatToParts(now);
  const get = (type) => parts.find((p) => p.type === type).value;
  return `${get('year')}-${get('month')}-${get('day')}`;
}

// anniversary is 'MM-DD'. Returns null for rolling credits.
export function currentPeriod(perk, today, anniversary = '01-01') {
  const { y, m } = parseDate(today);

  if (perk.period === 'rolling') return null;

  if (perk.period === 'monthly') {
    const lastDay = new Date(Date.UTC(y, m, 0)).getUTCDate();
    return { key: `${y}-${pad(m)}`, start: toIso(y, m, 1), end: toIso(y, m, lastDay) };
  }

  if (perk.period === 'semiannual') {
    return m <= 6
      ? { key: `${y}-H1`, start: toIso(y, 1, 1), end: toIso(y, 6, 30) }
      : { key: `${y}-H2`, start: toIso(y, 7, 1), end: toIso(y, 12, 31) };
  }

  if (perk.period === 'annual') {
    if (perk.anchor !== 'anniversary') {
      return { key: `${y}`, start: toIso(y, 1, 1), end: toIso(y, 12, 31) };
    }
    const [am, ad] = anniversary.split('-').map(Number);

    // A Feb 29 anniversary falls on Feb 28 in years without a leap day.
    const startIn = (year) => toIso(year, am, am === 2 && ad === 29 && !isLeap(year) ? 28 : ad);

    const startYear = today >= startIn(y) ? y : y - 1;
    return {
      key: `CY${startYear}`,
      start: startIn(startYear),
      end: addDays(startIn(startYear + 1), -1),
    };
  }

  throw new Error(`Unknown period: ${perk.period}`);
}
