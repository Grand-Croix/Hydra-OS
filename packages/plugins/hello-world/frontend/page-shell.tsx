import type { ReactNode } from 'react';

import { pluginManifest } from '../manifest';

import { Link, type HelloWorldPath } from './router';

export function PageShell({ current, children }: { current: HelloWorldPath; children: ReactNode }) {
  return (
    <div style={{ padding: '1.5rem', maxWidth: '64rem', fontFamily: 'system-ui, sans-serif' }}>
      <div
        style={{
          fontSize: '0.6875rem',
          letterSpacing: '0.06em',
          textTransform: 'uppercase',
          opacity: 0.6,
          marginBottom: '0.25rem',
        }}
      >
        plugin · {pluginManifest.id}
      </div>
      <h1 style={{ fontSize: '1.75rem', fontWeight: 700, margin: 0, marginBottom: '1rem' }}>Hello World</h1>

      <nav style={{ display: 'flex', gap: '1rem', marginBottom: '1.5rem', fontSize: '0.875rem' }}>
        <SubNavItem active={current === '/'}>
          <Link to="/">Overview</Link>
        </SubNavItem>
        <SubNavItem active={current === '/about'}>
          <Link to="/about">About</Link>
        </SubNavItem>
        <SubNavItem active={current === '/topics'}>
          <Link to="/topics">Topics</Link>
        </SubNavItem>
      </nav>

      {children}
    </div>
  );
}

function SubNavItem({ active, children }: { active: boolean; children: ReactNode }) {
  return (
    <span
      style={{
        padding: '0.25rem 0.5rem',
        borderRadius: '0.25rem',
        background: active ? 'var(--accent, rgba(0,0,0,0.06))' : 'transparent',
        fontWeight: active ? 600 : 400,
      }}
    >
      {children}
    </span>
  );
}
