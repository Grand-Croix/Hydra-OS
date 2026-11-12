import fs from 'node:fs';
import path from 'node:path';
import { parse } from 'yaml';
import { DEFAULT_DOC_ORDER } from './src/lib/doc-order.ts';

export interface PluginDocsSource {
  id: string;
  label: string;
  dir: string;
}

export interface PluginDocPage {
  slug: string;
  title: string;
  description: string;
  section: string;
  order: number;
  file: string;
  abs: string;
}

export interface CollectedPluginDocs {
  sections: { key: string; label: string }[];
  pages: PluginDocPage[];
}

const FRONTMATTER = /^---\r?\n([\s\S]*?)\r?\n---/;

export function parseFrontmatter(source: string): Record<string, unknown> {
  const block = FRONTMATTER.exec(source)?.[1];
  if (block === undefined) return {};
  const parsed: unknown = parse(block);
  if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) return {};
  return Object.fromEntries(Object.entries(parsed));
}

export function escapeGlob(dir: string): string {
  return dir.replace(/[()[\]{}*?!+@]/g, '\\$&');
}

export function mdxFiles(dir: string): string[] {
  return fs
    .readdirSync(dir, { withFileTypes: true })
    .flatMap((entry) => {
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) return mdxFiles(full);
      return entry.name.endsWith('.mdx') ? [full] : [];
    })
    .sort();
}

function parsePageFrontmatter(id: string, rel: string, source: string): Record<string, unknown> {
  try {
    return parseFrontmatter(source);
  } catch (error) {
    throw new Error(`${id}: ${rel} has invalid frontmatter: ${error instanceof Error ? error.message : String(error)}`);
  }
}

/** Pages live under `plugins/<id>/`, so a plugin can never take a core slug; `index.mdx` is the plugin landing page. */
export function collectPluginDocs(sources: readonly PluginDocsSource[]): CollectedPluginDocs {
  const pages = sources.flatMap((source) =>
    mdxFiles(source.dir).map((abs): PluginDocPage => {
      const rel = path.relative(source.dir, abs).split(path.sep).join('/');
      const fm = parsePageFrontmatter(source.id, rel, fs.readFileSync(abs, 'utf8'));
      if (typeof fm.title !== 'string' || fm.title === '') {
        throw new Error(`${source.id}: ${rel} has no title in its frontmatter (the title must be a string)`);
      }
      if (fm.order != null && !(typeof fm.order === 'number' && Number.isFinite(fm.order))) {
        throw new Error(`${source.id}: ${rel} has an invalid order in its frontmatter (the order must be a number)`);
      }
      const stem = rel.replace(/\.mdx$/, '');
      return {
        slug: stem === 'index' ? `plugins/${source.id}` : `plugins/${source.id}/${stem}`,
        title: fm.title,
        description: typeof fm.description === 'string' ? fm.description : '',
        section: `plugin-${source.id}`,
        order: typeof fm.order === 'number' ? fm.order : DEFAULT_DOC_ORDER,
        file: `plugins/${source.id}/${rel}`,
        abs,
      };
    }),
  );
  const populated = new Set(pages.map((page) => page.section));
  return {
    sections: sources
      .filter((source) => populated.has(`plugin-${source.id}`))
      .map((source) => ({ key: `plugin-${source.id}`, label: source.label })),
    pages,
  };
}

export function pluginDocsModule(collected: CollectedPluginDocs): string {
  const pages = collected.pages.map(
    ({ abs, ...page }) => `{...${JSON.stringify(page)},load:()=>import(${JSON.stringify(abs)})}`,
  );
  return [
    `export const pluginDocSections=${JSON.stringify(collected.sections)};`,
    `export const pluginDocPages=[${pages.join(',')}];`,
  ].join('\n');
}

export function pluginSearchTexts(collected: CollectedPluginDocs): Record<string, string> {
  return Object.fromEntries(
    collected.pages.map((page) => [page.file, fs.readFileSync(page.abs, 'utf8').toLowerCase()]),
  );
}

export function createCollectionTracker() {
  let failed = false;
  return {
    collect(sources: readonly PluginDocsSource[]): CollectedPluginDocs {
      try {
        const collected = collectPluginDocs(sources);
        failed = false;
        return collected;
      } catch (error) {
        failed = true;
        throw error;
      }
    },
    hasFailed: () => failed,
  };
}
