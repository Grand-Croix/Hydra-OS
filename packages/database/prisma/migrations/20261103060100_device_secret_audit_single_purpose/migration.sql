-- AddConstraint
ALTER TABLE "DeviceSecretAuditEvent"
  ADD CONSTRAINT "DeviceSecretAuditEvent_single_purpose"
  CHECK (num_nonnulls("purpose", "zoneSecretPurpose") <= 1)
  NOT VALID;
