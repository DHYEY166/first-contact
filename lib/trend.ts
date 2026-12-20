/** CSS-module class name for an "after" score: green when improved, neutral when equal, muted red when worse. */
export function trendClass(before: number | null | undefined, after: number | null | undefined) {
  const b = before ?? 0;
  const a = after ?? 0;
  return a > b ? "trendUp" : a < b ? "trendDown" : "trendFlat";
}
