export function emptyVault() {
  return { version: 1, settings: { anniversary: '09-01' }, usage: [] };
}

export function addUsage(vault, entry) {
  return { ...vault, usage: [...vault.usage, entry] };
}

export function removeUsage(vault, usageId) {
  return { ...vault, usage: vault.usage.filter((u) => u.id !== usageId) };
}

export function updateSettings(vault, patch) {
  return { ...vault, settings: { ...vault.settings, ...patch } };
}
