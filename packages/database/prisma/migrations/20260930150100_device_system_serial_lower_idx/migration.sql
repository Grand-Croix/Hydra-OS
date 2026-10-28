-- One statement per file, see 20260930150000.
CREATE INDEX CONCURRENTLY "Device_systemSerial_lower_idx" ON "Device" (lower("systemSerial"));
