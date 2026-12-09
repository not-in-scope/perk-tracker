const TOKEN_SHAPE = /^[\x21-\x7e]+$/;
const MONTH_DAY = /^(\d{2})-(\d{2})$/;

// February counts 29 days, so a leap-day anniversary is allowed.
const DAYS_IN_MONTH = [31, 29, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];

export function tokenOk(token) {
  return typeof token === 'string' && TOKEN_SHAPE.test(token);
}

export function anniversaryOk(value) {
  if (typeof value !== 'string') return false;
  const match = MONTH_DAY.exec(value);
  if (!match) return false;

  const month = Number(match[1]);
  const day = Number(match[2]);
  return month >= 1 && month <= 12 && day >= 1 && day <= DAYS_IN_MONTH[month - 1];
}
