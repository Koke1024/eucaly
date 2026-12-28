import os from 'node:os';
import path from 'node:path';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js';

export async function connect(home: string, readOnly = false) {
  const transport = new StdioClientTransport({
    command: process.execPath,
    args: [path.resolve('bin/eucaly-mcp.cjs'), ...(readOnly ? ['--read-only'] : [])],
    env: { EUCALY_HOME: home },
    cwd: os.tmpdir(), // No dependence on the client's working directory.
    stderr: 'pipe'
  });
  let stderr = '';
  transport.stderr?.on('data', (data) => {
    stderr += data.toString();
  });
  const client = new Client({ name: 'eucaly-integration-test', version: '1.0.0' });
  await client.connect(transport);
  return {
    client,
    stderr: () => stderr,
    async tool(name: string, args: Record<string, unknown> = {}) {
      const result = await client.callTool({ name, arguments: args });
      const texts = (result.content as Array<{ type: string; text?: string }>)
        .filter((c) => c.type === 'text')
        .map((c) => c.text)
        .join('\n');
      return {
        error: result.isError === true,
        text: texts,
        data: result.structuredContent as Record<string, any> | undefined
      };
    }
  };
}
