import { describe, expect, it } from 'vitest';

import { teachingInstructions, withInstructions } from './mcp-teaching';

const initialize = JSON.stringify({
  jsonrpc: '2.0',
  id: 1,
  result: { protocolVersion: '2025-06-18', instructions: 'Follow these workflows.' },
});
const toolsList = JSON.stringify({ jsonrpc: '2.0', id: 2, result: { tools: [] } });

describe('withInstructions', () => {
  it('prepends the text to the initialize instructions in an SSE body', () => {
    const body = `event: message\ndata: ${initialize}\n\n`;
    const out = withInstructions(body, 'READ FIRST');
    expect(out.startsWith('event: message\ndata: ')).toBe(true);
    expect(JSON.parse(out.split('data: ')[1]).result.instructions).toBe('READ FIRST\n\nFollow these workflows.');
  });

  it('prepends the text to a plain JSON initialize body', () => {
    expect(JSON.parse(withInstructions(initialize, 'READ FIRST')).result.instructions).toBe(
      'READ FIRST\n\nFollow these workflows.',
    );
  });

  it('leaves other responses untouched', () => {
    expect(withInstructions(`data: ${toolsList}\n\n`, 'READ FIRST')).toBe(`data: ${toolsList}\n\n`);
    expect(withInstructions('event: message\n', 'READ FIRST')).toBe('event: message\n');
  });
});

describe('teachingInstructions', () => {
  it('embeds the building pages guide without its mdx wrapper', () => {
    const text = teachingInstructions();
    expect(text).toContain('overview-listing-page');
    expect(text).toContain('## Anatomy');
    expect(text).not.toContain('<Meta');
    expect(text).not.toContain('import { Meta }');
  });
});
