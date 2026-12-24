import { colors } from "./email-ui";

// Loops dividers start at 10%. Reserve a full bar for genuine peaks, including ties.
export const barWidths = [0, ...Array.from({ length: 19 }, (_, i) => 10 + i * 5)];

export function barWidth(clicks: number, peak: number) {
  if (!clicks) return 0;
  if (clicks === peak) return 100;
  return Math.min(95, Math.max(10, Math.round((20 * clicks) / peak) * 5));
}

export function barColor(width: number) {
  return width === 100 ? colors.accent : "#98a9bf";
}
