import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import http from 'node:http';
import { once } from 'node:events';
import { fixture, waitFor } from './helpers';
import { detectScripts, expectedPort, probe } from '../src/main/launch';
import { emptyService, logLocation } from '../src/shared/launch';

test('safe script suggestions, port hints and file locations', async () => {
  const f = await fixture();
  try {
    fs.writeFileSync(path.join(f.root, 'package.json'), JSON.stringify({ packageManager: 'pnpm@9', scripts: { 'dev:app': 'vite', 'bad&run': '', '--bad': '' } }));
    assert.deepEqual(detectScripts(f.root), [{ name: 'dev:app', command: 'pnpm run dev:app' }]);
    assert.equal(expectedPort('vite --port=4201', { PORT: '4321' }), 4201);
    assert.equal(expectedPort('server', { PORT: '99999' }), undefined);
    assert.equal(logLocation('at fn (src/あ.ts:35:4)')?.path, 'src/あ.ts');
    assert.equal(logLocation('at fn (C:\\my app\\src\\main.ts:12:3)')?.line, 12);
    assert.equal(logLocation('http://localhost:8000/app.js:5'), undefined);
    assert.equal(logLocation('../outside.ts:42'), undefined);
  } finally { await f.cleanup(); }
});

test('health probes, conflict rejection, exact batch selection and dependency order', async () => {
  const f = await fixture(), m = f.manager, projectId = f.project.id;
  const server = http.createServer((req, res) => { res.statusCode = req.url === '/ready' ? 200 : 503; res.end(); });
  try {
    m.updateSettings({ language: 'en' });
    server.listen(0, '127.0.0.1'); await once(server, 'listening');
    const port = (server.address() as { port: number }).port;
    assert.ok(await probe(port)); assert.ok(await probe(port, '/ready')); assert.equal(await probe(port, '/no'), false);
    const add = (name: string) => m.saveProcess({ projectId, name, command: 'node ' + name + '.cjs', auto_start: false });
    const api = await add('api'), db = await add('db');
    const config = { projectId, profiles: { test: { FLAG: 'test-profile' } }, environment: 'test', services: {
      [api.id]: { ...emptyService, dependencies: [db.id] },
      [db.id]: { ...emptyService, check: 'http', path: '/ready', port }
    } };
    assert.throws(() => m.saveLaunch({ ...config, services: { ...config.services, [db.id]: { ...emptyService, dependencies: [api.id] } } }), /Circular/);
    m.saveLaunch(config);
    assert.equal(JSON.stringify(m.view()).includes('test-profile'), false);
    assert.match((await m.batch(projectId, 'start-all', [api.id]))[0].result, /Dependency not ready/);
    assert.equal(m.runtime(db.id).status, 'stopped');
    await assert.rejects(m.start(db.id), /already in use/);
    assert.ok(!m.runtime(db.id).pid);
    await new Promise<void>(resolve => server.close(() => resolve()));
    fs.writeFileSync(path.join(f.root, 'db.cjs'), "setTimeout(()=>require('node:http').createServer((req,res)=>res.end()).listen(" + port + ",'127.0.0.1'),350)");
    fs.writeFileSync(path.join(f.root, 'api.cjs'), "require('node:fs').writeFileSync('flag',process.env.FLAG);setInterval(()=>{},1000)");
    const results = await m.batch(projectId, 'start-all', [api.id, db.id]);
    assert.deepEqual(results.map(r => [r.name, r.result]), [['db','ok'],['api','ok']]);
    assert.equal(m.runtime(db.id).health, 'healthy');
    await waitFor(() => fs.existsSync(path.join(f.root,'flag')));
    assert.equal(fs.readFileSync(path.join(f.root,'flag'),'utf8'), 'test-profile');
    await m.removeProcess(db.id);
    assert.deepEqual(m.launch(projectId).services[api.id].dependencies, []);
  } finally { if (server.listening) server.close(); await f.cleanup(); }
});
