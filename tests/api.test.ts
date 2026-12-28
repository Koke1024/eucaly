import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { fixture } from './helpers';
import { startApi } from '../src/main/api';
import { VERSION } from '../src/shared/types';
test('loopback API authenticates requests, rejects browser origins, and supports CLI doctor', async () => {
  const f = await fixture(); const api = await startApi(f.manager);
  try {
    const connection = JSON.parse(fs.readFileSync(path.join(f.manager.store.directory, 'connection.json'), 'utf8'));
    assert.equal(fs.statSync(path.join(f.manager.store.directory, 'connection.json')).mode & 0o777, 0o600);
    const post = (headers: Record<string, string> = {}, method = 'doctor', args = {}) => fetch(`http://127.0.0.1:${api.port}/rpc`, { method: 'POST', headers, body: JSON.stringify({ method, args }) });
    assert.equal((await post()).status, 403); assert.equal((await post({ Authorization: `Bearer ${connection.token}`, Origin: 'https://example.com' })).status, 403);
    const response = await post({ Authorization: `Bearer ${connection.token}` }); assert.equal(response.status, 200); assert.equal((await response.json() as any).result.apiVersion, 1);
    assert.equal((await post({ Authorization: `Bearer ${connection.token}` }, 'processes.resize', { id: f.project.id, cols: -1, rows: 20 })).status, 400);
    const { stdout } = await promisify(execFile)(process.execPath, ['bin/eucaly.cjs', 'doctor', '--json'], { env: { ...process.env, EUCALY_HOME: f.manager.store.directory } }); assert.equal(JSON.parse(stdout).connected, true);
    const offline = await promisify(execFile)(process.execPath, ['bin/eucaly.cjs', '--version'], { env: { ...process.env, EUCALY_HOME: '/not/running' } }); assert.equal(offline.stdout.trim(), VERSION);
  } finally { await api.close(); await f.cleanup(); }
});
