/// <reference types="vite/client" />

declare module '*.css' {
  const content: string;
  export default content;
}

// Provided by docsSearchIndexPlugin in vite.config.ts.
declare module 'virtual:docs-search-index' {
  const texts: Record<string, string>;
  export default texts;
}

// Provided by pluginDocsPlugin in vite.config.ts.
declare module 'virtual:plugin-docs' {
  export const pluginDocSections: import('../plugin-docs').CollectedPluginDocs['sections'];
  export const pluginDocPages: (Omit<import('../plugin-docs').PluginDocPage, 'abs'> & {
    load: () => Promise<{ default: import('react').ComponentType<Record<string, unknown>> }>;
  })[];
}
