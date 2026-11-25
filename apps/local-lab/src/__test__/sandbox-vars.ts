// set in process.env, not stubbed: `vi.unstubAllEnvs()` restores these values, never the developer's.
export const SANDBOX_VARS = {
  LOCAL_STATE: 'local-state',
  HOME: 'home',
  XDG_DATA_HOME: 'xdg-data',
  XDG_STATE_HOME: 'xdg-state',
  XDG_CACHE_HOME: 'xdg-cache',
  DEVENV_ROOT: 'devenv-root',
  DEVENV_STATE: 'devenv-state',
  DEVENV_RUNTIME: 'devenv-runtime',
};

// each of these names one file or dir of a running stack; unset, the code derives it from the vars above.
export const DERIVED_VARS = ['PC_SOCKET_PATH', 'VRRP_SIM_STATE_DIR', 'LOCAL_FLEET_PATH'];
