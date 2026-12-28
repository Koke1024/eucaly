import path from 'node:path';
import { createRequire } from 'node:module';
import type * as Pty from 'node-pty';

const requireNative = createRequire(path.join(__dirname, 'index.cjs'));
// Windows PTY workers and helper processes need a real filesystem path, even
// when their JavaScript has an unpacked entry in the ASAR index.
const modulePath = process.platform === 'win32' && __dirname.includes(`app.asar${path.sep}`)
  ? path.join(__dirname, '../../node_modules/node-pty').replace(`app.asar${path.sep}`, `app.asar.unpacked${path.sep}`)
  : 'node-pty';
export const nativePty = requireNative(modulePath) as typeof Pty;
export type IPty = Pty.IPty;
