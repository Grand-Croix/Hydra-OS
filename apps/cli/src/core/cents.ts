/** Cents are the billing unit, so every `*Cents` field the CLI emits is rounded to a whole cent; null stays null. */
export const toWholeCents = (cents: number | null): number | null => (cents === null ? null : Math.round(cents));
