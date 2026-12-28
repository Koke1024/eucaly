import type { LanguagePreference, Language } from './i18n';
export const VERSION = '1.9.2';
export const API_VERSION = 1;
export type Status = 'stopped' | 'running' | 'exited' | 'failed' | 'restarting' | 'exhausted' | 'adopted';
export interface Workspace {
  id: string;
  name: string;
}
export interface RunGroup {
  id: string;
  name: string;
  ids: string[];
}
export interface Project {
  pinned?: boolean;
  environment?: import('./launch').Environment;
  services?: import('./launch').Launch['services'];
  id: string;
  workspaceId: string;
  name: string;
  root: string;
  icon?: string;
  icon_initials?: string;
  configError?: string;
  configUpdated?: string;
  collapsed?: boolean;
  groups?: RunGroup[];
}
export interface CommandConfig {
  command: string;
  working_dir: string | null;
  auto_start: boolean;
  auto_restart: boolean;
  restart_when_changed: string[];
  env: Record<string, string>;
}
export interface ProcessDefinition extends CommandConfig {
  id: string;
  projectId: string;
  name: string;
  kind: 'command' | 'terminal';
  source: 'local' | 'yaml';
  yamlKey?: string;
  approvedHash?: string;
  favorite: boolean;
  lesser: boolean;
  tags: string[];
  order: number;
  removedFromConfig?: boolean;
}
export interface RuntimeView {
  secretNames?: string[];
  unreadErrors?: number;
  errorCursor?: number;
  environment?: import('./launch').Environment;
  health?: 'checking' | 'healthy' | 'unhealthy';
  id: string;
  status: Status;
  pid?: number;
  exitCode?: number;
  startedAt?: string;
  restarts: number;
  cols: number;
  rows: number;
  title?: string;
  owned: boolean;
  cpu?: number;
  memory?: number;
  watchCount?: number;
  localUrl?: string;
}
export interface Settings {
  density?: 'normal' | 'compact' | 'roomy';
  theme?: 'dark' | 'light';
  accent?: 'mint' | 'blue' | 'violet' | 'amber';
  language?: LanguagePreference;
  notifications: 'Important' | 'All' | 'None';
  desktopNotifications: boolean;
  bell: boolean;
  maxConcurrent: number;
  fontSize: number;
  editor: string;
  editorArgs: string[];
  externalTerminal: string;
  externalTerminalArgs: string[];
  shortcuts: Record<string, string>;
}
export interface DiskState {
  templates?: import('../main/library').Template[];
  secrets?: Record<string, Record<string, string>>;
  profiles?: Record<string, import('./launch').Profiles>;
  version: 1;
  workspaces: Workspace[];
  projects: Project[];
  processes: ProcessDefinition[];
  settings: Settings;
}
export interface AppState extends DiskState {
  systemLanguage?: Language;
  runtimes: RuntimeView[];
  trusted: Record<string, boolean>;
  platform: string;
  versionString: string;
  apiPort?: number;
}
export interface OutputEvent {
  type: 'output';
  id: string;
  seq: number;
  data: string;
}
export interface ResetEvent {
  type: 'reset';
  id: string;
}
export interface Notice {
  processId?: string;
  type: 'notice';
  id: string;
  level: 'info' | 'important';
  title: string;
  body: string;
  time: string;
}
export type AppEvent =
  | { type: 'uiRequest'; requestId: string; request: import('./managed-ui').UiRequest }
  | { type: 'layoutChanged'; workspaceId: string; layout: import('./managed-ui').TabLayout }
  | { type: 'desktopChanged'; settings: import('./managed-ui').DesktopSettings }
  | { type: 'desktop'; action: 'palette' | 'start' | 'stop' | 'open'; id: string; message: string }
  | { type: 'resume' }
  | OutputEvent
  | ResetEvent
  | Notice
  | { type: 'state' };
export interface Snapshot {
  id: string;
  seq: number;
  data: string;
  cols: number;
  rows: number;
}
export interface ActivityRow {
  cpuAvailable?: boolean;
  pid: number;
  ppid: number;
  cpu: number;
  memory: number;
  command: string;
  identity: string;
  processId?: string;
  processName?: string;
  depth?: number;
  ports: string[];
  owned?: boolean;
}
export interface EucalyBridge {
  call<T = unknown>(method: string, args?: unknown): Promise<T>;
  onEvent(listener: (event: AppEvent) => void): () => void;
  platform: string;
}
declare global {
  interface Window {
    eucaly: EucalyBridge;
  }
}
