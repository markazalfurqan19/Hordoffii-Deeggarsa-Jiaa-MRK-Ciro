/**
 * Compact numeric label formatter for Recharts Data Value / Percentage labels
 * (keeps values readable above bars, points, and slices without crowding).
 */
export function formatCompactChartValue(value: unknown): string {
  const num = Number(value);
  if (!Number.isFinite(num) || num <= 0) return '';
  if (num >= 1_000_000) {
    return `${(num / 1_000_000).toFixed(num % 1_000_000 === 0 ? 0 : 1)}M`;
  }
  if (num >= 1000) {
    return `${(num / 1000).toFixed(num >= 10_000 ? 0 : 1)}k`;
  }
  return `${Math.round(num)}`;
}

export function formatChartPercent(value: unknown): string {
  const num = Number(value);
  if (!Number.isFinite(num) || num <= 0) return '';
  return `${Math.round(num)}%`;
}

export function formatChartPercentPrecise(value: unknown): string {
  const num = Number(value);
  if (!Number.isFinite(num) || num <= 0) return '';
  return `${num % 1 === 0 ? num.toFixed(0) : num.toFixed(1)}%`;
}
