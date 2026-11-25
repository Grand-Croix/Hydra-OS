import { Outlet } from '@tanstack/react-router';
import { useState } from 'react';

import { PageShell } from '../page-shell';
import { definePluginRoute, Link } from '../router';

const TOPICS = [
  {
    id: 'routing',
    title: 'Routing',
    text: 'Each page is one entry of the route table in routes.ts. The host nests the entries by path.',
  },
  {
    id: 'loaders',
    title: 'Loaders',
    text: 'A loader runs before its page renders. The overview page reads its greetings that way.',
  },
  {
    id: 'lazy-pages',
    title: 'Lazy pages',
    text: 'A lazy entry loads its page module on the first visit. The about page is one.',
  },
];

export const TopicsRoute = definePluginRoute('/topics')({ component: TopicsLayout });

function TopicsLayout() {
  const [clicks, setClicks] = useState(0);

  return (
    <PageShell current="/topics">
      <p style={{ opacity: 0.7, fontSize: '0.9375rem', lineHeight: 1.5 }}>
        This layout stays mounted while you move between topics, so the counter keeps its value.
      </p>
      <button type="button" onClick={() => setClicks((value) => value + 1)} style={{ fontSize: '0.875rem' }}>
        Layout clicks: {clicks}
      </button>
      <nav style={{ display: 'flex', gap: '1rem', margin: '1rem 0', fontSize: '0.875rem' }}>
        {TOPICS.map((topic) => (
          <Link key={topic.id} to="/topics/$topic" params={{ topic: topic.id }}>
            {topic.title}
          </Link>
        ))}
      </nav>
      <Outlet />
    </PageShell>
  );
}

export const TopicsIndexRoute = definePluginRoute('/topics/')({ component: TopicsIndex });

function TopicsIndex() {
  return <p style={{ fontSize: '0.875rem', opacity: 0.6, margin: 0 }}>Pick a topic.</p>;
}

export const TopicRoute = definePluginRoute('/topics/$topic')({ component: TopicPage });

function TopicPage() {
  const { topic: id } = TopicRoute.useParams();
  const topic = TOPICS.find((candidate) => candidate.id === id);

  if (!topic) {
    return (
      <p style={{ fontSize: '0.875rem', margin: 0 }}>
        No topic named <code>{id}</code>.
      </p>
    );
  }
  return (
    <div style={{ lineHeight: 1.6 }}>
      <h2 style={{ fontSize: '1.125rem', fontWeight: 600, margin: 0, marginBottom: '0.75rem' }}>{topic.title}</h2>
      <p style={{ opacity: 0.7, fontSize: '0.9375rem' }}>{topic.text}</p>
    </div>
  );
}
