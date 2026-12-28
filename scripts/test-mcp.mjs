import { execFile } from 'node:child_process';
import { promisify } from 'node:util';

const exec = promisify(execFile);
for (const file of ['mcp', 'mcp-pty']) {
  // ConPTY workers may retain MessagePorts after a shell exits. Forcing
  // unrelated stdio tests to exit early can interrupt libuv pipe cleanup.
  const flags = process.platform === 'win32' && file === 'mcp-pty' ? ['--test-force-exit'] : [];
  try {
    const { stdout } = await exec(process.execPath, [
      '--import',
      'tsx',
      '--test',
      ...flags,
      'tests/' + file + '.test.ts'
    ]);
    process.stdout.write(stdout);
  } catch (error) {
    process.stderr.write(error.stdout || '');
    process.stderr.write(error.stderr || error.message);
    process.exitCode = 1;
  }
}
