import { z } from 'zod/v4';

// Every id is a TypeID (`bi_01h455vb4pex5vsknk084sn02q`), one prefix per entity; nothing mints an
// id outside this registry, so add a line here before adding a table or aggregate.
export const ID_PREFIXES = {
  // BOSS instances
  instance: 'bi',
  // Hydra -> BOSS commands
  command: 'cmd',
  // infra
  request: 'req',
} as const;

export type IdPrefix = (typeof ID_PREFIXES)[keyof typeof ID_PREFIXES];

// Structural, so a TypeId is assignable to `string` but a plain string (or another prefix's id)
// becomes one only through validation.
export type TypeId<P extends IdPrefix> = `${P}_${string}`;

export type InstanceId = TypeId<'bi'>;
export type CommandId = TypeId<'cmd'>;
export type RequestId = TypeId<'req'>;

// 26 chars of Crockford base32 (lowercase, no i/l/o/u), first char 0-7 so the
// encoded UUID stays within 128 bits. Straight from the TypeID spec.
export const TYPE_ID_SUFFIX = '[0-7][0-9a-hjkmnp-tv-z]{25}';

export const typeIdRegex = (prefix: IdPrefix): RegExp => new RegExp(`^${prefix}_${TYPE_ID_SUFFIX}$`);

export const isTypeId = <P extends IdPrefix>(prefix: P, value: string): value is TypeId<P> =>
  typeIdRegex(prefix).test(value);

// A plain patterned ZodString at runtime, so OpenAPI stays `type: string`; it parses to the TypeId
// while its input stays `string`, so ts-rest clients can pass route params as ordinary strings.
export const typeIdSchema = <P extends IdPrefix>(prefix: P) =>
  z
    .string()
    .regex(typeIdRegex(prefix), `Expected an id like ${prefix}_01h455vb4pex5vsknk084sn02q`) as unknown as z.ZodType<
    TypeId<P>,
    string
  >;
