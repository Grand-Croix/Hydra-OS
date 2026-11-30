import { Module, type OnModuleInit } from '@nestjs/common';

import { BootWatchModule } from '../boot-watch/boot-watch.module';
import { WaitForDhcpOfferStep } from '../boot-watch/steps/wait-for-dhcp-offer.step';
import { WaitForIpxeChainStep } from '../boot-watch/steps/wait-for-ipxe-chain.step';
import { CollectionModule } from '../collection/collection.module';
import { CollectHardwareStep } from '../collection/steps/collect-hardware.step';
import { ProbeSerialPortStep } from '../collection/steps/probe-serial-port.step';
import { WaitForHydraOsLiveStep } from '../collection/steps/wait-for-hydraos-live.step';
import { HydraOsLiveModule } from '../hydraos-live/hydraos-live.module';
import { HydraOsLiveCheckStep } from '../hydraos-live/steps/hydraos-live-check.step';
import { LifecycleDeployModule } from '../lifecycle-deploy/lifecycle-deploy.module';
import { WaitForAgentSessionStep } from '../lifecycle-deploy/steps/wait-for-agent-session.step';
import { WipeDisksStep } from '../lifecycle-deploy/steps/wipe-disks.step';
import { OobModule } from '../oob/oob.module';
import { DisableOsBootStep } from '../oob/redfish/steps/disable-os-boot.step';
import { RedfishStandardizeStep } from '../oob/redfish/steps/redfish-standardize.step';
import { PcPowerOffStep } from '../oob/steps/pc-power-off.step';
import { PcPowerOnStep } from '../oob/steps/pc-power-on.step';
import { PcSetBootDeviceStep } from '../oob/steps/pc-set-boot-device.step';
import { PcValidateIpmiStep } from '../oob/steps/pc-validate-ipmi.step';
import { PcVerifyBootDeviceStep } from '../oob/steps/pc-verify-boot-device.step';
import { PcVerifyPowerOffStep } from '../oob/steps/pc-verify-power-off.step';
import { PcVerifyPowerOnStep } from '../oob/steps/pc-verify-power-on.step';
import { registerSagaDef } from '../saga-framework/saga-registry';

import { buildCommissionSaga } from './commission.workflow';

@Module({
  imports: [OobModule, HydraOsLiveModule, CollectionModule, LifecycleDeployModule, BootWatchModule],
})
export class CommissionModule implements OnModuleInit {
  constructor(
    private readonly validateIpmi: PcValidateIpmiStep,
    private readonly redfishStandardize: RedfishStandardizeStep,
    private readonly hydraOsLiveCheck: HydraOsLiveCheckStep,
    private readonly disableOsBoot: DisableOsBootStep,
    private readonly pcPowerOff: PcPowerOffStep,
    private readonly pcVerifyPowerOff: PcVerifyPowerOffStep,
    private readonly pcSetBootDevice: PcSetBootDeviceStep,
    private readonly pcVerifyBootDevice: PcVerifyBootDeviceStep,
    private readonly pcPowerOn: PcPowerOnStep,
    private readonly pcVerifyPowerOn: PcVerifyPowerOnStep,
    private readonly waitForDhcpOffer: WaitForDhcpOfferStep,
    private readonly waitForIpxeChain: WaitForIpxeChainStep,
    private readonly waitForHydraOsLive: WaitForHydraOsLiveStep,
    private readonly waitForAgentSession: WaitForAgentSessionStep,
    private readonly wipeDisks: WipeDisksStep,
    private readonly collectHardware: CollectHardwareStep,
    private readonly probeSerialPort: ProbeSerialPortStep,
  ) {}

  onModuleInit(): void {
    registerSagaDef(
      buildCommissionSaga({
        validateIpmi: this.validateIpmi,
        redfishStandardize: this.redfishStandardize,
        hydraOsLiveCheck: this.hydraOsLiveCheck,
        disableOsBoot: this.disableOsBoot,
        pcPowerOff: this.pcPowerOff,
        pcVerifyPowerOff: this.pcVerifyPowerOff,
        pcSetBootDevice: this.pcSetBootDevice,
        pcVerifyBootDevice: this.pcVerifyBootDevice,
        pcPowerOn: this.pcPowerOn,
        pcVerifyPowerOn: this.pcVerifyPowerOn,
        waitForDhcpOffer: this.waitForDhcpOffer,
        waitForIpxeChain: this.waitForIpxeChain,
        waitForHydraOsLive: this.waitForHydraOsLive,
        waitForAgentSession: this.waitForAgentSession,
        wipeDisks: this.wipeDisks,
        collectHardware: this.collectHardware,
        probeSerialPort: this.probeSerialPort,
      }),
    );
  }
}
