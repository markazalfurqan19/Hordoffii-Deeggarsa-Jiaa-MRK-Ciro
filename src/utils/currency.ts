export type DisplayCurrency = 'ETB' | 'USD';

export const ETB_PER_USD = 161.6;
export const CURRENCY_STORAGE_KEY = 'ALFURQAN_currency';

export function convertETBToDisplay(amountETB: number, currency: DisplayCurrency): number {
  const numeric = Number(amountETB) || 0;
  if (currency === 'USD') {
    return Math.round((numeric / ETB_PER_USD) * 100) / 100;
  }
  return Math.round(numeric * 100) / 100;
}

export function formatMoney(
  amountETB: number,
  currency: DisplayCurrency = 'ETB',
  options?: { compact?: boolean; includeRate?: boolean }
): string {
  const safe = Number(amountETB) || 0;
  if (currency === 'USD') {
    const usd = convertETBToDisplay(safe, 'USD');
    const formatted = new Intl.NumberFormat('en-US', {
      style: 'currency',
      currency: 'USD',
      minimumFractionDigits: Math.abs(usd) >= 100 ? 0 : 2,
      maximumFractionDigits: Math.abs(usd) >= 100 ? 0 : 2,
      ...(options?.compact ? { notation: 'compact' as const } : {}),
    }).format(usd);
    return options?.includeRate ? `${formatted} (1 USD = ${ETB_PER_USD.toFixed(2)} ETB)` : formatted;
  }

  const formatted = new Intl.NumberFormat('en-US', {
    maximumFractionDigits: 0,
    ...(options?.compact ? { notation: 'compact' as const } : {}),
  }).format(Math.round(safe));
  return `${formatted} ETB`;
}

export function formatConvertedDisplayValue(
  displayValue: number,
  currency: DisplayCurrency = 'ETB'
): string {
  const safe = Number(displayValue) || 0;
  if (currency === 'USD') {
    return new Intl.NumberFormat('en-US', {
      style: 'currency',
      currency: 'USD',
      minimumFractionDigits: 2,
      maximumFractionDigits: 2,
    }).format(safe);
  }
  return `${new Intl.NumberFormat('en-US', { maximumFractionDigits: 0 }).format(Math.round(safe))} ETB`;
}
