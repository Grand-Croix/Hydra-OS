import { DeviceTokenRevocationReason } from '@repo/database';
import { DeploymentRecord } from 'src/deployments/deployment.record';
import { DeviceTokensService } from 'src/device-tokens/device-tokens.service';
import { ReservationRecord } from 'src/reservations/reservation.record';

/**
 * Ends an open rental atomically: the deployment, its reservation, and the device's live
 * DEPLOYMENT_OS tokens all close in one transaction. Revoking the tokens is the security-critical
 * half — a deployment that ends while its tokens stay valid leaves the previous tenant holding
 * credentials for the device — so every caller that ends an open rental must go through here.
 * The reservation id is read from the deployment so the two can never name different rentals.
 */
export async function endOpenRentalWithRevocation(
  deviceTokensService: DeviceTokensService,
  deployment: DeploymentRecord,
  args: { deviceId: string; note: string },
): Promise<void> {
  await deviceTokensService.runWithDeploymentTokenRevocation(
    { deviceId: args.deviceId, reason: DeviceTokenRevocationReason.DEPLOYMENT_ENDED, note: args.note },
    async (tx) => {
      deployment.endDeployment();
      await deployment.save({ tx });
      if (deployment.data.reservationId) {
        await ReservationRecord.endActiveByIdUnscoped(deployment.data.reservationId, tx);
      }
    },
  );
}
