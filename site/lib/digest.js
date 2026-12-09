import { parseDate, prettyDate } from './periods.js';
import { allStatuses, feeCaptured, money } from './perks.js';

export function digestDue(today) {
  const { d } = parseDate(today);
  return d >= 20 && d <= 26;
}

export function buildDigest(catalog, vault, today) {
  const statuses = allStatuses(catalog, vault, today);
  const unused = statuses
    .filter((s) => !s.rolling && s.remaining > 0)
    .sort((a, b) => a.daysLeft - b.daysLeft || a.perk.name.localeCompare(b.perk.name));
  const available = statuses.filter((s) => s.rolling && s.available);
  const fee = feeCaptured(catalog, vault, today);

  const lines = [`Unused credits as of ${prettyDate(today)}`, ''];

  if (unused.length === 0) lines.push('Every credit in its current period is used.');
  for (const s of unused) {
    lines.push(`- ${s.perk.name}: ${money(s.remaining)} left, use by ${prettyDate(s.period.end)} (${s.daysLeft} ${s.daysLeft === 1 ? 'day' : 'days'})`);
  }

  if (available.length > 0) {
    lines.push('', 'Available when needed');
    for (const s of available) lines.push(`- ${s.perk.name}: ${money(s.perk.amount)}`);
  }

  lines.push('', `Used this card year: ${money(fee.captured)}. Annual fee: ${money(fee.fee)}.`);

  return {
    subject: `Perk tracker: ${unused.length} unused credit${unused.length === 1 ? '' : 's'}`,
    body: lines.join('\n'),
  };
}
