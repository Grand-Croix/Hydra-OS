import {
  Deployment,
  Device,
  DeviceDiagnostics,
  DeviceTestRun,
  Interface,
  IpAddress,
  Organization,
  ReservationInvite,
  Server,
  ServersInReservationInvite,
  StorageDrive,
  User,
} from '@repo/database';
import { type DevicePrimaryIpsRow, type ReservationWithInvite } from '@repo/device-domain';

export type DeviceDeploymentAggregate = Deployment & {
  deployer?: Pick<User, 'email'> | null;
  customer?: Organization;
  reservation?: ReservationWithInvite;
  deviceDiagnostics?: DeviceDiagnostics[];
};

type DeviceRow = Device & DevicePrimaryIpsRow;

export type DeviceAggregate = DeviceRow & {
  deviceTestRuns?: DeviceTestRun[];
  supplier: Organization | null;
  interfaces?: (Interface & { ipAddresses: IpAddress[] })[];
  storageDrives: StorageDrive[];
  server:
    | (Server & {
        liveLayer?: { slug: string } | null;
        deployments: DeviceDeploymentAggregate[];
        serversInReservationInvite: (ServersInReservationInvite & {
          reservationInvite: ReservationInvite & {
            inviteeOrganization: Organization;
          };
        })[];
      })
    | null;
};
