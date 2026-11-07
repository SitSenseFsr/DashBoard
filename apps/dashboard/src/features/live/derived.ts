/** 최근 n초 */
export function lastN<T>(items: readonly T[], n: number): readonly T[] {
  return items.length > n ? items.slice(items.length - n) : items;
}
