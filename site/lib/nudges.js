import { addDays, parseDate, prettyDate, toIso } from './periods.js';
import { allStatuses, money } from './perks.js';

function nudgesFor(status) {
  if (status.rolling || status.remaining <= 0) return [];

  const { perk, period, remaining } = status;
  const title = `Use ${money(remaining)} ${perk.name} by ${prettyDate(period.end)}`;
  const nudge = (date, label) => ({ date, title, tag: `perk-tracker:${perk.id}:${period.key}:${label}` });

  if (perk.period === 'monthly') {
    const { y, m } = parseDate(period.start);
    return [nudge(toIso(y, m, 24), '24th')];
  }
  return [nudge(addDays(period.end, -30), '30d'), nudge(addDays(period.end, -7), '7d')];
}

// create lists nudges dated from today through today + windowDays.
// clearPrefixes lists tag prefixes whose calendar events should be deleted.
export function planNudges(catalog, vault, today, windowDays = 8) {
  const statuses = allStatuses(catalog, vault, today);
  const last = addDays(today, windowDays);

  const create = statuses
    .flatMap(nudgesFor)
    .filter((n) => n.date >= today && n.date <= last)
    .sort((a, b) => a.date.localeCompare(b.date) || a.tag.localeCompare(b.tag));

  const clearPrefixes = statuses
    .filter((s) => !s.rolling && s.remaining <= 0)
    .map((s) => `perk-tracker:${s.perk.id}:${s.period.key}:`);

  return { create, clearPrefixes };
}
