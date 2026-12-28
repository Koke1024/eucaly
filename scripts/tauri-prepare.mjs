import { build } from 'esbuild';
import { build as viteBuild } from 'vite';
import fs from 'node:fs/promises';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
const exec = promisify(execFile);
const target = process.env.EUCALY_TAURI_TARGET || `${process.arch === 'arm64' ? 'aarch64' : 'x86_64'}-${process.platform === 'darwin' ? 'apple-darwin' : process.platform === 'win32' ? 'pc-windows-msvc' : 'unknown-linux-gnu'}`;
if (!/^(aarch64|x86_64)-(apple-darwin|pc-windows-msvc)$/.test(target)) throw new Error(`Unsupported portable target: ${target}. This edition packages macOS and Windows.`);
const platform = target.includes('windows') ? 'win32' : target.includes('darwin') ? 'darwin' : 'linux';
const arch = target.startsWith('aarch64') ? 'arm64' : 'x64';
const nodeVersion = '24.22.2';
const root = path.resolve('src-tauri'); const engine = path.join(root, 'engine');
const cache = path.resolve('.cache/tauri'); await fs.mkdir(cache, { recursive: true });
await fs.mkdir(path.join(root, 'binaries'), { recursive: true });
await fs.rm(engine, { recursive: true, force: true }); await fs.mkdir(engine, { recursive: true });
const filename = `node-v${nodeVersion}-${platform === 'win32' ? 'win' : platform}-${arch}.${platform === 'win32' ? 'zip' : 'tar.gz'}`;
const base = `https://nodejs.org/dist/v${nodeVersion}/`;
const sumsResponse = await fetch(base + 'SHASUMS256.txt'); if (!sumsResponse.ok) throw new Error('Cannot fetch Node checksums.');
const sums = await sumsResponse.text(); const expected = sums.split('\n').find(line => line.endsWith(`  ${filename}`))?.split(' ')[0];
if (!expected) throw new Error(`No official Node archive for ${target}`);
const archive = path.join(cache, filename);
try { await fs.access(archive); } catch {
  const response = await fetch(base + filename); if (!response.ok) throw new Error(`Node download failed: ${response.status}`);
  await fs.writeFile(archive, new Uint8Array(await response.arrayBuffer()));
}
const actual = createHash('sha256').update(await fs.readFile(archive)).digest('hex');
if (actual !== expected) throw new Error('Node archive checksum mismatch.');
const extracted = path.join(cache, `node-v${nodeVersion}-${platform === 'win32' ? 'win' : platform}-${arch}`);
if (platform === 'win32') {
  if (process.platform === 'win32') await exec('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', 'Expand-Archive -LiteralPath $env:EUCALY_ARCHIVE -DestinationPath $env:EUCALY_EXTRACT -Force'], { env: { ...process.env, EUCALY_ARCHIVE: archive, EUCALY_EXTRACT: cache } });
  else await exec('unzip', ['-q', '-o', archive, '-d', cache]);
} else await exec('tar', ['-xzf', archive, '-C', cache]);
const node = path.join(root, 'binaries', `eucaly-node-${target}${platform === 'win32' ? '.exe' : ''}`);
await fs.copyFile(path.join(extracted, platform === 'win32' ? 'node.exe' : 'bin/node'), node); await fs.chmod(node, 0o755);
await fs.copyFile(path.join(extracted, 'LICENSE'), path.join(engine, 'LICENSE-Node.txt'));

// Bundle JavaScript, but keep the PTY workers, helper and native modules as files.
await build({ entryPoints: ['src/tauri/engine.ts'], outfile: path.join(engine, 'index.cjs'), bundle: true, platform: 'node', target: 'node24', format: 'cjs', external: ['node-pty'] });
await build({ entryPoints: ['src/mcp/index.ts'], outfile: path.join(engine, 'eucaly-mcp.cjs'), bundle: true, platform: 'node', target: 'node24', format: 'cjs' });
await build({ entryPoints: ['src/cli/index.ts'], outfile: path.join(engine, 'eucaly.cjs'), bundle: true, platform: 'node', target: 'node24', format: 'cjs' });
const pty = path.join(engine, 'node_modules/node-pty'); await fs.mkdir(pty, { recursive: true });
for (const file of ['package.json', 'LICENSE', 'lib', `prebuilds/${platform}-${arch}`]) {
  await fs.cp(path.join('node_modules/node-pty', file), path.join(pty, file), { recursive: true, filter: source => !/\.(pdb|map)$/.test(source) && !source.endsWith('.test.js') });
}
if (platform !== 'win32') await fs.chmod(path.join(pty, `prebuilds/${platform}-${arch}/spawn-helper`), 0o755);
await fs.writeFile(path.join(engine, 'runtime.json'), JSON.stringify({ nodeVersion, nodeArchive: filename, sha256: actual, target, nodePtyVersion: JSON.parse(await fs.readFile('node_modules/node-pty/package.json', 'utf8')).version }, null, 2));
await viteBuild({ configFile: 'vite.tauri.config.mts' });
console.log(`Prepared Tauri ${target}: Node ${nodeVersion} (SHA-256 verified), PTY, shared engine, MCP, CLI, frontend.`);
