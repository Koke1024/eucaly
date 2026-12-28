import { runtimeIndex } from '../shared/state-index';
import fs from 'node:fs';
import path from 'node:path';
import { DesktopClient } from '../shared/desktop-client';
import { VERSION, type AppState } from '../shared/types';
const argv = process.argv.slice(2);
const json = argv.includes('--json');
const args = argv.filter((a) => a !== '--json');
const help = `Eucaly ${VERSION} — local desktop CLI

eucaly --version                         CLI version (offline)
eucaly version | doctor                   Running app version / diagnostics
eucaly workspaces [list|add NAME|rename ID NAME|remove ID]
eucaly projects [list|add PATH [WORKSPACE]|rename ID NAME|move ID WORKSPACE|remove ID|sync ID]
eucaly processes [list [PROJECT]|show ID|review ID|trust ID HASH|start ID|stop ID|restart ID|clear ID|remove ID|output ID|input ID TEXT|add PROJECT NAME COMMAND|edit ID JSON_FILE|rename ID NAME|terminal PROJECT]
eucaly commands <start-all|start-auto|stop-all|restart-running|restart-all> PROJECT
eucaly activity [kill PID]
eucaly notify TITLE BODY

Use IDs, unique ID prefixes, or unique exact names. --json gives machine-readable output.
Trust requires the hash returned by review. Local edits are explicit approvals.
EUCALY_HOME overrides ~/.eucaly. Start the desktop app first.
`;
async function main() {
  if (args[0] === '--version' || args[0] === '-v') {
    console.log(VERSION);
    return;
  }
  if (!args.length || args.includes('--help') || args[0] === 'help') {
    console.log(help);
    return;
  }
  const client = new DesktopClient();
  const call = client.call.bind(client);
  const output = (data: unknown) => {
    if (json || typeof data !== 'string') console.log(JSON.stringify(data, null, 2));
    else console.log(data);
  };
  if (args[0] === 'doctor' || args[0] === 'version') {
    output(await call(args[0]));
    return;
  }
  const state = await call<AppState>('state');
  const runtimes = runtimeIndex(state.runtimes);
  const resolve = (items: Array<{ id: string; name: string }>, value?: string) => {
    if (!value) throw new Error('Missing identifier.');
    const matches = items.filter((p) => p.id === value || p.id.startsWith(value) || p.name === value);
    if (matches.length !== 1) throw new Error(`Identifier is missing or ambiguous: ${value}`);
    return matches[0].id;
  };
  const project = (value?: string) => resolve(state.projects, value);
  const proc = (value?: string) => resolve(state.processes, value);
  const workspace = (value?: string) => resolve(state.workspaces, value);
  const [group, action = 'list', target, ...rest] = args;
  if (group === 'workspaces') {
    if (action === 'list') output(state.workspaces);
    else if (action === 'add') output(await call('workspaces.add', { name: target }));
    else if (action === 'rename')
      output(await call('workspaces.update', { id: workspace(target), name: rest.join(' ') }));
    else if (action === 'remove') output(await call('workspaces.remove', { id: workspace(target) }));
    else throw new Error('Unknown workspaces action.');
  } else if (group === 'projects') {
    if (action === 'list') output(state.projects);
    else if (action === 'add') {
      if (!target) throw new Error('Project path is required.');
      output(
        await call('projects.add', {
          root: path.resolve(target),
          workspaceId: rest[0] ? workspace(rest[0]) : state.workspaces[0].id
        })
      );
    } else if (action === 'rename')
      output(await call('projects.update', { id: project(target), name: rest.join(' ') }));
    else if (action === 'move')
      output(await call('projects.update', { id: project(target), workspaceId: workspace(rest[0]) }));
    else if (['remove', 'sync'].includes(action)) output(await call(`projects.${action}`, { id: project(target) }));
    else throw new Error('Unknown projects action.');
  } else if (group === 'processes') {
    if (action === 'list')
      output(
        state.processes
          .filter((p) => !target || p.projectId === project(target))
          .map((p) => ({ ...p, trusted: state.trusted[p.id], runtime: runtimes.get(p.id) }))
      );
    else if (action === 'show') {
      const id = proc(target);
      output({ ...state.processes.find((p) => p.id === id), trusted: state.trusted[id], runtime: runtimes.get(id) });
    } else if (action === 'terminal') output(await call('terminals.add', { projectId: project(target) }));
    else if (action === 'add')
      output(
        await call('processes.save', {
          projectId: project(target),
          name: rest[0],
          command: rest.slice(1).join(' '),
          auto_start: false
        })
      );
    else if (action === 'edit') {
      const p = state.processes.find((p) => p.id === proc(target))!;
      const {
        id,
        projectId,
        name,
        command,
        working_dir,
        auto_start,
        auto_restart,
        restart_when_changed,
        env,
        favorite,
        lesser,
        tags,
        order
      } = p;
      output(
        await call('processes.save', {
          id,
          projectId,
          name,
          command,
          working_dir,
          auto_start,
          auto_restart,
          restart_when_changed,
          env,
          favorite,
          lesser,
          tags,
          order,
          ...JSON.parse(fs.readFileSync(rest[0], 'utf8'))
        })
      );
    } else if (action === 'trust') {
      if (!rest[0]) throw new Error('Review the command, then provide its hash.');
      output(await call('processes.trust', { id: proc(target), hash: rest[0] }));
    } else if (action === 'rename')
      output(await call('processes.organize', { id: proc(target), name: rest.join(' ') }));
    else if (action === 'input') output(await call('processes.input', { id: proc(target), data: rest.join(' ') }));
    else if (action === 'output') {
      const result = await call<{ output: string }>('processes.output', { id: proc(target) });
      output(json ? result : result.output);
    } else if (['start', 'stop', 'restart', 'clear', 'remove', 'review'].includes(action))
      output(await call(`processes.${action}`, { id: proc(target) }));
    else throw new Error('Unknown processes action.');
  } else if (group === 'commands') output(await call('commands.batch', { action, projectId: project(target) }));
  else if (group === 'activity')
    output(
      await call(action === 'kill' ? 'activity.kill' : 'activity', action === 'kill' ? { pid: Number(target) } : {})
    );
  else if (group === 'notify')
    output(await call('notify', { title: action, body: [target, ...rest].filter(Boolean).join(' ') }));
  else throw new Error('Unknown command. Run eucaly --help.');
}
main().catch((error) => {
  console.error(json ? JSON.stringify({ error: error.message }) : `Eucaly: ${error.message}`);
  process.exitCode = 1;
});
