import path from 'node:path';
import os from 'node:os';
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import { VERSION } from '../shared/types';
import { DesktopClient } from '../shared/desktop-client';
import { createMcpServer } from './server';

const args = process.argv.slice(2);
const readOnly = args.includes('--read-only') || process.env.EUCALY_MCP_READ_ONLY === '1';
async function main() {
  if (args.includes('--help')) {
    console.log(
      `Eucaly MCP ${VERSION}\n\nUsage: eucaly-mcp [--read-only]\n       eucaly-mcp --config json|codex [--read-only]\n       eucaly-mcp --version\n\nDefault: MCP over stdio. Diagnostics go to stderr. Start Eucaly desktop first.\nEUCALY_HOME selects app state (default ~/.eucaly). --config prints settings only; it does not modify any AI client's configuration.`
    );
    return;
  }
  if (args.includes('--version')) {
    console.log(VERSION);
    return;
  }
  const configIndex = args.indexOf('--config');
  if (configIndex !== -1) {
    const format = args[configIndex + 1];
    const command = process.execPath;
    const serverArgs = [path.resolve(__filename), ...(readOnly ? ['--read-only'] : [])];
    const directory = path.resolve(process.env.EUCALY_HOME || path.join(os.homedir(), '.eucaly'));
    const env = { EUCALY_HOME: directory };
    if (format === 'json')
      console.log(JSON.stringify({ mcpServers: { eucaly: { command, args: serverArgs, env } } }, null, 2));
    else if (format === 'codex')
      console.log(
        `[mcp_servers.eucaly]\ncommand = ${JSON.stringify(command)}\nargs = ${JSON.stringify(serverArgs)}\n\n[mcp_servers.eucaly.env]\n${Object.entries(
          env
        )
          .map(([key, value]) => `${key} = ${JSON.stringify(value)}`)
          .join('\n')}`
      );
    else throw new Error('Use --config json or --config codex.');
    return;
  }
  if (args.some((arg) => arg !== '--read-only')) throw new Error('Unknown argument. Run eucaly-mcp --help.');
  const server = createMcpServer(new DesktopClient(undefined, { readOnly }), { readOnly });
  const transport = new StdioServerTransport();
  await server.connect(transport);
  let closing = false;
  const close = () => {
    if (closing) return;
    closing = true;
    void server.close().finally(() => {
      process.exitCode = 0;
    });
  };
  process.once('SIGINT', close);
  process.once('SIGTERM', close);
  process.stdin.once('end', close);
}

main().catch((error) => {
  console.error(`Eucaly MCP: ${error instanceof Error ? error.message : 'Startup failed.'}`);
  process.exitCode = 1;
});
