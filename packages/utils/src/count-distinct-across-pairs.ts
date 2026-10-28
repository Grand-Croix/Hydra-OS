/** Rows per wanted id across two id columns; a row holding the same id in both columns counts once. */
export function countDistinctAcrossPairs(
  rows: ReadonlyArray<readonly [string | null, string | null]>,
  ids: readonly string[],
): Map<string, number> {
  const wanted = new Set(ids);
  const counts = new Map<string, number>();
  for (const pair of rows) {
    for (const id of new Set(pair)) {
      if (id && wanted.has(id)) counts.set(id, (counts.get(id) ?? 0) + 1);
    }
  }
  return counts;
}
