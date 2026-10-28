import { UnauthorizedException } from '@nestjs/common';
import { DeviceTokenContext } from '@repo/database';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { HostPluginPhoneHomeProcessing } from '../host-plugin-phone-home-processing';

const DEVICE_ID = '11111111-1111-4111-8111-111111111111';

describe('HostPluginPhoneHomeProcessing', () => {
  const phoneHome = {
    execute: vi.fn(),
  };
  const deviceTokens = {
    verifyPlaintextToken: vi.fn(),
  };
  const context = {
    deviceIdentity: null as unknown,
  };

  let adapter: HostPluginPhoneHomeProcessing;

  beforeEach(() => {
    vi.clearAllMocks();
    context.deviceIdentity = null;
    adapter = new HostPluginPhoneHomeProcessing(phoneHome as never, deviceTokens as never, context as never);
  });

  it('processLegacyPhoneHome delegates to execute with the DEPLOYMENT_OS context', async () => {
    phoneHome.execute.mockResolvedValue({ deviceId: DEVICE_ID });

    await adapter.processLegacyPhoneHome(DEVICE_ID);

    expect(phoneHome.execute).toHaveBeenCalledWith(DEVICE_ID, DeviceTokenContext.DEPLOYMENT_OS);
  });

  it('handleBearerPhoneHome verifies the token, sets the identity, and executes', async () => {
    const identity = { deviceId: DEVICE_ID, context: DeviceTokenContext.DEPLOYMENT_OS };
    deviceTokens.verifyPlaintextToken.mockResolvedValue(identity);
    phoneHome.execute.mockResolvedValue({ deviceId: DEVICE_ID });

    await adapter.handleBearerPhoneHome({
      authorizationHeader: 'Bearer plaintext-token',
      ip: '203.0.113.7',
      userAgent: 'device-agent',
    });

    expect(deviceTokens.verifyPlaintextToken).toHaveBeenCalledWith({
      plaintext: 'plaintext-token',
      allowedContexts: [DeviceTokenContext.BROKKR_LIVE, DeviceTokenContext.DEPLOYMENT_OS],
      ip: '203.0.113.7',
      userAgent: 'device-agent',
    });
    expect(context.deviceIdentity).toBe(identity);
    expect(phoneHome.execute).toHaveBeenCalledWith(DEVICE_ID);
  });

  it('handleBearerPhoneHome rejects an empty Authorization header before verifying', async () => {
    await expect(
      adapter.handleBearerPhoneHome({ authorizationHeader: '', ip: null, userAgent: null }),
    ).rejects.toBeInstanceOf(UnauthorizedException);
    expect(deviceTokens.verifyPlaintextToken).not.toHaveBeenCalled();
    expect(phoneHome.execute).not.toHaveBeenCalled();
  });

  it('handleBearerPhoneHome surfaces verification failures and does not execute', async () => {
    deviceTokens.verifyPlaintextToken.mockRejectedValue(new UnauthorizedException('Invalid token'));

    await expect(
      adapter.handleBearerPhoneHome({ authorizationHeader: 'Bearer revoked-token', ip: null, userAgent: null }),
    ).rejects.toBeInstanceOf(UnauthorizedException);
    expect(context.deviceIdentity).toBeNull();
    expect(phoneHome.execute).not.toHaveBeenCalled();
  });
});
