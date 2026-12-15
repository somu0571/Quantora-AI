export function formatMoney(amount, currency = 'USD') {
  const numeric = Number(amount || 0);
  const locale = currency === 'INR' ? 'en-IN' : 'en-US';
  return new Intl.NumberFormat(locale, {
    style: 'currency',
    currency,
    maximumFractionDigits: 2,
  }).format(numeric);
}

export function pnlColorClass(amount) {
  const rounded = Number(Number(amount || 0).toFixed(2));
  if (rounded > 0) return 'positive';
  if (rounded < 0) return 'negative';
  return 'pnl-neutral';
}