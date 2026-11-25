import { createPluginLinks, createPluginRoutes } from '@hydrahost/plugin-sdk/router';

import { pluginManifest } from '../manifest';

// written by hand: a union derived from the table would be circular, because the pages that build the table import
// Link from this module. routes.ts checks it against the table.
export type HelloWorldPath = '/' | '/about' | '/topics' | '/topics/$topic';

export const { definePluginRoute, lazyPluginRoute, defineRoutes } = createPluginRoutes(pluginManifest.id);

export const { Link, useNavigate, redirect, pluginHref } = createPluginLinks<HelloWorldPath>(pluginManifest.id);
