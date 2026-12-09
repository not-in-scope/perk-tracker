import { addYears, currentPeriod, daysBetween } from './periods.js';

const round2 = (n) => Math.round(n * 100) / 100;

export function money(n) {
  return Number.isInteger(n) ? `$${n}` : `$${n.toFixed(2)}`;
}

export function perkStatus(perk, vault, today) {
  const mine = vault.usage.filter((u) => u.perkId === perk.id);

  if (perk.period === 'rolling') {
    const entries = [...mine].sort((a, b) => a.date.localeCompare(b.date));
    const last = entries.at(-1);
    const returns = last ? addYears(last.date, perk.rollingYears) : null;
    const available = !returns || today >= returns;
    return { perk, rolling: true, available, returns: available ? null : returns, entries };
  }

  const full = currentPeriod(perk, today, vault.settings.anniversary);

  // A credit that ends inside its period is due on its end date.
  const period = perk.ends && perk.ends < full.end ? { ...full, end: perk.ends } : full;

  // The card year moves with the anniversary setting, so its usage is matched by date.
  const inPeriod = perk.anchor === 'anniversary'
    ? (u) => u.date >= period.start && u.date <= period.end
    : (u) => u.periodKey === period.key;

  const entries = mine.filter(inPeriod);
  const used = round2(entries.reduce((sum, u) => sum + u.amount, 0));
  return {
    perk,
    rolling: false,
    period,
    entries,
    used,
    remaining: Math.max(0, round2(perk.amount - used)),
    daysLeft: daysBetween(today, period.end),
  };
}

export function allStatuses(catalog, vault, today) {
  return catalog.perks
    .filter((perk) => !perk.ends || today <= perk.ends)
    .map((perk) => perkStatus(perk, vault, today));
}

export function defaultUseAmount(status) {
  if (status.rolling) return status.perk.amount;
  return Math.min(status.remaining, status.perk.maxPerUse ?? status.remaining);
}

export function expiringSoon(statuses, withinDays = 30) {
  return statuses
    .filter((s) => !s.rolling && s.remaining > 0 && s.daysLeft <= withinDays)
    .sort((a, b) => a.daysLeft - b.daysLeft || a.perk.name.localeCompare(b.perk.name));
}

export function feeCaptured(catalog, vault, today) {
  const year = currentPeriod({ period: 'annual', anchor: 'anniversary' }, today, vault.settings.anniversary);
  const ids = new Set(catalog.perks.map((p) => p.id));
  const total = vault.usage
    .filter((u) => ids.has(u.perkId) && u.date >= year.start && u.date <= year.end)
    .reduce((sum, u) => sum + u.amount, 0);
  return { captured: round2(total), fee: catalog.fee, yearStart: year.start, yearEnd: year.end };
}

export function makeUsage(perk, amount, today, anniversary, id) {
  const value = Number(amount);
  if (!Number.isFinite(value) || value <= 0) throw new Error('Amount must be a positive number');

  const period = currentPeriod(perk, today, anniversary);
  return { id, perkId: perk.id, periodKey: period ? period.key : null, amount: value, date: today };
}
