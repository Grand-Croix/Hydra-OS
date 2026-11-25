-- Facts rows of live zones keyed by the old default/default/<zone id> path: a live zone's list would show them next to its
-- uuidSuffix rows, never refreshed. Recovery is a facts collect, which rewrites them under the uuidSuffix key.
-- Rows of deleted zones stay, like any deleted zone's observations.
DELETE FROM "BridgeFacts" bf
USING "Zone" z
WHERE bf."zoneId" = z.id
  AND z."deletedAt" IS NULL
  AND bf."zonePath" LIKE 'default/default/%';
