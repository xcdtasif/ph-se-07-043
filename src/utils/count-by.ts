// Every key of an enum, counted, so a chart gets a zero instead of a missing bar
export const countBy = <K extends string>(
  keys: readonly K[],
  rows: { key: K | null; count: number }[],
): Record<K, number> => {
  const counts = Object.fromEntries(keys.map((key) => [key, 0])) as Record<K, number>

  for (const { key, count } of rows) {
    if (key !== null) {
      counts[key] = count
    }
  }

  return counts
}
