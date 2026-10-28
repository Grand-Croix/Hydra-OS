type SqlLike = { strings: readonly string[]; values: readonly unknown[] };

const isSqlLike = (value: unknown): value is SqlLike =>
  typeof value === 'object' && value !== null && 'strings' in value && 'values' in value;

const flattenSql = (strings: readonly string[], values: readonly unknown[]): string =>
  strings.reduce((acc, part, index) => {
    const value = values[index - 1];
    const rendered = isSqlLike(value) ? flattenSql(value.strings, value.values) : '?';
    return `${acc}${rendered}${part}`;
  });

const flattenValues = (values: readonly unknown[]): unknown[] =>
  values.flatMap((value) => (isSqlLike(value) ? flattenValues(value.values) : [value]));

export type CapturedSql = { sql: string; values: unknown[] };

export function captureSql(
  first: TemplateStringsArray | SqlLike,
  rest: readonly unknown[],
): CapturedSql {
  const strings = isSqlLike(first) ? first.strings : first;
  const values = isSqlLike(first) ? first.values : rest;
  return { sql: flattenSql(strings, values), values: flattenValues(values) };
}
