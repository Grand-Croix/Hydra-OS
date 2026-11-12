-- prisma migrate deploy runs this file as one implicit transaction, which scopes SET LOCAL to it.
SET LOCAL lock_timeout = '5s';

-- AlterTable
ALTER TABLE "Cable" ADD COLUMN IF NOT EXISTS "deletedAt" TIMESTAMP(3);

-- A cable with an end on a soft-deleted device is soft-deleted as of its earliest such device.
UPDATE "Cable" c
   SET "deletedAt" = dead."deletedAt",
       "updatedAt" = now()
  FROM (
    SELECT t."cableId",
           min(d."deletedAt") AS "deletedAt"
      FROM "CableTermination" t
      JOIN (
        SELECT 'INTERFACE'::"CableTerminationType" AS "type", "id", "deviceId" FROM "Interface"
        UNION ALL SELECT 'CONSOLE_PORT'::"CableTerminationType", "id", "deviceId" FROM "ConsolePort"
        UNION ALL SELECT 'CONSOLE_SERVER_PORT'::"CableTerminationType", "id", "deviceId" FROM "ConsoleServerPort"
        UNION ALL SELECT 'POWER_PORT'::"CableTerminationType", "id", "deviceId" FROM "PowerPort"
        UNION ALL SELECT 'POWER_OUTLET'::"CableTerminationType", "id", "deviceId" FROM "PowerOutlet"
        UNION ALL SELECT 'FRONT_PORT'::"CableTerminationType", "id", "deviceId" FROM "FrontPort"
        UNION ALL SELECT 'REAR_PORT'::"CableTerminationType", "id", "deviceId" FROM "RearPort"
      ) p ON p."type" = t."terminationType"
         AND p."id" = t."terminationId"
      JOIN "Device" d ON d."id" = p."deviceId"
                     AND d."deletedAt" IS NOT NULL
     GROUP BY t."cableId"
  ) dead
 WHERE c."id" = dead."cableId"
   AND c."deletedAt" IS NULL;
