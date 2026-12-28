import { build } from 'esbuild';
import { mkdir, writeFile, chmod } from 'node:fs/promises';
// CLI と MCP サーバーだけをソースから実行できる形にまとめる（bin/ のラッパーと tests が dist/ を参照する）。
// デスクトップアプリ本体（エンジン・画面）は Tauri 版の `npm run tauri:prepare` / `npm run tauri:build` で作る。
await Promise.all([
  build({ entryPoints: ['src/cli/index.ts'], outfile: 'dist/cli/index.cjs', bundle: true, platform: 'node', format: 'cjs', banner: { js: '#!/usr/bin/env node' } }),
  build({ entryPoints: ['src/mcp/index.ts'], outfile: 'dist/mcp/index.cjs', bundle: true, platform: 'node', format: 'cjs', banner: { js: '#!/usr/bin/env node' } })
]);
await mkdir('bin', { recursive: true });
await writeFile('bin/eucaly.cjs', '#!/usr/bin/env node\nrequire("../dist/cli/index.cjs");\n');
await chmod('bin/eucaly.cjs', 0o755);
await writeFile('bin/eucaly-mcp.cjs', '#!/usr/bin/env node\nrequire("../dist/mcp/index.cjs");\n');
await chmod('bin/eucaly-mcp.cjs', 0o755);
