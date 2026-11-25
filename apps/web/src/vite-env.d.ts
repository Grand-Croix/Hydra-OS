/// <reference types="vite/client" />

interface ImportMetaEnv {
  // 'true' only in the local sim (set by devenv/modules/hub.nix per-process env); gates the MFA-enrollment skip.
  readonly VITE_LOCAL_SIMULATION_ENABLED: string;
  readonly VITE_STACKS_ENABLED: string;
}

interface ImportMeta {
  readonly env: ImportMetaEnv;
}

declare module 'virtual:brand' {
  import type { BrandModule } from '@hydrahost/plugin-sdk';
  const brand: BrandModule;
  export default brand;
  export const brandName: string;
}

declare module '*.css' {
  const content: string;
  export default content;
}

// The verify-email address arrives in router history state, not the URL, so it never lands in browser
// history, access logs, or the Referer header. Reachable from signup and login-recovery navigations only.
declare module '@tanstack/history' {
  interface HistoryState {
    email?: string;
  }
}
