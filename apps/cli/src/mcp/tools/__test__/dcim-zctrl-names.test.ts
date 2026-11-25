import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js';
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { describe, expect, it } from 'vitest';
import { registerDcimTools } from '../dcim.js';

// A tool name is a contract for outside clients: the new name registers and the old one stays registered.
async function dcimTools() {
  const server = new McpServer({ name: 'test', version: '0.0.0' });
  registerDcimTools(server);
  const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair();
  const client = new Client({ name: 'test-client', version: '0.0.0' });
  await Promise.all([server.connect(serverTransport), client.connect(clientTransport)]);
  const { tools } = await client.listTools();
  await client.close();
  return tools;
}

describe('dcim MCP tool names', () => {
  it('registers list_zctrls', async () => {
    const tools = await dcimTools();
    const tool = tools.find((t) => t.name === 'list_zctrls');

    expect(tool).toBeDefined();
    expect(tool?.description).not.toMatch(/^Deprecated/);
  });

  it('keeps list_bridges registered and marks it deprecated', async () => {
    const tools = await dcimTools();
    const tool = tools.find((t) => t.name === 'list_bridges');

    expect(tool).toBeDefined();
    expect(tool?.description).toMatch(/^Deprecated/);
    expect(tool?.description).toContain('list_zctrls');
  });

  it('gives both names the same parameters, so a caller can switch by name alone', async () => {
    const tools = await dcimTools();
    const canonical = tools.find((t) => t.name === 'list_zctrls');
    const retired = tools.find((t) => t.name === 'list_bridges');

    expect(Object.keys(retired?.inputSchema.properties ?? {})).toEqual(
      Object.keys(canonical?.inputSchema.properties ?? {}),
    );
  });
});
