import { z } from 'zod';
import { desktopUpdate, layoutUpdate, workspaceInput } from '../shared/managed-ui';
import { groupChange, groupControl, serviceChange, selectEnvironment, profileChange } from '../shared/launch-schema';
import { id, idInput, empty, read, change, create, execute, type ToolContext } from './registry';

export function registerManagementTools({ register, client }: ToolContext) {
  const projectInput = z.object({ projectId: id }).strict();
  register(
    'eucaly_update_profile',
    'Patch ordinary plaintext project variables using revision from eucaly_get_launch. Use null to remove a key. Unsafe execution-control variables (such as PATH, NODE_OPTIONS, LD_*, DYLD_*) are rejected. Do not send secrets. Does not select a profile, restart processes or return values.',
    profileChange,
    change,
    (args) => client.call('launch.profile', args)
  );
  register(
    'eucaly_switch_environment',
    'Select the project environment for subsequent starts, using revision from eucaly_get_launch. Does not start or restart anything. Leaving production and production operations require desktop confirmation.',
    selectEnvironment,
    change,
    (args) => client.call('launch.select', args)
  );
  const remove = { ...change, destructiveHint: true };
  register(
    'eucaly_get_launch',
    'Get groups, dependency order, services, health checks, selected environment, profile key names and launch revision. No variable values.',
    projectInput,
    read,
    ({ projectId }) => client.call('launch.info', { id: projectId })
  );
  register(
    'eucaly_save_group',
    'Create a run group, or replace its name and complete command ID list by specifying its id. Does not run commands.',
    groupChange,
    create,
    (args) => client.call('groups.save', args)
  );
  register(
    'eucaly_delete_group',
    'Remove a run group only. Keeps its commands and processes.',
    projectInput.extend({ id }),
    remove,
    (args) => client.call('groups.remove', args)
  );
  register(
    'eucaly_control_group',
    'Explicitly start or restart all eligible group members in dependency order, or stop in reverse. Restart also starts stopped members. No outside commands are started. Check per-member results for skips and failures. Production requires the desktop.',
    groupControl,
    execute,
    (args) => client.call('groups.control', args)
  );
  register(
    'eucaly_update_service',
    'Patch one command using revision from eucaly_get_launch. dependencies replaces the full list. check is off/tcp/http. Set port to null to clear. No processes started.',
    serviceChange,
    change,
    (args) => client.call('launch.service', args)
  );

  register(
    'eucaly_list_library',
    'List template summaries, local backup IDs and recent change history. No command bodies or variables.',
    empty,
    read,
    () => client.call('library.list')
  );
  register(
    'eucaly_create_template',
    'Save a project template with command text, groups, watches and services. No variables or approvals. Command text may itself contain secrets.',
    projectInput.extend({ name: z.string().trim().min(1).max(120) }),
    create,
    (args) => client.call('templates.create', args)
  );
  register(
    'eucaly_apply_template',
    'Append a template to a project. New commands are untrusted with auto-start disabled. Returns the new IDs.',
    projectInput.extend({ id }),
    create,
    (args) => client.call('templates.apply', args)
  );
  register('eucaly_delete_template', 'Delete a template. Applied commands are kept.', idInput, remove, (args) =>
    client.call('templates.delete', args)
  );
  register(
    'eucaly_create_backup',
    'Snapshot current settings and templates locally. Keeps 15 backups, including automatic backups.',
    empty,
    create,
    () => client.call('backups.create')
  );
  register(
    'eucaly_restore_backup',
    'Only after explicit user confirmation, replace settings (including external tools) and templates from this local backup. Leaves projects, processes, credentials and desktop settings alone.',
    idInput.extend({ confirm: z.literal(true) }),
    remove,
    (args) => client.call('backups.restore', args)
  );

  register(
    'eucaly_get_layout',
    'Get workspace tab order, pinning, selection, split direction, size, closed tabs and available process IDs.',
    workspaceInput,
    read,
    (args) => client.call('layout.get', args)
  );
  register(
    'eucaly_update_layout',
    'Patch a workspace layout. open and pinned replace those lists. selected opens a tab or selects a project. split takes two IDs and direction right/down, null clears. ratio is 20–80 percent. reopen restores the last closed tab. Never starts or stops a process.',
    layoutUpdate,
    { ...change, idempotentHint: false },
    (args) => client.call('layout.update', args)
  );
  register(
    'eucaly_get_desktop',
    'Read device login startup and global shortcuts for showing the app and command palette.',
    empty,
    read,
    () => client.call('preferences.desktop')
  );
  register(
    'eucaly_update_desktop',
    'Only with explicit user confirmation, patch OS login startup or global shortcuts. Empty shortcut disables it. Keep unspecified settings.',
    desktopUpdate,
    { ...change, destructiveHint: true },
    (args) => client.call('preferences.updateDesktop', args)
  );
}
