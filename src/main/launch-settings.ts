import { createHash } from 'node:crypto';
import { orderedCommands, emptyService, type Launch } from '../shared/launch';
import { launchSchema, serviceChange, selectEnvironment, profileChange } from '../shared/launch-schema';
import type { Manager } from './manager';

export class LaunchSettings {
  constructor(private host: Pick<Manager, 'project' | 'store' | 'changed'>) {}

  private commands(projectId: string) {
    return this.host.store.state.processes.filter((p) => p.projectId === projectId && p.kind === 'command');
  }

  get(projectId: string): Launch {
    const project = this.host.project(projectId);
    return {
      environment: project.environment ?? 'default',
      services: project.services ?? {},
      profiles: this.host.store.state.profiles?.[projectId] ?? {}
    };
  }
  private launchRevision(config: Launch) {
    return createHash('sha256').update(JSON.stringify(config)).digest('hex');
  }
  info(projectId: string) {
    const config = this.get(projectId);
    const { services, environment, profiles } = config;
    const commands = this.commands(projectId);
    return {
      projectId,
      revision: this.launchRevision(config),
      services,
      environment,
      order: orderedCommands(commands, services).map((p) => p.id),
      profileKeys: Object.fromEntries(
        Object.entries(profiles).map(([profile, values]) => [profile, Object.keys(values)])
      ),
      groups: this.host.project(projectId).groups ?? []
    };
  }
  private editableLaunch(projectId: string, expectedRevision: string) {
    const config = this.get(projectId);
    if (this.launchRevision(config) !== expectedRevision)
      throw new Error('Launch settings changed. Read them again before editing.');
    return structuredClone(config);
  }
  updateService(input: unknown) {
    const { projectId, commandId, expectedRevision, patch } = serviceChange.parse(input);
    const config = this.editableLaunch(projectId, expectedRevision);
    const previous = config.services[commandId] ?? emptyService;
    const next = {
      ...previous,
      ...patch,
      port: patch.port === undefined ? previous.port : (patch.port ?? undefined)
    };
    next.dependencies = [...new Set(next.dependencies)];
    config.services[commandId] = next;
    this.save({ projectId, ...config });
    return this.info(projectId);
  }
  selectEnvironment(input: unknown, confirmed = false) {
    const { projectId, expectedRevision, environment } = selectEnvironment.parse(input);
    const config = this.editableLaunch(projectId, expectedRevision);
    if (!confirmed && config.environment === 'production' && environment !== 'production')
      throw new Error('Confirm production actions in the desktop app.');
    this.save({ projectId, ...config, environment });
    return this.info(projectId);
  }
  updateProfile(input: unknown) {
    const { projectId, expectedRevision, profile, patch } = profileChange.parse(input);
    const config = this.editableLaunch(projectId, expectedRevision);
    const values = { ...config.profiles[profile], ...patch };
    config.profiles[profile] = Object.fromEntries(
      Object.entries(values).filter((entry): entry is [string, string] => entry[1] !== null)
    );
    this.save({ projectId, ...config });
    return this.info(projectId);
  }
  save(input: unknown) {
    const { projectId, services, profiles, environment } = launchSchema.parse(input);
    const project = this.host.project(projectId);
    const commands = this.commands(projectId);
    const ids = new Set(commands.map((p) => p.id));
    for (const [id, service] of Object.entries(services)) {
      if (!ids.has(id) || service.dependencies.some((dep) => !ids.has(dep)))
        throw new Error('Command selection changed. Check the project and try again.');
      if (service.check !== 'off' && !service.port) throw new Error('A health check requires a port.');
    }
    orderedCommands(commands, services);
    project.services = services;
    project.environment = environment;
    (this.host.store.state.profiles ??= {})[projectId] = profiles;
    this.host.changed();
  }
}
