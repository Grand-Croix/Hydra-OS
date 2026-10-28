-- Matches brokkr-app 20260915180000; one statement per file so CONCURRENTLY runs outside a transaction, see 20260825000000.
CREATE INDEX CONCURRENTLY "Device_serial_lower_idx" ON "Device" (lower("serial"));
