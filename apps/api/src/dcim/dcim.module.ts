import { Module } from '@nestjs/common';
import { NetplanModule } from 'src/brokkr-bridge/netplan/netplan.module';
import { CascadeDeleteModule } from 'src/common/cascade-delete/cascade-delete.module';
import { PrismaModule } from 'src/prisma';
import { TagModule } from 'src/tags/tag.module';
import { CableController } from './cable/cable.controller';
import { CableService } from './cable/cable.service';
import { PortCascadeService } from './cable/port-cascade.service';
import { ConnectedEndpointService } from './connected-endpoint/connected-endpoint.service';
import { ConnectionController } from './connection/connection.controller';
import { ConnectionService } from './connection/connection.service';
import { ConsolePortController } from './console-port/console-port.controller';
import { ConsolePortService } from './console-port/console-port.service';
import { ConsoleServerPortController } from './console-server-port/console-server-port.controller';
import { ConsoleServerPortService } from './console-server-port/console-server-port.service';
import { DevicePrimaryIpController } from './device-primary-ip/device-primary-ip.controller';
import { DevicePrimaryIpService } from './device-primary-ip/device-primary-ip.service';
import { FrontPortController } from './front-port/front-port.controller';
import { FrontPortService } from './front-port/front-port.service';
import { InterfaceController } from './interface/interface.controller';
import { InterfaceService } from './interface/interface.service';
import { PowerOutletController } from './power-outlet/power-outlet.controller';
import { PowerOutletService } from './power-outlet/power-outlet.service';
import { PowerPortController } from './power-port/power-port.controller';
import { PowerPortService } from './power-port/power-port.service';
import { RackAssignmentController } from './rack-assignment/rack-assignment.controller';
import { RackAssignmentService } from './rack-assignment/rack-assignment.service';
import { RackRoleController } from './rack-role/rack-role.controller';
import { RackRoleService } from './rack-role/rack-role.service';
import { RackController } from './rack/rack.controller';
import { RackService } from './rack/rack.service';
import { RearPortController } from './rear-port/rear-port.controller';
import { RearPortService } from './rear-port/rear-port.service';

@Module({
  imports: [PrismaModule, NetplanModule, TagModule, CascadeDeleteModule],
  controllers: [
    InterfaceController,
    RackController,
    RackAssignmentController,
    RackRoleController,
    CableController,
    ConsolePortController,
    ConsoleServerPortController,
    FrontPortController,
    RearPortController,
    PowerPortController,
    PowerOutletController,
    ConnectionController,
    DevicePrimaryIpController,
  ],
  providers: [
    InterfaceService,
    RackService,
    RackAssignmentService,
    RackRoleService,
    CableService,
    PortCascadeService,
    ConsolePortService,
    ConsoleServerPortService,
    FrontPortService,
    RearPortService,
    PowerPortService,
    PowerOutletService,
    ConnectionService,
    ConnectedEndpointService,
    DevicePrimaryIpService,
  ],
  exports: [
    InterfaceService,
    RackService,
    RackRoleService,
    CableService,
    ConsolePortService,
    ConsoleServerPortService,
    FrontPortService,
    RearPortService,
    PowerPortService,
    PowerOutletService,
    ConnectionService,
  ],
})
export class DcimModule {}
