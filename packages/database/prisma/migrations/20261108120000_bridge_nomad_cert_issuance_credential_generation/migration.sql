-- AlterTable: record the agent credential generation a Nomad mTLS cert was issued under
ALTER TABLE "BridgeNomadCertIssuance" ADD COLUMN "credentialGeneration" INTEGER;
