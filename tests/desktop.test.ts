import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fixture, addCommand, waitFor } from './helpers';
import { Manager } from '../src/main/manager';
import { Store } from '../src/main/store';
import { dispatch } from '../src/main/api';
import { emptyService } from '../src/shared/launch';

test('process ordering and pinned projects survive reopening without changing trust', async () => {
  const f = await fixture();
  try {
    const a = await addCommand(f,'echo first'), b = await addCommand(f,'echo second');
    await dispatch(f.manager,'processes.move',{id:b.id,targetId:a.id,after:false});
    await f.manager.updateProject({id:f.project.id,pinned:true});
    const stored = new Store(f.manager.store.directory);
    assert.ok(stored.state.projects[0].pinned);
    assert.equal(stored.state.processes.find(p=>p.id===b.id)?.order,0);
    assert.equal(f.manager.view().trusted[a.id],true);
  } finally { await f.cleanup(); }
});

test('production requires desktop confirmation on start, auto, batch and restart before stopping', async () => {
  const f = await fixture(), m = f.manager;
  try {
    m.updateSettings({language:'en'});
    fs.writeFileSync(path.join(f.root,'service.cjs'),'setInterval(()=>{},1000)');
    const p = await addCommand(f,'node service.cjs',{auto_start:true});
    const projectId = f.project.id;
    m.saveLaunch({projectId, environment:'production', profiles:{}, services:{}});
    await assert.rejects(dispatch(m,'processes.start',{id:p.id,confirmed:true}),/production/);
    assert.match((await m.batch(projectId,'start-auto'))[0].result,/production/);
    assert.equal(m.runtime(p.id).pid,undefined);
    await dispatch(m,'processes.start',{id:p.id},true);
    const pid=m.runtime(p.id).pid;
    assert.ok(pid);
    await assert.rejects(m.restart(p.id,'watch'),/production/);
    await assert.rejects(dispatch(m,'processes.stop',{id:p.id}),/production/);
    assert.match((await m.batch(projectId,'stop-all'))[0].result,/production/);
    assert.equal(m.runtime(p.id).pid,pid);
  } finally {await f.cleanup();}
});

test('templates remap dependency IDs, exclude environment and require review, backups undo preference changes', async () => {
  const f = await fixture(), m = f.manager;
  try {
    const a = await addCommand(f,'echo db',{env:{PRIVATE:'redacted-value'},auto_start:true});
    const b = await addCommand(f,'echo api');
    m.saveLaunch({projectId:f.project.id,environment:'development',profiles:{development:{KEY:'sensitive-profile'}},services:{[b.id]:{...emptyService,dependencies:[a.id]}}});
    m.library.createTemplate(f.project.id,'Workspace');m.changed();
    const backup=m.library.snapshot();
    assert.ok(!JSON.stringify(backup).includes('redacted-value'));
    assert.ok(!JSON.stringify(backup).includes('sensitive-profile'));
    m.library.useTemplate(f.project.id,backup.templates[0].id);
    m.changed();
    const [db,api] = m.store.state.processes.slice(-2);
    assert.equal(db.auto_start,false); assert.equal(m.view().trusted[api.id],false);
    assert.deepEqual(f.project.services?.[api.id].dependencies,[db.id]);
    assert.throws(()=>m.library.apply({format:'invalid'}));
    m.updateSettings({fontSize:22});
    m.library.restore(m.library.list().backups[0].id);m.changed();
    assert.equal(m.view().settings.fontSize,backup.settings.fontSize);
    await m.removeProcess(b.id);
    assert.ok(m.library.list().events.some(item=>item.action==='Command deleted'));
    assert.ok(!JSON.stringify(m.library.list()).includes('redacted-value'));
  } finally {await f.cleanup();}
});

test('protected variables travel only to the command, are deletable and missing credentials stop startup', async () => {
  const f = await fixture();
  const values = new Map<string,string>();
  try {
    const p = await addCommand(f,'node secret.cjs');
    fs.writeFileSync(path.join(f.root,'secret.cjs'),"console.log(process.env.SAMPLE==='only-in-vault'?'FOUND':'NO')");
    const m = new Manager(f.manager.store,async(action,ref,value)=>{
      if(action==='set') values.set(ref,value!);
      if(action==='remove') values.delete(ref);
      if(action==='get' && !values.has(ref)) throw new Error('Credential store unavailable.');
      return values.get(ref)||'';
    });
    try {
      await m.protect({id:p.id,key:'SAMPLE',value:'only-in-vault'});
      assert.ok(!JSON.stringify(m.view()).includes('only-in-vault'));
      assert.ok(!fs.readFileSync(path.join(m.store.directory,'state.json'),'utf8').includes('only-in-vault'));
      await m.start(p.id);
      await waitFor(()=>m.runtime(p.id).status==='exited');
      assert.match(m.runtime(p.id).output.raw(),/FOUND/);
      values.clear();
      await assert.rejects(m.start(p.id),/Credential/);
      await m.protect({id:p.id,key:'SAMPLE'});
      assert.deepEqual(m.view().runtimes[0].secretNames,[]);
    } finally { await m.shutdown(); }
  } finally { await f.cleanup(); }
});

test('missing paths fail preflight with diagnostics and no running process',async()=>{
  const f=await fixture();
  try {
    f.manager.updateSettings({language:'en'});
    const p=await addCommand(f,'./not-installed');
    await assert.rejects(f.manager.start(p.id),/Executable not found/);
    const data=await f.manager.diagnostics(p.id);
    assert.equal(data.check.missing,'./not-installed');
    assert.match(data.lines.join(' '),/not-installed/);
    assert.ok(!f.manager.runtime(p.id).pid);
  } finally {await f.cleanup();}
});
