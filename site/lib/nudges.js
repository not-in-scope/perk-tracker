import { addDays, parseDate, prettyDate, toIso } from './periods.js';
import { allStatuses, money } from './perks.js';

function nudgesFor(status) {
  if (status.rolling || status.remaining <= 0) return [];

  const { perk, period, remaining } = status;
  const title = `Use ${money(remaining)} ${perk.name} by ${prettyDate(period.end)}`;
  const nudge = (date, label) => ({ date, title, tag: `perk-tracker:${perk.id}:${period.end}:${label}` });

  if (perk.period === 'monthly') {
    const { y, m } = parseDate(period.start);
    return [nudge(toIso(y, m, 24), '24th')];
  }
  return [nudge(addDays(period.end, -30), '30d'), nudge(addDays(period.end, -7), '7d')];
}

// create lists nudges dated from today through today + windowDays.
// keep lists the tags of nudges dated from today through today + keepDays.
// A calendar event in that range whose tag is missing from keep should be deleted.
export function planNudges(catalog, vault, today, windowDays = 8, keepDays = 40) {
  const nudges = allStatuses(catalog, vault, today).flatMap(nudgesFor);
  const through = (days) => {
    const last = addDays(today, days);
    return nudges.filter((n) => n.date >= today && n.date <= last);
  };

  const create = through(windowDays)
    .sort((a, b) => a.date.localeCompare(b.date) || a.tag.localeCompare(b.tag));

  const keep = through(keepDays).map((n) => n.tag).sort();

  return { create, keep };
}
