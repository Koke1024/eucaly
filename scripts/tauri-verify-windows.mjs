import fs from 'node:fs/promises';
import path from 'node:path';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';

// Read PE headers and import names without running Windows code on the build host.
export function inspectPE(data) {
  assert.equal(data.toString('ascii', 0, 2), 'MZ', 'Expected a Windows PE binary');
  const pe = data.readUInt32LE(0x3c);
  assert.equal(data.toString('ascii', pe, pe + 4), 'PE\0\0');
  const machine = data.readUInt16LE(pe + 4);
  const optional = pe + 24;
  assert.equal(data.readUInt16LE(optional), 0x20b, 'Expected a 64-bit PE image');
  const sections = [];
  const sectionTable = optional + data.readUInt16LE(pe + 20);
  for (let i = 0; i < data.readUInt16LE(pe + 6); i++) {
    const at = sectionTable + i * 40;
    sections.push({ va: data.readUInt32LE(at + 12), size: Math.max(data.readUInt32LE(at + 8), data.readUInt32LE(at + 16)), offset: data.readUInt32LE(at + 20) });
  }
  const offset = rva => {
    const section = sections.find(s => rva >= s.va && rva < s.va + s.size);
    assert(section, `PE RVA ${rva} is outside the section table`);
    return section.offset + rva - section.va;
  };
  const cstring = at => data.toString('ascii', at, data.indexOf(0, at));
  const importRva = data.readUInt32LE(optional + 120);
  const imports = [];
  if (importRva) {
    for (let at = offset(importRva); data.readUInt32LE(at + 12); at += 20) imports.push(cstring(offset(data.readUInt32LE(at + 12))));
  }
  const exports = [];
  const exportRva = data.readUInt32LE(optional + 112);
  if (exportRva) {
    const table = offset(exportRva);
    const names = data.readUInt32LE(table + 32);
    if (names) for (let i = 0; i < data.readUInt32LE(table + 24); i++) exports.push(cstring(offset(data.readUInt32LE(offset(names) + i * 4))));
  }
  return { machine, imports, exports };
}

export async function verifyTauriWindows(output, arch, version) {
  const machine = { x64: 0x8664, arm64: 0xaa64 }[arch];
  assert(machine, 'Unsupported Windows architecture');
  const ptyRoot = path.join(output, 'engine/node_modules/node-pty');
  assert.deepEqual(await fs.readdir(path.join(ptyRoot, 'prebuilds')), [`win32-${arch}`]);
  for (const name of ['conpty.node', 'conpty_console_list.node', 'pty.node', 'winpty.dll', 'winpty-agent.exe', 'conpty/conpty.dll', 'conpty/OpenConsole.exe']) {
    await fs.access(path.join(ptyRoot, `prebuilds/win32-${arch}`, name));
  }
  for (const file of ['engine/index.cjs', 'engine/eucaly.cjs', 'engine/eucaly-mcp.cjs', 'engine/LICENSE-Node.txt', 'eucaly.cmd', 'eucaly-mcp.cmd']) await fs.access(path.join(output, file));
  const runtime = JSON.parse(await fs.readFile(path.join(output, 'engine/runtime.json'), 'utf8'));
  assert(runtime.target.endsWith('pc-windows-msvc'));
  const files = [];
  async function scan(dir) {
    for (const entry of await fs.readdir(dir, { withFileTypes: true })) {
      const file = path.join(dir, entry.name);
      if (entry.isDirectory()) await scan(file);
      else if (entry.isFile() && /\.(exe|dll|node)$/.test(file)) files.push(file);
    }
  }
  await scan(output);
  const native = [];
  for (const file of files) {
    const data = await fs.readFile(file); const info = inspectPE(data);
    assert.equal(info.machine, machine, `Wrong architecture: ${file}`);
    assert(!info.imports.some(name => /^(msvcp|vcruntime)/i.test(name)), `External VC runtime needed: ${file}`);
    if (file.endsWith('.node')) assert(info.exports.includes('napi_register_module_v1'), 'Node-API PTY required');
    native.push({ file: path.relative(output, file).split(path.sep).join('/'), sha256: createHash('sha256').update(data).digest('hex'), imports: info.imports });
  }
  assert(files.some(file => path.basename(file) === 'Eucaly.exe'));
  assert(files.some(file => path.basename(file) === 'eucaly-node.exe'));
  const report = { appVersion: version, platform: 'win32', arch, runtime, staticChecks: 'passed', windowsExecution: 'not run on this build host', native };
  await fs.writeFile(path.join(output, 'package-verification.json'), JSON.stringify(report, null, 2) + '\n');
  console.log(`PASS: Windows PE/imports/Node-API and package layout (${native.length} native binaries). Windows execution not performed.`);
  return report;
}
