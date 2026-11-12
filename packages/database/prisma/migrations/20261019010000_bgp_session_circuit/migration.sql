ALTER TABLE "BgpSession" ADD COLUMN "circuitId" TEXT;

ALTER TABLE "BgpSession" ADD CONSTRAINT "BgpSession_circuitId_fkey"
  FOREIGN KEY ("circuitId") REFERENCES "Circuit"("id") ON DELETE SET NULL ON UPDATE CASCADE;

CREATE INDEX "BgpSession_circuitId_idx" ON "BgpSession"("circuitId");
