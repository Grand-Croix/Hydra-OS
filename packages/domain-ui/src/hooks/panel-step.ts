/** Id of the row `delta` steps away from `id`; clamps at the page edges. */
export function neighbourId(rows: { id: string }[], id: string | undefined, delta: 1 | -1): string | undefined {
  const index = rows.findIndex((row) => row.id === id);
  if (index === -1) return undefined;
  return rows[Math.min(rows.length - 1, Math.max(0, index + delta))]?.id;
}
