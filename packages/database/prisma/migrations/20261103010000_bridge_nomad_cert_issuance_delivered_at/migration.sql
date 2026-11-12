-- AlterTable: track delivery confirmation for hub-issued Nomad mTLS certs
ALTER TABLE "BridgeNomadCertIssuance" ADD COLUMN "deliveredAt" TIMESTAMP(3);
