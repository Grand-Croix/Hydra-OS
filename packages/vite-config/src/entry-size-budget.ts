export interface EntryChunkSize {
  name: string;
  bytes: number;
}

// one line for each entry over its budget and one for each entry that has none, so the table cannot fall behind the inputs.
export function entrySizeViolations(
  entries: readonly EntryChunkSize[],
  budgets: Readonly<Record<string, number>>,
): string[] {
  const lines: string[] = [];
  for (const { name, bytes } of entries) {
    const budget = budgets[name];
    if (budget === undefined) lines.push(`entry ${name} has no size budget`);
    else if (bytes > budget) lines.push(`entry ${name} is ${bytes} bytes, over its budget of ${budget}`);
  }
  return lines;
}
