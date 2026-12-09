export const catalog = {
  card: 'Test card',
  fee: 795,
  perks: [
    { id: 'lyft', name: 'Lyft credit', amount: 10, period: 'monthly', anchor: 'calendar' },
    { id: 'dining', name: 'Dining credit', amount: 150, period: 'semiannual', anchor: 'calendar' },
    { id: 'travel', name: 'Travel credit', amount: 300, period: 'annual', anchor: 'anniversary' },
    { id: 'entry', name: 'Global Entry credit', amount: 120, period: 'rolling', rollingYears: 4, anchor: 'calendar' },
  ],
};

export const perk = (id) => catalog.perks.find((p) => p.id === id);

export function vaultWith(usage = [], settings = {}) {
  return { version: 1, settings: { anniversary: '09-01', ...settings }, usage };
}

export function use(perkId, periodKey, amount, date) {
  return { id: `${perkId}-${date}-${amount}`, perkId, periodKey, amount, date };
}
