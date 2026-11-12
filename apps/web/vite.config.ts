import {
  isWebvmTerminalPath,
  WEBVM_TERMINAL_HTML,
  WEBVM_TERMINAL_ISOLATION_HEADERS,
} from '@hydrahost/plugin-webvm-terminal/server';
import { BROWSER_SHARED_PACKAGES } from '@hydrahost/plugins-config/shared';
import { REACT_SINGLETON_DEDUPE } from '@repo/vite-config/dedupe';
import {
  DEV_PROXY_FORWARDING,
  devAllowedHosts,
  devBindHost,
  devEnvConfigStub,
  devStrictPort,
} from '@repo/vite-config/dev-server';
import { pluginPackageLookup, serverOnlyImportReason } from '@repo/vite-config/plugin-import-guard';
import { duplicateSharedPackages } from '@repo/vite-config/shared-package-guard';
import tailwindcss from '@tailwindcss/vite';
import { devtools } from '@tanstack/devtools-vite';
import tanstackRouter from '@tanstack/router-plugin/vite';
import react from '@vitejs/plugin-react';
import fs from 'fs';
import { createRequire } from 'node:module';
import path from 'path';
import { defineConfig, loadEnv, type Plugin, type ResolvedConfig } from 'vite';

const DEFAULT_BRAND_NAME = 'BoSS';
const MANIFEST_PUBLIC_PATH = '/site.webmanifest';

const webRequire = createRequire(import.meta.url);
const pluginsConfigPkgPath = path.resolve(__dirname, '../../packages/plugins-config/package.json');
const webImporter = path.resolve(__dirname, './src/main.tsx');

function isInjectedWorkspaceId(id: string): boolean {
  return id === '@repo/ui' || id.startsWith('@repo/ui/') || id === 'lucide-react' || id.startsWith('lucide-react/');
}

function resolveInjectedWorkspacePackages(): Plugin {
  return {
    name: 'resolve-injected-workspace-packages',
    enforce: 'pre',
    async resolveId(id, _importer, options) {
      if (!isInjectedWorkspaceId(id)) return undefined;
      const resolved = await this.resolve(id, webImporter, { ...options, skipSelf: true });
      return resolved ?? undefined;
    },
  };
}

function optionalPluginPackageIds(pkg: unknown): string[] {
  if (typeof pkg !== 'object' || pkg === null || !('optionalDependencies' in pkg)) return [];
  const deps = pkg.optionalDependencies;
  if (typeof deps !== 'object' || deps === null) return [];
  return Object.keys(deps).filter((id) => id.startsWith('@hydrahost/plugin-'));
}

// Owned by withheld plugins rather than by apps/web, so they are absent from the public mirror.
// Vite only warns on an unresolvable include, but a warning naming a nonexistent package misleads.
const optionalPrebundle = ['react-simple-maps'].filter((id) => {
  try {
    webRequire.resolve(id);
    return true;
  } catch {
    return false;
  }
});

const pluginsConfigPkg: unknown = JSON.parse(fs.readFileSync(pluginsConfigPkgPath, 'utf8'));

function escapeHtml(value: string): string {
  return value.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}

function brandingPlugin(brandName: string): Plugin {
  const applyBrand = (manifestJson: string): string => {
    const manifest: Record<string, unknown> = JSON.parse(manifestJson);
    manifest.name = brandName;
    manifest.short_name = brandName;
    return `${JSON.stringify(manifest, null, 2)}\n`;
  };

  let resolved: ResolvedConfig;
  return {
    name: 'brokkr-branding',
    configResolved(config) {
      resolved = config;
    },
    transformIndexHtml(html) {
      return html.replace(/<title>[^<]*<\/title>/, `<title>${escapeHtml(brandName)}</title>`);
    },
    configureServer(server) {
      server.middlewares.use((req, res, next) => {
        if (req.url?.split('?')[0] !== MANIFEST_PUBLIC_PATH) return next();
        const source = path.resolve(__dirname, 'public/site.webmanifest');
        res.setHeader('Content-Type', 'application/manifest+json');
        res.end(applyBrand(fs.readFileSync(source, 'utf-8')));
      });
    },
    closeBundle() {
      if (!resolved) return;
      const output = path.resolve(resolved.root, resolved.build.outDir, 'site.webmanifest');
      if (fs.existsSync(output)) {
        fs.writeFileSync(output, applyBrand(fs.readFileSync(output, 'utf-8')));
      }
    },
  };
}

