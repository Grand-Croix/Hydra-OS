import { z } from 'zod/v4';
import { typeIdSchema } from './typeid';

export const RegisterInstanceBodySchema = z.strictObject({
  bossVersion: z.string().min(1).max(64),
});

export type RegisterInstanceBody = z.infer<typeof RegisterInstanceBodySchema>;

export const INSTANCE_KEY_PREFIX = 'hck_';

// The key is only ever returned here, once. Hydra stores its hash.
export const RegisterInstanceResponseSchema = z.object({
  instanceId: typeIdSchema('bi'),
  apiKey: z.string().startsWith(INSTANCE_KEY_PREFIX),
});

export type RegisterInstanceResponse = z.infer<typeof RegisterInstanceResponseSchema>;

export const InstanceMeResponseSchema = z.object({
  instanceId: typeIdSchema('bi'),
});

export type InstanceMeResponse = z.infer<typeof InstanceMeResponseSchema>;

// Liveness and version only, so nothing more identifying belongs here.
// BOSS's docs must list every field below.
export const HeartbeatBodySchema = z.strictObject({
  bossVersion: z.string().min(1).max(64),
  // True when the hub runs with LOCAL_SIMULATION_ENABLED=true.
  sim: z.boolean(),
  plugins: z
    .array(
      z.strictObject({
        name: z.string().min(1).max(128),
        version: z.string().min(1).max(64),
        enabled: z.boolean(),
      }),
    )
    .max(500),
});

export type HeartbeatBody = z.infer<typeof HeartbeatBodySchema>;

export const HeartbeatResponseSchema = z.object({
  serverTime: z.iso.datetime(),
});

export type HeartbeatResponse = z.infer<typeof HeartbeatResponseSchema>;
