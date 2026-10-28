import { BadRequestException, InternalServerErrorException, NotFoundException } from '@nestjs/common';
import { Test, TestingModule } from '@nestjs/testing';
import { DeviceSecretActorType, DeviceSecretKind, DeviceSecretPurpose } from '@repo/database';
import { ConfigAtomWriter } from 'src/common/redis';
import { DeviceSecretAtomSchema } from 'src/device-secret/device-secret-atom.schema';
import { DeviceSecretService, SecretStorageUnavailableError } from 'src/device-secret/device-secret.service';
import { DeviceTokensService } from 'src/device-tokens/device-tokens.service';
import { afterEach, beforeEach, describe, expect, it, type Mock, vi } from 'vitest';
import { DeviceContextService } from '../../device-context.service';
import { ServerTokenService, TTL_DEPLOY_TOKEN_SECONDS, TTL_SERVER_TOKEN_SECONDS } from '../server-token.service';

const DEVICE_UUID = '550e8400-e29b-41d4-a716-446655440042';
const ZONE_ID = '00000000-0000-0000-0000-000000000001';
const REQUEST_ID = '11111111-1111-1111-1111-111111111111';

const LIVE_MATERIAL = {
  brokkr_live_token: 'test-live-token',
  endpoint: 'https://brokkr.example/api/v1/bmc/phone-home',
  exp: 1_900_000_000,
};

const DEPLOY_MATERIAL = {
  deployment_os_token: 'test-deploy-token',
  endpoint: 'https://brokkr.example/api/v1/bmc/phone-home',
};

const SYSTEM_ACTOR = { type: DeviceSecretActorType.SYSTEM, id: null };

// Shaped like DeviceSecretService.sealEphemeral's envelope; the opaque fields stand in for real ciphertext.
function fakeEnvelope(zoneId: string, deviceId: string, purpose: DeviceSecretPurpose, kind: DeviceSecretKind) {
  return {
    zoneId,
    zoneKeyId: '00000000-0000-0000-0000-0000000000e1',
    deviceId,
    purpose,
    kind,
    keyGen: 1,
    ephPub: 'ZXBo',
    ciphertext: 'Y2lwaGVy',
    tag: 'dGFn',
  };
}

function makeCtx() {
  return {
    device: { id: DEVICE_UUID },
    zoneId: ZONE_ID,
  };
}