// Serves `/webvm-terminal` as its own cross-origin-isolated popup document (SharedArrayBuffer for
// CheerpX); the main app deliberately carries no COOP/COEP — isolation breaks third-party iframes.
function webvmTerminalHeaders(): Plugin {
  return {
    name: 'webvm-terminal-headers',
    configureServer(server) {
      server.middlewares.use((req, res, next) => {
        // Fast path: most requests (HMR pings, /src/*, assets) skip the work.
        const url = req.url ?? '';
        if (!url.startsWith('/webvm-terminal')) return next();
        const pathname = url.split('?')[0];
        if (isWebvmTerminalPath(pathname)) {
          for (const [name, value] of Object.entries(WEBVM_TERMINAL_ISOLATION_HEADERS)) {
            res.setHeader(name, value);
          }
          if (pathname !== WEBVM_TERMINAL_HTML) {
            req.url = WEBVM_TERMINAL_HTML + url.slice(pathname.length);
          }
        }
        next();
      });
    },
  };
}

// a shared package bundled twice gives a plugin chunk its own React or router, and its context lookups fail.
function sharedPackageGuard(): Plugin {
  return {
    name: 'shared-package-guard',
    apply: 'build',
    generateBundle() {
      const copies = [...duplicateSharedPackages(this.getModuleIds(), BROWSER_SHARED_PACKAGES)].map(
        ([name, dirs]) => `shared package ${name} is bundled from ${dirs.length} copies: ${dirs.join(', ')}`,
      );
      if (copies.length > 0) this.error(copies.join('\n'));
    },
  };
}

// plugin frontend code ships to the browser, so a server-only import there fails the build instead of the page.
function pluginImportGuard(): Plugin {
  const pluginPackageOf = pluginPackageLookup();
  return {
    name: 'plugin-import-guard',
    apply: 'build',
    enforce: 'pre',
    resolveId(source, importer) {
      const reason = serverOnlyImportReason(source);
      if (reason !== undefined && importer !== undefined && pluginPackageOf(importer) !== undefined) {
        this.error(`${importer} imports ${source}: ${reason}`);
      }
      return null;
    },
  };
}

export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, process.cwd(), '');
  const brandName = (process.env.VITE_BRAND_NAME ?? env.VITE_BRAND_NAME)?.trim() || DEFAULT_BRAND_NAME;

  return {
    plugins: [
      brandingPlugin(brandName),
      resolveInjectedWorkspacePackages(),
      devtools(),
      tanstackRouter({ target: 'react', autoCodeSplitting: true }),
      react(),
      tailwindcss(),
      webvmTerminalHeaders(),
      devEnvConfigStub(),
      sharedPackageGuard(),
      pluginImportGuard(),
    ],
    resolve: {
      alias: {
        '@': path.resolve(__dirname, './src'),
        '~': path.resolve(__dirname, './src'),
      },
      dedupe: [
        ...new Set([...REACT_SINGLETON_DEDUPE, ...BROWSER_SHARED_PACKAGES]),
        // Injected workspace copies resolve from the workspace root, not apps/web/node_modules.
        '@repo/ui',
        'lucide-react',
        'sonner',
        'react-hook-form',
        '@hookform/resolvers',
      ],
    },
    optimizeDeps: {
      include: [
        '@repo/database',
        '@hydrahost/plugin-sdk',
        // the slot context must be one instance for the host and every plugin chunk.
        '@hydrahost/plugin-sdk/react',
        // CJS plugin manifests only expose named exports after esbuild interop.
        '@hydrahost/plugins-config/frontend',
        '@tanstack/react-router',
        // Lazily loaded by the webvm-terminal plugin; pre-bundled so the first VM boot doesn't
        // hit a "new dependencies optimized" reload mid-initialization.
        '@xterm/xterm',
        '@xterm/addon-fit',
        ...optionalPrebundle,
      ],
      // Contract schemas must hot-reload with form changes; a pre-bundled copy can silently validate the old shape.
      // plugin frontends stay out of the plugins-config prebundle, so dev serves their live modules.
      exclude: ['@repo/api-client', '@repo/cli', ...optionalPluginPackageIds(pluginsConfigPkg)],
    },
    build: {
      commonjsOptions: {
        include: [
          /node_modules/,
          /packages[\\/]database/,
          /packages[\\/]api-client/,
          /packages[\\/]plugin-sdk/,
          /packages[\\/]plugins-config/,
        ],
      },
      rollupOptions: {
        input: {
          main: path.resolve(__dirname, 'index.html'),
          // The cross-origin-isolated popup document (see webvmTerminalHeaders).
          webvmTerminal: path.resolve(__dirname, 'webvm-terminal.html'),
        },
      },
    },
    server: {
      host: devBindHost(),
      allowedHosts: devAllowedHosts(),
      // The dev bundle carries an injected runtime config, so nothing may read this server cross-origin.
      cors: false,
      port: Number(process.env.PORT || 5173),
      strictPort: devStrictPort(),
      // COOP/COEP are NOT set globally — cross-origin isolation breaks embedded third-party
      // iframes (e.g. Stripe Elements); `webvmTerminalHeaders` sets them per-document instead.
      proxy: {
        '/api': {
          target: process.env.API_PROXY_TARGET || 'http://localhost:3000',
          ...DEV_PROXY_FORWARDING,
        },
      },
    },
  };
});
