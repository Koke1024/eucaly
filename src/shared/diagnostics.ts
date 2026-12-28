export type CheckSample = { time: number; ms: number; ok: boolean };
export type Preflight = {
  directory: string; executable?: string; missing?: string; problem?: string; port?: number;
  busy?: boolean; owner?: { pid: number; name: string; project?: string };
};
export type Diagnostics = {
  check: Preflight; samples: CheckSample[]; failures: number; lastGood?: number; lines: string[]; reason?: string;
};

export function diagnosticHint(data?: Diagnostics, exitCode?: number) {
  const output = data?.lines.join('\n') ?? '';
  if (data?.check.busy || /EADDRINUSE|already in use|使用中/i.test(output)) return 'Check the port owner.';
  if (/EACCES|permission denied|アクセスが拒否/i.test(output)) return 'Check file permissions.';
  if (/MODULE_NOT_FOUND|Cannot find module|ModuleNotFoundError/i.test(output)) return 'Check installed dependencies.';
  if (data?.check.missing || /not found|not recognized|見つかりません|認識されていません/i.test(output) ||
      [127, 9009].includes(exitCode ?? 0)) return 'Check the executable and PATH.';
  return '';
}
