// Display only: the stored role value is unchanged, so filters and sorting still send the raw value.
// The admin CLI and the admin search SQL keep narrow copies; their specs pin them to this map.
export const DEVICE_ROLE_LABELS: Record<string, string> = {
  Bridge: 'Zone Controller',
  NetworkSwitch: 'Network switch',
  RackBrush: 'Rack brush',
  PatchPanel: 'Patch panel',
};

export function deviceRoleLabel(role: string | null): string {
  return role ? (DEVICE_ROLE_LABELS[role] ?? role) : 'No role';
}
