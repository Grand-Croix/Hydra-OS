// Accelerator/baseboard-subcomponent chassis, never the host: AMI's MI300X HMC lists only OAM_0..7,
// UBB, RETIMER_*, EROT and *_FPGA; HGX exposes an HGX_Baseboard_N GPU baseboard with no NICs/storage.
const ACCELERATOR_CHASSIS_RE =
  /^(?:OAM|UBB|HGX|GPU|RETIMER|NVSWITCH|NVLINK|EROT|PCIESWITCH)(?:[_-]?\d+)?$|^HGX[_-]Baseboard(?:[_-]?\d+)?$|FPGA$/i;

/** A Systems-collection member that is the host, not an accelerator baseboard. */
export function isHostSystemPath(path: string): boolean {
  return !ACCELERATOR_CHASSIS_RE.test(path.replace(/\/+$/, '').split('/').pop() ?? '');
}
