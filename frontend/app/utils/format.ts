const usd = new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD' });

/** "12.5" or 12.5 → "$12.50" */
export function formatUSD(value: string | number | null | undefined): string {
  if (value === null || value === undefined || value === '') return '';
  return usd.format(typeof value === 'string' ? Number(value) : value);
}

/** "$18.50" or "$18.50 – $22.00" for a product card */
export function priceRange(from: string, to: string): string {
  return from === to ? formatUSD(from) : `${formatUSD(from)} – ${formatUSD(to)}`;
}

const shopDate = new Intl.DateTimeFormat('en-GB', {
  timeZone: 'Asia/Phnom_Penh',
  day: 'numeric',
  month: 'short',
  year: 'numeric',
  hour: '2-digit',
  minute: '2-digit',
});

/** "13 Dec 2026, 14:05" in shop time, wherever the browser is */
export function formatShopTime(iso: string | null | undefined): string {
  return iso ? shopDate.format(new Date(iso)) : '';
}
