import fs from 'node:fs/promises';
import path from 'node:path';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { createHash } from 'node:crypto';
import assert from 'node:assert/strict';
import { verifyTauriWindows } from './tauri-verify-windows.mjs';
const exec = promisify(execFile);
const { version } = JSON.parse(await fs.readFile('package.json', 'utf8'));
const target = process.env.EUCALY_TAURI_TARGET;
const platform = target ? target.includes('windows') ? 'win32' : target.includes('darwin') ? 'darwin' : 'linux' : process.platform;
const arch = target ? target.startsWith('aarch64') ? 'arm64' : 'x64' : process.arch;
const build = path.resolve(process.env.CARGO_TARGET_DIR || 'src-tauri/target', ...(target ? [target] : []), 'release');
const source = platform === 'darwin' ? path.join(build, 'bundle/macos/Eucaly.app') : path.join(build, 'eucaly-tauri.exe');
const executable = platform === 'darwin' ? path.join(source, 'Contents/MacOS/eucaly-tauri') : source;
assert(!(await fs.readFile(executable)).includes(Buffer.from('eucaly_smoke_report')), 'Do not package a smoke-test build. Rebuild without --features smoke-test.');
const output = path.resolve(`release/tauri/${version}/Eucaly-${platform}-${arch}`);
await fs.mkdir(output, { recursive: true });
if (platform === 'darwin') {
  const bundle = path.join(output, 'Eucaly.app');
  await fs.rm(bundle, { recursive: true, force: true });
  await fs.cp(source, bundle, { recursive: true });
  for (const [name, script] of [['eucaly', 'eucaly.cjs'], ['eucaly-mcp', 'eucaly-mcp.cjs']]) {
    const file = path.join(output, name);
    await fs.writeFile(file, `#!/bin/sh\nEUCALY_DIR=$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)\nunset ELECTRON_RUN_AS_NODE\nexec "$EUCALY_DIR/Eucaly.app/Contents/MacOS/eucaly-node" "$EUCALY_DIR/Eucaly.app/Contents/Resources/engine/${script}" "$@"\n`);
    await fs.chmod(file, 0o755);
  }
} else if (platform === 'win32') {
  await fs.copyFile(source, path.join(output, 'Eucaly.exe'));
  await fs.copyFile(path.join(build, 'eucaly-node.exe'), path.join(output, 'eucaly-node.exe'));
  await fs.rm(path.join(output, 'engine'), { recursive: true, force: true });
  await fs.cp(path.join(build, 'engine'), path.join(output, 'engine'), { recursive: true });
  for (const [name, script] of [['eucaly', 'eucaly.cjs'], ['eucaly-mcp', 'eucaly-mcp.cjs']]) {
    await fs.writeFile(path.join(output, `${name}.cmd`), `@echo off\r\nsetlocal\r\nset "ELECTRON_RUN_AS_NODE="\r\n"%~dp0eucaly-node.exe" "%~dp0engine\\${script}" %*\r\nexit /b %ERRORLEVEL%\r\n`);
  }
  await verifyTauriWindows(output, arch, version);
} else {
  throw new Error('Portable packaging is implemented for macOS and Windows. Use Tauri bundles on Linux.');
}
await fs.copyFile('docs/tauri.md', path.join(output, 'README.md'));
await fs.copyFile('docs/mcp.md', path.join(output, 'MCP.md'));
if (!process.argv.includes('--zip')) {
  console.log(`Created ${output}`);
  process.exit(0);
}
const archive = path.resolve(path.dirname(output), `Eucaly-${version}-${platform}-${arch}.zip`);
await fs.rm(archive, { force: true });
if (process.platform === 'win32') {
  await exec('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', 'Compress-Archive -LiteralPath $env:EUCALY_SOURCE -DestinationPath $env:EUCALY_ARCHIVE -Force'], { env: { ...process.env, EUCALY_SOURCE: output, EUCALY_ARCHIVE: archive } });
} else await exec('zip', ['-q', '-r', '-X', archive, path.basename(output)], { cwd: path.dirname(output) });
const hash = createHash('sha256').update(await fs.readFile(archive)).digest('hex');
await fs.writeFile(`${archive}.sha256`, `${hash}  ${path.basename(archive)}\n`);
console.log(`Created ${archive}\nSHA-256 ${hash}`);
