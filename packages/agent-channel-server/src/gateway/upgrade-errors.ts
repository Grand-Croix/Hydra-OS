// Raised by the app's upgrade service and rate-limit-tolerated by the servicer's auto-upgrade path.
export class AgentUpgradeRateLimited extends Error {
  readonly deviceId: string;

  constructor(deviceId: string) {
    super(`device ${deviceId} in upgrade cooldown`);
    this.name = 'AgentUpgradeRateLimited';
    this.deviceId = deviceId;
  }
}