describe('ServerTokenService', () => {
  let service: ServerTokenService;
  let mockResolveZoneContext: Mock;
  let mockIssueBrokkrLiveToken: Mock;
  let mockIssueDeploymentOsToken: Mock;
  let mockWriteAtomJson: Mock;
  let mockSealEphemeral: Mock;
  let mockLogger: { log: Mock; warn: Mock; error: Mock; debug: Mock; verbose: Mock; setContext: Mock };

  beforeEach(async () => {
    mockResolveZoneContext = vi.fn().mockResolvedValue(makeCtx());
    mockIssueBrokkrLiveToken = vi.fn().mockResolvedValue({
      tokenId: 'live-token-id',
      displayId: 'dtok_live',
      plaintext: 'test-live-token',
      material: LIVE_MATERIAL,
      reused: false,
    });
    mockIssueDeploymentOsToken = vi.fn().mockResolvedValue({
      tokenId: 'deploy-token-id',
      displayId: 'dtok_deploy',
      plaintext: 'test-deploy-token',
      material: DEPLOY_MATERIAL,
      reused: false,
    });
    mockWriteAtomJson = vi.fn().mockResolvedValue({ written: true });
    mockSealEphemeral = vi.fn(
      (zoneId: string, deviceId: string, purpose: DeviceSecretPurpose, kind: DeviceSecretKind) =>
        Promise.resolve(fakeEnvelope(zoneId, deviceId, purpose, kind)),
    );
    mockLogger = {
      log: vi.fn(),
      warn: vi.fn(),
      error: vi.fn(),
      debug: vi.fn(),
      verbose: vi.fn(),
      setContext: vi.fn().mockReturnThis(),
    };

    const module: TestingModule = await Test.createTestingModule({
      providers: [
        ServerTokenService,
        {
          provide: DeviceContextService,
          useValue: { resolveZoneContext: mockResolveZoneContext },
        },
        {
          provide: DeviceTokensService,
          useValue: {
            issueBrokkrLiveToken: mockIssueBrokkrLiveToken,
            issueDeploymentOsToken: mockIssueDeploymentOsToken,
          },
        },
        {
          provide: ConfigAtomWriter,
          useValue: { writeAtomJson: mockWriteAtomJson },
        },
        {
          provide: `LoggerService${ServerTokenService.name}`,
          useValue: mockLogger,
        },
        { provide: DeviceSecretService, useValue: { sealEphemeral: mockSealEphemeral } },
      ],
    }).compile();

    service = module.get<ServerTokenService>(ServerTokenService);
  });

  afterEach(() => vi.clearAllMocks());

  describe('writeForDevice', () => {
    it('writes the sealed atom at device:{uuid}:server_token with TTL=86400 and the canonical envelope', async () => {
      await service.writeForDevice(DEVICE_UUID, { requestId: REQUEST_ID });

      expect(mockWriteAtomJson).toHaveBeenCalledOnce();
      expect(mockWriteAtomJson).toHaveBeenCalledWith(
        ZONE_ID,
        `device:${DEVICE_UUID}:server_token`,
        fakeEnvelope(ZONE_ID, DEVICE_UUID, DeviceSecretPurpose.BROKKR_LIVE, DeviceSecretKind.TOKEN),
        DeviceSecretAtomSchema,
        TTL_SERVER_TOKEN_SECONDS,
        { request_id: REQUEST_ID },
      );
    });

    it('resolves the zone context exactly once across the mint+write cycle', async () => {
      await service.writeForDevice(DEVICE_UUID, { requestId: REQUEST_ID });

      expect(mockResolveZoneContext).toHaveBeenCalledOnce();
      expect(mockResolveZoneContext).toHaveBeenCalledWith(DEVICE_UUID);
    });

    it('defaults request_id to null when no opts are passed', async () => {
      await service.writeForDevice(DEVICE_UUID);

      expect(mockWriteAtomJson).toHaveBeenCalledWith(
        expect.anything(),
        expect.anything(),
        expect.anything(),
        expect.anything(),
        expect.anything(),
        { request_id: null },
      );
    });

    it('propagates mint errors so the caller can decide whether to swallow', async () => {
      mockIssueBrokkrLiveToken.mockRejectedValueOnce(new Error('db unreachable'));

      await expect(service.writeForDevice(DEVICE_UUID)).rejects.toThrow('db unreachable');
      expect(mockWriteAtomJson).not.toHaveBeenCalled();
    });
  });

  describe('mintForCtx / writeAtomForCtx', () => {
    it('mintForCtx rotates a BROKKR_LIVE token from the supplied ctx without a device lookup', async () => {
      const ctx = makeCtx();
      const result = await service.mintForCtx(ctx);

      expect(mockResolveZoneContext).not.toHaveBeenCalled();
      expect(mockIssueBrokkrLiveToken).toHaveBeenCalledWith({
        deviceId: DEVICE_UUID,
        issuedBy: 'system',
      });
      expect(result).toEqual(LIVE_MATERIAL);
    });

    it('mintForCtx throws when issuance returns no material', async () => {
      mockIssueBrokkrLiveToken.mockResolvedValueOnce({
        tokenId: 'live-token-id',
        displayId: 'dtok_live',
        plaintext: null,
        material: null,
        reused: true,
      });

      await expect(service.mintForCtx(makeCtx())).rejects.toBeInstanceOf(InternalServerErrorException);
    });

    it('writeAtomForCtx seals the pre-minted atom as a BROKKR_LIVE TOKEN without a device lookup', async () => {
      await service.writeAtomForCtx(makeCtx(), LIVE_MATERIAL, { requestId: REQUEST_ID });

      expect(mockResolveZoneContext).not.toHaveBeenCalled();
      expect(mockSealEphemeral).toHaveBeenCalledWith(
        ZONE_ID,
        DEVICE_UUID,
        DeviceSecretPurpose.BROKKR_LIVE,
        DeviceSecretKind.TOKEN,
        { ...LIVE_MATERIAL, exp: String(LIVE_MATERIAL.exp) },
        SYSTEM_ACTOR,
      );
      const written: unknown = mockWriteAtomJson.mock.calls[0]?.[2];
      expect(DeviceSecretAtomSchema.safeParse(written).success).toBe(true);
      expect(JSON.stringify(written)).not.toContain(LIVE_MATERIAL.brokkr_live_token);
    });

    it('writeAtomForCtx rejects a malformed atom before sealing', async () => {
      await expect(service.writeAtomForCtx(makeCtx(), { ...LIVE_MATERIAL, exp: 1.5 })).rejects.toThrow();
      expect(mockSealEphemeral).not.toHaveBeenCalled();
      expect(mockWriteAtomJson).not.toHaveBeenCalled();
    });

    it('writeAtomForCtx propagates a seal failure and writes nothing', async () => {
      mockSealEphemeral.mockRejectedValueOnce(new SecretStorageUnavailableError('zone not enrolled'));

      await expect(service.writeAtomForCtx(makeCtx(), LIVE_MATERIAL)).rejects.toBeInstanceOf(
        SecretStorageUnavailableError,
      );
      expect(mockWriteAtomJson).not.toHaveBeenCalled();
    });

    it('writeAtomBestEffort swallows a seal failure without writing plaintext', async () => {
      mockSealEphemeral.mockRejectedValueOnce(new SecretStorageUnavailableError('hub crypto dormant'));

      await expect(
        service.writeAtomBestEffort(makeCtx(), LIVE_MATERIAL, { requestId: REQUEST_ID, opLabel: 'provisioning' }),
      ).resolves.toBeUndefined();
      expect(mockWriteAtomJson).not.toHaveBeenCalled();
      expect(mockLogger.warn).toHaveBeenCalledWith(
        expect.stringContaining('Failed to write server-token atom for provisioning'),
        REQUEST_ID,
      );
    });
  });

  describe('mintDeployForCtx / writeDeployAtomForCtx', () => {
    it('mintDeployForCtx mints a DEPLOYMENT_OS token from the supplied ctx without a device lookup', async () => {
      const result = await service.mintDeployForCtx(makeCtx());

      expect(mockResolveZoneContext).not.toHaveBeenCalled();
      expect(mockIssueDeploymentOsToken).toHaveBeenCalledWith({
        deviceId: DEVICE_UUID,
        issuedBy: 'system',
      });
      expect(result).toEqual(DEPLOY_MATERIAL);
    });

    it('mintDeployForCtx throws when issuance returns no material', async () => {
      mockIssueDeploymentOsToken.mockResolvedValueOnce({
        tokenId: 'deploy-token-id',
        displayId: 'dtok_deploy',
        plaintext: null,
        material: null,
        reused: true,
      });

      await expect(service.mintDeployForCtx(makeCtx())).rejects.toBeInstanceOf(InternalServerErrorException);
    });

    it('writeDeployAtomForCtx seals the atom as a DEPLOYMENT_OS TOKEN at device:{uuid}:deploy_token with TTL=86400', async () => {
      await service.writeDeployAtomForCtx(makeCtx(), DEPLOY_MATERIAL, { requestId: REQUEST_ID });

      expect(mockResolveZoneContext).not.toHaveBeenCalled();
      expect(mockSealEphemeral).toHaveBeenCalledWith(
        ZONE_ID,
        DEVICE_UUID,
        DeviceSecretPurpose.DEPLOYMENT_OS,
        DeviceSecretKind.TOKEN,
        DEPLOY_MATERIAL,
        SYSTEM_ACTOR,
      );
      expect(mockWriteAtomJson).toHaveBeenCalledWith(
        ZONE_ID,
        `device:${DEVICE_UUID}:deploy_token`,
        fakeEnvelope(ZONE_ID, DEVICE_UUID, DeviceSecretPurpose.DEPLOYMENT_OS, DeviceSecretKind.TOKEN),
        DeviceSecretAtomSchema,
        TTL_DEPLOY_TOKEN_SECONDS,
        { request_id: REQUEST_ID },
      );
      expect(JSON.stringify(mockWriteAtomJson.mock.calls)).not.toContain(DEPLOY_MATERIAL.deployment_os_token);
    });

    it('writeDeployAtomForCtx propagates a seal failure and writes nothing', async () => {
      mockSealEphemeral.mockRejectedValueOnce(new SecretStorageUnavailableError('zone not enrolled'));

      await expect(service.writeDeployAtomForCtx(makeCtx(), DEPLOY_MATERIAL)).rejects.toBeInstanceOf(
        SecretStorageUnavailableError,
      );
      expect(mockWriteAtomJson).not.toHaveBeenCalled();
    });

    it('writeDeployAtomForCtx defaults request_id to null when no opts are passed', async () => {
      await service.writeDeployAtomForCtx(makeCtx(), DEPLOY_MATERIAL);

      expect(mockWriteAtomJson).toHaveBeenCalledWith(
        expect.anything(),
        expect.anything(),
        expect.anything(),
        expect.anything(),
        expect.anything(),
        { request_id: null },
      );
    });

    it('writeDeployAtomForCtx logs the write at info when the envelope is applied', async () => {
      await service.writeDeployAtomForCtx(makeCtx(), DEPLOY_MATERIAL);

      expect(mockLogger.log).toHaveBeenCalledWith(expect.stringContaining('Wrote deploy-token atom'));
      expect(mockLogger.debug).not.toHaveBeenCalled();
    });

    it('writeDeployAtomForCtx logs a stale skip at debug instead of claiming a write', async () => {
      mockWriteAtomJson.mockResolvedValueOnce({ written: false, reason: 'stale' });

      await service.writeDeployAtomForCtx(makeCtx(), DEPLOY_MATERIAL);

      expect(mockLogger.log).not.toHaveBeenCalledWith(expect.stringContaining('Wrote'));
      expect(mockLogger.debug).toHaveBeenCalledWith(expect.stringContaining('Skipped stale deploy-token atom write'));
    });

    it('writeDeployAtomBestEffort swallows a writer failure with a warn log', async () => {
      mockWriteAtomJson.mockRejectedValueOnce(new Error('redis down'));

      await expect(
        service.writeDeployAtomBestEffort(makeCtx(), DEPLOY_MATERIAL, {
          requestId: REQUEST_ID,
          opLabel: 'provisioning',
        }),
      ).resolves.toBeUndefined();
      expect(mockLogger.warn).toHaveBeenCalledWith(
        expect.stringContaining('Failed to write deploy-token atom for provisioning'),
        REQUEST_ID,
      );
    });
  });

  describe('resolveZoneContext error propagation', () => {
    it('propagates BadRequestException when the device has no zoneId', async () => {
      mockResolveZoneContext.mockRejectedValueOnce(
        new BadRequestException(`Device ${DEVICE_UUID} is not assigned to a zone`),
      );

      await expect(service.writeForDevice(DEVICE_UUID, { requestId: REQUEST_ID })).rejects.toBeInstanceOf(
        BadRequestException,
      );
      expect(mockIssueBrokkrLiveToken).not.toHaveBeenCalled();
      expect(mockWriteAtomJson).not.toHaveBeenCalled();
    });

    it('propagates BadRequestException when the device has no IPv4 IPMI address', async () => {
      mockResolveZoneContext.mockRejectedValueOnce(
        new BadRequestException(`Device ${DEVICE_UUID} has no IPv4 IPMI address on its management interface`),
      );

      await expect(service.writeForDevice(DEVICE_UUID, { requestId: REQUEST_ID })).rejects.toThrow(
        /has no IPv4 IPMI address/,
      );
      expect(mockWriteAtomJson).not.toHaveBeenCalled();
    });

    it('propagates BadRequestException when the device has no supplier', async () => {
      mockResolveZoneContext.mockRejectedValueOnce(
        new BadRequestException(`Device ${DEVICE_UUID} has no supplier organization`),
      );

      await expect(service.writeForDevice(DEVICE_UUID)).rejects.toThrow(/has no supplier organization/);
      expect(mockWriteAtomJson).not.toHaveBeenCalled();
    });

    it('propagates BadRequestException when the device is missing site or location', async () => {
      mockResolveZoneContext.mockRejectedValueOnce(
        new BadRequestException(`Device ${DEVICE_UUID} is missing site or location`),
      );

      await expect(service.writeForDevice(DEVICE_UUID)).rejects.toThrow(/missing site or location/);
      expect(mockWriteAtomJson).not.toHaveBeenCalled();
    });

    it('propagates NotFoundException when the device row does not exist', async () => {
      mockResolveZoneContext.mockRejectedValueOnce(new NotFoundException(`Device ${DEVICE_UUID} not found`));

      await expect(service.writeForDevice(DEVICE_UUID)).rejects.toBeInstanceOf(NotFoundException);
      expect(mockIssueBrokkrLiveToken).not.toHaveBeenCalled();
      expect(mockWriteAtomJson).not.toHaveBeenCalled();
    });

    it('writeForDeviceBestEffort swallows resolver BadRequest with a warn log', async () => {
      mockResolveZoneContext.mockRejectedValueOnce(
        new BadRequestException(`Device ${DEVICE_UUID} is not assigned to a zone`),
      );

      await expect(
        service.writeForDeviceBestEffort(DEVICE_UUID, { requestId: REQUEST_ID, opLabel: 'rescue activate' }),
      ).resolves.toBeUndefined();
      expect(mockWriteAtomJson).not.toHaveBeenCalled();
    });
  });
});
