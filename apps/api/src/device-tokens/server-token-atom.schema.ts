import { z } from 'zod';

// Lives with device-tokens (the token owner), like device-secret-atom.schema.ts; brokkr-bridge/server-token imports it, never the reverse.
/** Minting rotates: the hub stores only HMAC hashes, so a render-on-miss must mint a successor. */
export const ServerTokenSchema = z
  .object({
    brokkr_live_token: z.string().min(1).describe('Opaque bearer token plaintext.'),
    endpoint: z.string().min(1).describe('Hub phone-home endpoint the token authenticates against.'),
    exp: z.number().int().describe('Unix epoch seconds when the token expires.'),
  })
  .strict();
export type ServerTokenAtom = z.infer<typeof ServerTokenSchema>;
