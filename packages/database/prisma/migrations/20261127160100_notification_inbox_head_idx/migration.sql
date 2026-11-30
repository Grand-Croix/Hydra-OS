-- One statement per file so CONCURRENTLY runs outside a transaction, see 20260825000000.
CREATE INDEX CONCURRENTLY "Notification_userId_inboxHead_createdAt_idx" ON "Notification"("userId", "inboxHead", "createdAt");
